import { BUILDING_MAP, RESEARCH_MAP } from './catalog'
import { availableAt,searchWindow,type Pick } from './sleep'

export interface Inst {
  id: number
  buildingKey: string
  level: number | null
  inProgress: boolean
  endsAt: number | null
  remainingMinutes: number | null
  startedAt?: number | null
  estimated?: boolean
  worker?: number | null
}

export interface Override {
  buildingKey: string
  level: number
  minutes: number | null
  xp: number | null
}

export interface Completion {
  id: number
  level: number
  xp: number
  at: number
  undo?: {
    before: Inst
    next?: Inst
    playerLevel: number
    xpToNext: number|null
    hqLevel: number
  }
}

export interface State {
  wallet?: import('./boostWallet').Wallet
  profile: {
    playerLevel: number
    hqLevel: number
    xpToNext: number | null
    builders: number
    mode: 'sleep' | 'xp' | 'balanced' | 'offline'
    sleepTime?: number
    wakeTime?: number
    queueSteps: number
    offlineHours: number
    name: string
  }
  instances: Inst[]
  overrides: Override[]
  history?: Completion[]
}

type Kind = 'building' | 'research'
type Profile = State['profile']
interface Data { minutes: number; xp: number; req: number }

export interface Candidate extends Data {
  id: number
  key: string
  kind: Kind
  name: string
  label: string
  from: number | null
  to: number
  xph: number
  eligible: boolean
  reason: string
  score: number
  inProgress: boolean
  estimated: boolean
}

export interface Step extends Candidate {
  worker: number
  startAt: number
  finishAt: number
  /** Earliest possible player interaction after the timer has ended. */
  readyAt: number
  cumXp: number
  levelUpHere: boolean
}

const MINUTE = 60_000
const definition = (key: string) => BUILDING_MAP.get(key) ?? RESEARCH_MAP.get(key)

export function nextData(state: State, key: string, to: number): Data | null {
  const row = definition(key)?.levels[to - 1]
  if (!row) return null
  const ov = state.overrides.find(x => x.buildingKey === key && x.level === to)
  return { minutes: ov?.minutes ?? row[0], xp: ov?.xp ?? row[1], req: row[2] }
}

// Only one threshold is known. Never extrapolate the next one from a previous level.
export function credit(profile: Profile, key: string, to: number, xp: number): Profile {
  let { hqLevel, playerLevel, xpToNext } = profile
  if (key === 'headquarters') hqLevel = to
  if (xpToNext != null && xpToNext > 0) {
    xpToNext -= xp
    if (xpToNext <= 0) {
      playerLevel++
      xpToNext = null
    }
  }
  return { ...profile, hqLevel, playerLevel, xpToNext }
}

// Old backups have no assignments. Reserve valid positions first, then fill gaps
// without moving a job when another job finishes or its deadline is changed.
export function assignWorkers(state: State): Map<number, number> {
  const slots = new Map<number, number>()
  const used = { building: new Set<number>(), research: new Set<number>() }
  const jobs = state.instances.filter(i => i.inProgress).map(i => {
    const lab = RESEARCH_MAP.has(i.buildingKey)
    return { i, taken: lab ? used.research : used.building, limit: lab ? 1 : state.profile.builders }
  })
  for (const { i: { id, worker }, taken, limit } of jobs) {
    if (worker != null && Number.isInteger(worker) && worker >= 1 && worker <= limit && !taken.has(worker)) {
      taken.add(worker)
      slots.set(id, worker)
    }
  }
  for (const { i: { id }, taken } of jobs) {
    if (slots.has(id)) continue
    let worker = 1
    while (taken.has(worker)) worker++
    slots.set(id, worker)
    taken.add(worker)
  }
  return slots
}

