import { expect, test } from 'bun:test'
import { finish, isDue, nextData, plan, type Inst, type State } from './engine'
import { backupJSON, parseBackup } from './storage'
import rawSeed from './seed.json'

const now = Date.parse('2026-12-31T09:30:00+08:00')
const first = Date.parse('2026-12-31T13:53:00+08:00')
const second = Date.parse('2026-12-31T15:39:00+08:00')
const third = Date.parse('2027-01-01T15:30:00+08:00')
const minute = 60_000
// These fixtures test unrestricted, hourly-XP ranking independent of the UI default.
const seed: State = { ...rawSeed, profile: { ...rawSeed.profile, mode: 'xp' } }
const snapshot = (): State => structuredClone(seed)
const instance = (id: number, buildingKey: string, level: number | null, endsAt?: number | null): Inst => ({
  id, buildingKey, level, inProgress: endsAt !== undefined, endsAt: endsAt ?? null, remainingMinutes: null,
})
function example(...instances: Inst[]): State {
  return { profile: { ...snapshot().profile, queueSteps: 3 }, instances, overrides: [] }
}

test('archive at 09:30 in Shanghai, two builders and one lab', () => {
  const state = snapshot()
  const { candidates, steps, levelUpAt } = plan(state, now)
  expect(state).toEqual(seed)
  expect(candidates).toHaveLength(100)
  expect(steps.filter(s => s.inProgress).map(s => s.finishAt)).toEqual([first, second, third])
  expect(steps.filter(s => s.kind === 'building')).toHaveLength(12)
  expect(steps.filter(s => s.kind === 'research')).toHaveLength(11)
  expect(steps.find(s => !s.inProgress)).toMatchObject({
    label: '巨型加农炮 #4', startAt: first, worker: 1, from: 6, to: 7, xp: 50, minutes: 600, xph: 5,
    cumXp: 203,
  })
  expect(steps.find(s => !s.inProgress && s.worker === 2)).toMatchObject({
    key: 'sniper', startAt: second, from: 11, to: 12, cumXp: 153,
  })
  expect(steps.find(s => s.kind === 'research' && !s.inProgress)).toMatchObject({
    key: 'r_mine', startAt: third, worker: 1, from: 5, to: 6, cumXp: 125,
  })
  expect(steps.find(s => s.key === 'r_cryoneer')?.estimated).toBe(true)
  expect(levelUpAt).toBeNull()
  expect(steps.some(s => s.levelUpHere)).toBe(false)
})

test('no duplicate worker or instance, levels move only on completion', () => {
  const { steps } = plan(snapshot(), now)
  for (const [n, step] of steps.entries()) {
    for (const prev of steps.slice(0, n)) {
      expect(prev.startAt).toBeLessThanOrEqual(step.startAt)
      if (prev.id === step.id || (prev.kind === step.kind && prev.worker === step.worker))
        expect(prev.finishAt).toBeLessThanOrEqual(step.startAt)
    }
    const last = steps.slice(0, n).reverse().find(prev => prev.id === step.id)
    if (last) expect(step.from).toBe(last.to)
  }
})

test('worker assignments survive a deadline change, completion, and save/restore', () => {
  const state = snapshot()
  expect(state.instances.filter(i => i.inProgress).map(i => i.worker)).toEqual([1, 2, 1])
  const confirmed = parseBackup(backupJSON(finish(state, 758)))
  expect(confirmed.instances.find(i => i.id === 758)?.worker).toBeNull()
  const next = plan(confirmed, first)
  expect(next.steps.find(s => s.inProgress && s.id === 761)?.worker).toBe(2)
  expect(next.steps.find(s => !s.inProgress)).toMatchObject({ id: 764, worker: 1, startAt: first })
  state.instances.find(i => i.id === 758)!.endsAt = third
  const reordered = plan(state, now)
  expect(reordered.steps.find(s => s.id === 758)?.worker).toBe(1)
  expect(reordered.steps.find(s => s.id === 761)?.worker).toBe(2)
  expect(reordered.steps.find(s => !s.inProgress)).toMatchObject({ worker: 2, startAt: second })
})

test('legacy and duplicated workers fill vacant positions without taking valid ones', () => {
  const state = example(instance(1, 'cannon', 10, first), instance(2, 'cannon', 9, second),
    instance(3, 'cannon', 6, third), instance(4, 'r_mine', 5, third))
  state.profile.builders = 3
  state.instances[1]!.worker = 1
  state.instances[2]!.worker = 1
  state.instances[3]!.worker = 1
  const workers = (s: State) => plan(s, now).steps.filter(step => step.inProgress).map(step => step.worker)
  expect(workers(state)).toEqual([2, 1, 3, 1])
  state.instances[2]!.worker = 4
  expect(workers(state)).toEqual([2, 1, 3, 1])
  for (const i of state.instances) delete i.worker
  const legacy = parseBackup(backupJSON(state))
  expect(workers(legacy)).toEqual([1, 2, 3, 1])
  expect(workers(finish(legacy, 1))).toEqual([2, 3, 1])
})