export function finish(state: State, id: number, at = Date.now()): State {
  const item = state.instances.find(i => i.id === id)
  if (!item?.inProgress || item.level == null) return state
  const level = item.level + 1
  const data = nextData(state, item.buildingKey, level)
  if (!data || (item.level === 0 && RESEARCH_MAP.has(item.buildingKey))) return state
  const done = {
    ...item, level, inProgress: false, startedAt: null, endsAt: null,
    remainingMinutes: null, estimated: false, worker: null,
  }
  const slots = assignWorkers(state)
  const {playerLevel,xpToNext,hqLevel}=state.profile
  const undo = {before:{...item,worker:slots.get(id)!},playerLevel,xpToNext,hqLevel}
  return {
    ...state, profile: credit(state.profile, item.buildingKey, level, data.xp),
    history: [{ id, level, xp: data.xp, at, undo }, ...(state.history ?? [])].slice(0, 20),
    instances: state.instances.map(i => {
      if (i.id === id) return done
      const worker = slots.get(i.id)
      return worker && i.worker !== worker ? { ...i, worker } : i
    }),
  }
}

// A deadline is a prompt to verify progress in the game. Only finish records it.
export function isDue(i: Inst, now: number): boolean {
  return i.inProgress && i.endsAt != null && i.endsAt <= now
}

function scoreOf(p: Profile, weight: number, data: Data, xph: number): number {
  if (p.mode === 'balanced') return xph * weight
  if (p.mode === 'offline') {
    return data.minutes <= p.offlineHours * 60
      ? 10_000 + data.xp * 10 + xph : xph - data.minutes / 100
  }
  return xph
}

function rank(a: Candidate, b: Candidate): number {
  return b.score - a.score || b.xph - a.xph || a.minutes - b.minutes
}

export function plan(state: State, now: number): {
  steps: Step[]
  candidates: Candidate[]
  levelUpAt: number | null
} {
  let p = state.profile
  let armory = state.instances.find(i => i.buildingKey === 'armory')?.level ?? null
  const levels = new Map(state.instances.map(i => [i.id, i.level]))
  const busy = new Set(state.instances.filter(i => i.inProgress).map(i => i.id))
  const totals = new Map<string, number>()
  const order = new Map<string, number>()
  for (const { buildingKey: k } of state.instances) totals.set(k, (totals.get(k) ?? 0) + 1)
  const items = state.instances.map(i => {
    const key = i.buildingKey
    const def = definition(key)
    const n = (order.get(key) ?? 0) + 1
    order.set(key, n)
    const name = def?.name ?? key
    const label = totals.get(key)! > 1 ? name + ' #' + n : name
    const kind: Kind = RESEARCH_MAP.has(key) ? 'research' : 'building'
    return { i, key, name, label, kind, def }
  })

  function candidate({ i, key, name, label, kind, def }: typeof items[number]): Candidate {
    const from = levels.get(i.id) ?? null
    const to = (from ?? 0) + 1
    const data = from == null ? null : nextData(state, key, to)
    const research = kind === 'research'
    const inProgress = busy.has(i.id)
    let reason = ''
    if (!def) reason = '缺少升级数据'
    else if (from == null) reason = '未录入'
    else if (research && from === 0) reason = '未解锁'
    else if (!data) reason = '已满级'
    else if (inProgress) reason = isDue(i, now) ? '待确认' : research ? '研究中' : '升级中'
    else if (research) {
      if (armory == null) reason = '未录入研究所等级'
      else if (armory < data.req) reason = '需要研究所 ' + data.req + ' 级'
    } else if (key === 'headquarters') {
      if (p.playerLevel < data.req) reason = '需要玩家 ' + data.req + ' 级'
    } else if (p.hqLevel < data.req) reason = '需要司令部 ' + data.req + ' 级'
    const { minutes, xp, req } = data ?? { minutes: 0, xp: 0, req: 0 }
    const xph = xp * 60 / (minutes > 0 ? minutes : 1)
    return {
      id: i.id, key, kind, name, label, from, to, minutes, xp, req, xph,
      eligible: !reason, reason, inProgress,
      score: !reason && def && data ? scoreOf(p, def.weight, data, xph) : -1,
      estimated: inProgress && (i.endsAt == null || !!i.estimated),
    }
  }

  const candidates = items.map(candidate)
  const steps: Step[] = []
  let pending: Step[] = []
  let levelUpAt: number | null = null
  const capacity = { building: p.builders, research: 1 }
  const planned = { building: 0, research: 0 }
  const xp = { building: 0, research: 0 }
  const start = (c: Candidate, startAt: number, finishAt: number, worker = 1) => {
    while (pending.some(s => s.kind === c.kind && s.worker === worker)) worker++
    const step: Step = { ...c, worker, startAt, finishAt, readyAt:availableAt(p,finishAt), cumXp: 0, levelUpHere: false }
    pending.push(step)
    steps.push(step)
    busy.add(c.id)
  }

  // Forecast only: assume overdue jobs are confirmed now. Unknown times take
  // a full duration. Neither assumption changes the archive or live candidates.
  const active = candidates.flatMap((c, index) => {
    if (!c.inProgress || c.from == null || !nextData(state, c.key, c.to)
        || (c.kind === 'research' && c.from === 0)) return []
    const inst = items[index]!.i
    const finishAt = inst.endsAt == null ? now + Math.round(c.minutes * MINUTE) : Math.max(now, inst.endsAt)
    return [{ c, startAt: Math.min(now, inst.startedAt ?? now), finishAt }]
  })
  const assignments = assignWorkers(state)
  for (const row of active.sort((a, b) => a.finishAt - b.finishAt)) {
    start(row.c, row.startAt, row.finishAt, assignments.get(row.c.id))
  }

  // One clock for both tracks. Complete all jobs at each timestamp before picking
  // more, so research can unlock HQ and upgrading the armory can unlock research.
  const routes:Record<Kind,Pick[]>={building:[],research:[]}
  const horizon={building:0,research:0}
  let time = availableAt(p,now)
  for (;;) {
    const done=pending.filter(s=>s.readyAt<=time).sort((a,b)=>a.finishAt-b.finishAt)
    pending=pending.filter(s=>s.readyAt>time)
    for (const step of done) {
      levels.set(step.id, step.to)
      busy.delete(step.id)
      if(step.key==='armory'){armory=step.to;routes.research=[]}
      if(step.key==='headquarters')routes.building=[]
      xp[step.kind] += step.xp
      step.cumXp = xp[step.kind]
      const before = p.playerLevel
      p = credit(p, step.key, step.to, step.xp)
      if (p.playerLevel > before) {
        step.levelUpHere = true
        levelUpAt = step.readyAt
        routes.building=[]
      }
    }
    for (const kind of ['building', 'research'] as const) {
      const free = capacity[kind] - pending.filter(s => s.kind === kind).length
      const count = Math.min(free, p.queueSteps - planned[kind])
      if (count <= 0) continue
      const choices = items.filter(item => item.kind === kind && !busy.has(item.i.id))
        .map(candidate).filter(c => c.eligible).sort(rank)
      for(let n=0;n<count&&choices.length;n++){
        let index=0,worker=1
        if(p.mode==='sleep'){
          const valid=(choice?:Pick)=>choice&&choice.start===time
            &&!pending.some(s=>s.worker===choice.worker&&s.kind===kind)
            &&choices.some(c=>c.id===choice.id&&c.from===choice.from)
          if(!valid(routes[kind][0])){
            if(horizon[kind]-time<12*60*MINUTE)horizon[kind]=time+48*60*MINUTE
            routes[kind]=searchWindow(state,kind,time,levels,pending,p,armory,horizon[kind])
          }
          const pick=routes[kind].shift()
          if(pick&&valid(pick)){
            index=choices.findIndex(c=>c.id===pick.id)
            worker=pick.worker
          }
        }
        const c=choices.splice(index,1)[0]!
        start(c, time, time + Math.round(c.minutes * MINUTE),worker)
        planned[kind]++
      }
    }
    if (!pending.length) break
    time = Math.min(...pending.map(s => s.readyAt))
  }
  steps.sort((a, b) => a.startAt - b.startAt)
  return { steps, candidates, levelUpAt }
}