test('a deadline only flags the job and does not release the worker or award XP', () => {
  const state = snapshot()
  state.profile.xpToNext = 200
  const active = state.instances.find(i => i.id === 758)!
  expect(isDue(active, first - 1)).toBeFalse()
  expect(isDue(active, first)).toBeTrue()
  expect(plan(state, first - 1).candidates.find(c => c.id === 758)?.reason).toBe('升级中')
  const forecast = plan(state, first + minute)
  expect(forecast.candidates.find(c => c.id === 758)).toMatchObject({
    from: 15, to: 16, eligible: false, reason: '待确认', inProgress: true,
  })
  expect(forecast.steps.find(s => s.id === 758)).toMatchObject({
    inProgress: true, reason: '待确认', worker: 1, finishAt: first + minute,
  })
  expect(forecast.steps.find(s => !s.inProgress)).toMatchObject({
    id: 764, worker: 1, startAt: first + minute,
  })
  expect(state.instances).toEqual(seed.instances)
  expect(state.profile.xpToNext).toBe(200)
  active.endsAt = first + 5 * minute
  expect(isDue(active, first + minute)).toBeFalse()
  expect(plan(state, first + minute).candidates.find(c => c.id === 758)?.reason).toBe('升级中')
  expect(isDue({ ...active, inProgress: false }, third)).toBeFalse()
})

test('offline reload preserves all overdue jobs; explicit confirmation credits just one at a time', () => {
  const state = parseBackup(backupJSON(snapshot()))
  state.profile.xpToNext = 200
  const reopened = third + 60 * minute
  const forecast = plan(state, reopened)
  expect(forecast.steps.filter(s => s.inProgress).map(s => s.finishAt)).toEqual([reopened, reopened, reopened])
  expect(forecast.candidates.filter(c => c.reason === '待确认').map(c => c.id)).toEqual([758, 761, 765])
  expect(forecast.candidates.find(c => c.key === 'headquarters')?.eligible).toBeFalse()
  expect(forecast.levelUpAt).toBe(reopened)
  expect(state.profile).toMatchObject({ playerLevel: 52, xpToNext: 200 })
  expect(state.instances).toEqual(seed.instances)
  const one = finish(state, 758)
  expect(one.profile.xpToNext).toBe(140)
  expect(one.instances.find(i => i.id === 758)).toMatchObject({ level: 16, endsAt: null, inProgress: false })
  expect(one.instances.filter(i => isDue(i, reopened)).map(i => i.id)).toEqual([761, 765])
  expect(finish(one, 758)).toBe(one)
  const two = finish(one, 761)
  expect(two.profile.xpToNext).toBe(73)
  const all = finish(two, 765)
  expect(all.profile).toMatchObject({ playerLevel: 53, xpToNext: null })
  expect(all.instances.some(i => i.inProgress)).toBe(false)
  expect(all.instances.find(i => i.id === 764)?.level).toBe(6)
  expect(all.overrides).toEqual(seed.overrides)
  expect(state.instances).toEqual(seed.instances)
  expect(plan(all, reopened).candidates.find(c => c.key === 'headquarters')?.eligible).toBeTrue()
  expect(plan(all, reopened).steps.some(s => s.inProgress)).toBeFalse()
})

test('missing, locked, capped and gated items remain distinguishable', () => {
  const state = example(instance(1, 'r_shockmine', null), instance(2, 'r_mech', 0),
    instance(3, 'headquarters', 29), instance(4, 'r_rifleman', 3), instance(5, 'armory', 20),
    instance(6, 'r_shockbomb', 6), instance(7, 'bunker', 0))
  const { candidates } = plan(state, now)
  expect(candidates.map(c => c.reason)).toEqual([
    '未录入', '未解锁', '已满级', '', '需要司令部 21 级', '需要研究所 23 级', '需要司令部 26 级',
  ])
  expect(candidates[0]?.from).toBeNull()
  expect(candidates[1]?.from).toBe(0)
  expect(nextData(state, 'headquarters', 30)).toBeNull()
  expect(plan(example(instance(1, 'r_mine', 5)), now).steps).toHaveLength(0)
})

test('history records explicit confirmations with actual timestamps and keeps the latest 20', () => {
  const state = snapshot()
  const at = third + 8 * minute
  plan(state, at)
  expect(state.history).toBeUndefined()
  const firstDone = finish(state, 765, at)
  expect(firstDone.history?.[0]).toMatchObject({ id: 765, level: 3, xp: 101, at, undo:{before:{id:765,level:2,worker:1}} })
  expect(finish(firstDone, 765, at + minute)).toBe(firstDone)
  expect(finish(firstDone, 999, at + minute)).toBe(firstDone)
  const previous = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1, level: 4, xp: 13, at: at - (index + 1) * minute,
  }))
  state.history = previous
  state.overrides.push({ buildingKey: 'cannon', level: 16, minutes: null, xp: 55 })
  const done = finish(state, 758, at)
  expect(done.history?.[0]).toMatchObject({ id: 758, level: 16, xp: 55, at, undo:{before:{id:758,level:15,worker:1}} })
  expect(done.history?.slice(1)).toEqual(previous.slice(0, 19))
  expect(state.history).toHaveLength(20)
  expect(state.history[0]?.id).toBe(1)
})

test('armory completion unblocks research on its own timeline', () => {
  const state = example(instance(1, 'armory', 1), instance(2, 'r_rifleman', 2))
  state.profile.hqLevel = 5
  const { steps, candidates } = plan(state, now)
  expect(candidates[1]?.eligible).toBe(false)
  expect(steps.map(s => [s.key, s.to, s.startAt])).toEqual([
    ['armory', 2, now], ['r_rifleman', 3, now + 45 * minute],
  ])
})

test('combined XP triggers one level and unlocks HQ, then HQ unlocks armory', () => {
  const state = example(instance(1, 'headquarters', 20), instance(2, 'armory', 20),
    instance(3, 'r_mine', 5, now + minute), instance(4, 'cannon', 15, now + minute))
  state.profile.xpToNext = 84 // cannon 60 + mine 24
  state.overrides = [{ buildingKey: 'headquarters', level: 21, xp: null, minutes: 2 }]
  const { steps, levelUpAt } = plan(state, now)
  expect(levelUpAt).toBe(now + minute)
  expect(steps.filter(s => s.levelUpHere)).toHaveLength(1)
  expect(steps.find(s => s.key === 'headquarters')).toMatchObject({ startAt: levelUpAt, xp: 85 })
  expect(steps.find(s => s.key === 'armory')?.startAt).toBe(now + 3 * minute)
  expect(finish(finish(state, 3), 4).profile).toMatchObject({ playerLevel: 53, xpToNext: null })
})

test('a single instance is re-ranked after every finish; unknown deadline is forecast only', () => {
  const state = example(instance(1, 'boomcannon', 6, null))
  state.instances[0]!.remainingMinutes = 5
  expect(isDue(state.instances[0]!, third)).toBeFalse()
  const { steps } = plan(state, now)
  expect(steps[0]).toMatchObject({ estimated: true, inProgress: true, finishAt: now + 600 * minute })
  expect(steps[1]).toMatchObject({ from: 7, startAt: steps[0]!.finishAt, inProgress: false })
  expect(steps.map(s => s.to)).toEqual([7, 8, 9, 10])
  expect(finish(state, 1).instances[0]?.level).toBe(7)
})

test('completion preserves zero overrides and syncs headquarters with the profile', () => {
  const state = example(instance(1, 'headquarters', 20, first))
  state.profile.xpToNext = 40
  state.overrides = [{ buildingKey: 'headquarters', level: 21, minutes: null, xp: 0 }]
  expect(nextData(state, 'headquarters', 21)).toEqual({ minutes: 3120, xp: 0, req: 53 })
  const done = finish(state, 1)
  expect(done.profile).toMatchObject({ hqLevel: 21, xpToNext: 40 })
  expect(plan(state, first).candidates[0]?.reason).toBe('待确认')
  expect(state.profile.hqLevel).toBe(20)
  expect(finish(done, 1)).toBe(done)
  expect(done.instances[0]?.level).toBe(21)
})

test('three recommendation modes honor their respective scores', () => {
  const state = example(instance(1, 'cannon', 7), instance(2, 'armory', 8), instance(3, 'sniper', 7))
  state.profile.builders = 1
  state.overrides = [
    { buildingKey: 'cannon', level: 8, minutes: 60, xp: 10 },
    { buildingKey: 'armory', level: 9, minutes: 120, xp: 18 },
    { buildingKey: 'sniper', level: 8, minutes: 240, xp: 30 },
  ]
  expect(plan(state, now).steps[0]?.id).toBe(1)
  state.profile.mode = 'balanced'
  expect(plan(state, now).steps[0]?.id).toBe(2)
  state.profile.mode = 'offline'
  expect(plan(state, now).steps[0]?.id).toBe(3)
  state.profile.offlineHours = 2
  expect(plan(state, now).steps[0]?.id).toBe(2)
})

test('empty and instantaneous schedules terminate', () => {
  expect(plan(example(), now)).toEqual({ candidates: [], steps: [], levelUpAt: null })
  const state = example(instance(1, 'sawmill', 0))
  const { steps } = plan(state, now)
  expect(steps).toHaveLength(3)
  expect(steps[0]?.finishAt).toBe(now)
  expect(steps[1]?.startAt).toBe(now)
  expect(steps[1]?.finishAt).toBe(now + 3000)
})
