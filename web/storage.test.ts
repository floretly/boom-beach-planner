import { afterEach, expect, test } from 'bun:test'
import { backupJSON, initial, parseBackup, readSave, saveState, STORAGE_KEY } from './storage'
import { emptyWallet, spend } from './boostWallet'
import type { State } from './engine'
import seedData from './seed.json'

const seed = seedData as State

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
function mockStorage(raw: string | null = null) {
  const data = new Map<string, string>()
  if (raw !== null) data.set(STORAGE_KEY, raw)
  const store = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  return store
}
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('原始等级、修正和倒计时时刻完整保留，副本互不影响', () => {
  const storage = mockStorage()
  const { state, error } = readSave()
  expect(error).toBeNull()
  expect(storage.getItem(STORAGE_KEY)).toBeNull()
  expect(state).toEqual(seed)
  expect(parseBackup(JSON.stringify(seed))).toEqual(seed)
  expect(state.instances.length).toBe(100)
  state.instances[0]!.level = 1
  state.overrides[0]!.xp = 100
  expect(initial().instances[0]!.level).toBeNull()
  expect(initial().overrides[0]!.xp).toBe(85)
})

test('首次读取兼容旧版，保存后旧页面的自动结算不会覆盖新版进度', () => {
  const storage = mockStorage()
  const oldKey = 'island-xp:planner:v1'
  expect(STORAGE_KEY).toBe('island-xp:planner:v5')
  const legacy = initial()
  legacy.profile.xpToNext = 125
  const task = legacy.instances.find(i => i.inProgress)!
  task.endsAt = 1
  task.worker = 1
  const oldText = backupJSON(legacy)
  storage.setItem(oldKey, oldText)
  const { state, error } = readSave()
  expect(error).toBeNull()
  expect(state).toEqual(legacy)
  expect(storage.getItem(STORAGE_KEY)).toBeNull()
  state.profile.name = '新版'
  expect(saveState(state)).toBeTrue()
  expect(storage.getItem(oldKey)).toBe(oldText)
  const saved = storage.getItem(STORAGE_KEY)!
  expect(JSON.parse(saved).version).toBe(1)
  expect(parseBackup(saved)).toEqual(state)
  task.inProgress = false
  task.level = task.level! + 1
  task.endsAt = null
  storage.setItem(oldKey, backupJSON(legacy))
  expect(readSave()).toEqual({ state, error: null })
})

test('优先继承 v2 的完工历史，保留 v1 和 v2 旧值，隔离后续旧页面写入', () => {
  const storage = mockStorage()
  const v1 = 'island-xp:planner:v1', v2 = 'island-xp:planner:v2'
  const legacy = initial()
  legacy.profile.xpToNext = 87
  legacy.history = [{id:758, level:15, xp:55, at:1798696380000}]
  const oldJSON = JSON.stringify({format:'island-xp',version:1,state:legacy})
  storage.setItem(v1, JSON.stringify(seed))
  storage.setItem(v2, oldJSON)
  expect(readSave()).toEqual({state:legacy,error:null})
  expect(parseBackup(oldJSON)).toEqual(legacy)
  expect(storage.getItem(STORAGE_KEY)).toBeNull()
  legacy.profile.name = '已迁移'
  expect(saveState(legacy)).toBeTrue()
  expect(storage.getItem(v2)).toBe(oldJSON)
  expect(storage.getItem(v1)).toBe(JSON.stringify(seed))
  storage.setItem(v2, backupJSON(seed))
  expect(readSave()).toEqual({state:legacy,error:null})
})

test('v5 先读取 v4 的策略与计时，加速记录和余额独立持久化', () => {
  const storage = mockStorage()
  const old = initial()
  Object.assign(old.profile,{sleepTime:1200,wakeTime:450,mode:'xp'})
  storage.setItem('island-xp:planner:v3', backupJSON(seed))
  const raw = backupJSON(old)
  storage.setItem('island-xp:planner:v4',raw)
  expect(readSave()).toEqual({state:old,error:null})
  const state = spend({...old,wallet:{...emptyWallet(),tickets:100,reserve:2,until:1798696380000}},758,5,0,1798680000000)
  expect(saveState(state)).toBeTrue()
  expect(storage.getItem('island-xp:planner:v4')).toBe(raw)
  storage.setItem('island-xp:planner:v4',backupJSON(seed))
  expect(readSave()).toEqual({state,error:null})
  expect(parseBackup(backupJSON(state))).toEqual(state)
})

test('省时券、钻石以及加速历史校验失败不能覆盖有效存档', () => {
  const storage = mockStorage()
  const state = spend({...initial(),wallet:{...emptyWallet(),tickets:100,diamonds:50}},758,1,0,1798680000000)
  const wallet = state.wallet!
  const entry = wallet.history[0]!
  expect(saveState(state)).toBeTrue()
  const stored = storage.getItem(STORAGE_KEY)
  const badEntries = [{id:9999},{id:765,level:2},{level:-1},{before:null},{before:entry.at},
    {at:entry.before},{after:entry.after+1},{startedAt:entry.at+1},{tickets:0},{diamonds:1},{tickets:5.2}]
  for (const invalid of [
    {tickets:-1},{diamonds:1000000},{reserve:100},{diamondLimit:51},{useDiamonds:'yes'},
    {until:null},{until:-1},{until:'date'},{until:1234.33},
    {history:null},{history:Array(21).fill(entry)},...badEntries.map(change=>({history:[{...entry,...change}]}))
  ]) {
    const next = {...state,wallet:{...wallet,...invalid}} as State
    expect(()=>parseBackup(JSON.stringify(next))).toThrow()
    expect(saveState(next)).toBeFalse()
    expect(storage.getItem(STORAGE_KEY)).toBe(stored)
  }
  expect(readSave()).toEqual({state,error:null})
})

test('新版存档损坏时提示错误，不退回旧版数据', () => {
  const storage = mockStorage('')
  const old = initial()
  old.profile.name = '旧版'
  storage.setItem('island-xp:planner:v1', backupJSON(old))
  expect(readSave().error).toContain('无法读取')
  expect(storage.getItem(STORAGE_KEY)).toBe('')
  const previous = mockStorage()
  previous.setItem('island-xp:planner:v2', '{')
  previous.setItem('island-xp:planner:v1', backupJSON(old))
  expect(readSave().error).toContain('无法读取')
  expect(previous.getItem(STORAGE_KEY)).toBeNull()
})

test('完工历史按原顺序保存，JSON 版本与没有历史的备份兼容', () => {
  mockStorage()
  const base = initial()
  const history = base.instances.filter(i=>i.level && !i.inProgress).slice(0,20)
    .map((i,n)=>({id:i.id,level:i.level!,xp:n,at:1798696380000-n*1000}))
  const state = {...base,history}
  expect(history.length).toBe(20)
  expect(saveState(state)).toBeTrue()
  expect(readSave().state).toEqual(state)
  expect(parseBackup(backupJSON(state))).toEqual(state)
  expect(parseBackup(backupJSON({...base,history:[]}))).toEqual({...base,history:[]})
  expect(parseBackup(backupJSON(base))).toEqual(seed)
  const badRecords = [null, [...history,history[0]], [{...history[0],id:99999}], [{...history[0],level:0}],
    [{...history[0],xp:-1}], [{...history[0],at:null}]]
  for (const entries of badRecords) {
    expect(()=>parseBackup(JSON.stringify({...base,history:entries}))).toThrow()
  }
  expect(readSave().state).toEqual(state)
})

function snapshots() {
  const base = initial()
  const task = base.instances.find(i=>i.id===758)!
  const before = {...task,worker:2,startedAt:1798650000000,estimated:false}
  const event = {id:task.id, level:16, xp:60, at:1798696380000}
  const undo = {before, playerLevel:52, xpToNext:13, hqLevel:20}
  const next = base.instances.find(i=>i.id===764)!
  const same = {...task,level:16,inProgress:false,endsAt:null,remainingMinutes:null,worker:null}
  // Both projects progressed further after the recorded event.
  Object.assign(task,{...same,level:17})
  base.profile.builders = 1
  base.profile.playerLevel = 53
  return {base,event,undo,before,next:{...next,level:5},same}
}

test('默认北京时间 23:00–09:00，v1 至 v3 及旧备份仅迁移策略，保留所有进度与撤销信息', () => {
  expect(initial().profile).toMatchObject({mode:'sleep',sleepTime:1380,wakeTime:540})
  const {base,event,undo,next} = snapshots()
  base.profile.queueSteps = 17
  base.profile.offlineHours = 8.5
  base.history = [{...event,undo:{...undo,next}}]
  const {sleepTime,wakeTime,...legacy} = base.profile
  for (const [index,mode] of ['xp','balanced','offline'].entries()) {
    const storage = mockStorage()
    const old = {...base,profile:{...legacy,mode}}
    const raw = JSON.stringify(old)
    const backup = JSON.stringify({format:'island-xp',version:1,state:old})
    const key = 'island-xp:planner:v'+(index+1)
    for (let n=1;n<=index;n++) storage.setItem('island-xp:planner:v'+n,backupJSON(seed))
    storage.setItem(key,backup)
    expect(parseBackup(raw)).toEqual(base)
    expect(parseBackup(backup)).toEqual(base)
    const {state,error} = readSave()
    expect(error).toBeNull()
    expect(state).toEqual(base)
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
    state.profile.mode = 'xp'
    expect(saveState(state)).toBeTrue()
    expect(storage.getItem(key)).toBe(backup)
    storage.setItem(key,'{')
    expect(readSave()).toEqual({state,error:null})
    expect(parseBackup(backupJSON(state))).toEqual(state)
  }
})

test('自定义同日、跨夜和午夜作息以及四种模式可反复保存和导入', () => {
  mockStorage()
  const state = initial()
  for (const [sleepTime,wakeTime] of [[60,515],[1439,0],[0,540],[1300,540]] as const) {
    for (const mode of ['sleep','xp','balanced','offline'] as const) {
      state.profile = {...state.profile,mode,sleepTime,wakeTime}
      expect(saveState(state)).toBeTrue()
      expect(readSave()).toEqual({state,error:null})
      expect(parseBackup(backupJSON(state))).toEqual(state)
    }
  }
})

test('拒绝缺一项、越界、相同或非整数的作息时间，保留原存档', () => {
  const storage = mockStorage(backupJSON(seed))
  for (const times of [
    {sleepTime:540},{wakeTime:1380},{sleepTime:1440},{wakeTime:-1},{sleepTime:1.5},
    {wakeTime:'09:00'},{sleepTime:null},{sleepTime:undefined},{wakeTime:undefined},
  ]) {
    const raw = JSON.stringify({...seed,profile:{...seed.profile,...times}})
    expect(()=>parseBackup(raw)).toThrow()
    expect(saveState(JSON.parse(raw))).toBeFalse()
  }
  expect(storage.getItem(STORAGE_KEY)).toBe(backupJSON(seed))
})

test('持久撤销支持只完工、连开其他建筑和同一座建筑，独立于后续进度', () => {
  mockStorage()
  const {base,event,undo,next,same} = snapshots()
  for (const data of [undo, {...undo,next}, {...undo,next:same,xpToNext:null}]) {
    const state = {...base, history:[{...event,undo:data}]}
    expect(saveState(state)).toBeTrue()
    expect(readSave()).toEqual({state,error:null})
    expect(parseBackup(backupJSON(state))).toEqual(state)
  }
  const lab = base.instances.find(i=>i.buildingKey==='r_cryoneer')!
  const mine = base.instances.find(i=>i.buildingKey==='r_mine')!
  const research = {...event,id:lab.id,level:3,undo:{...undo,before:{...lab,worker:1},next:mine}}
  const state = {...base,history:[research,event]}
  expect(parseBackup(backupJSON(state))).toEqual(state)
  expect(()=>parseBackup(JSON.stringify({...state,history:[{...research,undo:{
    ...research.undo,before:{...lab,worker:2},
  }}]}))).toThrow()
})

test('撤销快照必须匹配原项目、原等级、有效工位和队列，损坏时保留既有存档', () => {
  const {base,event,undo,next,before,same} = snapshots()
  const storage = mockStorage(backupJSON(base))
  const mine = base.instances.find(i=>i.buildingKey==='r_mine')!
  const bad = [
    null, {}, {...undo,playerLevel:0}, {...undo,hqLevel:30}, {...undo,xpToNext:-1},
    ...[{id:756},{buildingKey:'boomcannon'},{level:14},{inProgress:false},
      {worker:undefined},{worker:null},{worker:5},{startedAt:-1},{estimated:2}]
      .map(change=>({...undo,before:{...before,...change}})),
    ...[null, mine, {...same,level:15}, {...next,id:99999}, {...next,buildingKey:'cannon'},
      {...next,inProgress:true}, {...next,level:null}].map(n=>({...undo,next:n})),
  ]
  for (const data of bad) {
    const raw = JSON.stringify({...base,history:[{...event,undo:data}]})
    expect(()=>parseBackup(raw)).toThrow()
    expect(saveState(JSON.parse(raw))).toBeFalse()
  }
  expect(storage.getItem(STORAGE_KEY)).toBe(backupJSON(base))
})

test('新增建筑、时刻修正和模式切换可导出并重新导入', () => {
  mockStorage()
  const state = initial()
  state.profile.mode = 'offline'
  state.profile.offlineHours = 2.5
  state.instances.find(i => i.inProgress)!.startedAt = 1798650000000
  state.instances.push({ id: 900, buildingKey: 'cannon', level: 0, inProgress: false, remainingMinutes: null, endsAt: null })
  state.overrides.push({ buildingKey: 'r_smoke', level: 6, minutes: null, xp: 71 })
  const text = backupJSON(state)
  expect(parseBackup('\uFEFF' + text)).toEqual(state)
  expect(saveState(state)).toBeTrue()
  expect(readSave()).toEqual({ state, error: null })
  state.instances[0]!.level = 1
  expect(readSave().state.instances[0]!.level).toBeNull()
})

test('无效导入和写入不会局部篡改存档', () => {
  const data = backupJSON(initial())
  const storage = mockStorage(data)
  for (const text of ['null', 'not JSON', '{}', '[]', data.replace('"version":1', '"version":2')]) {
    expect(() => parseBackup(text)).toThrow()
  }
  for (const mutate of [
    (s: typeof seed) => s.profile.builders = 1,
    (s: typeof seed) => s.profile.queueSteps = 100,
    (s: typeof seed) => s.instances[0]!.level = 99,
    (s: typeof seed) => s.instances[0]!.buildingKey = 'unknown',
    (s: typeof seed) => s.instances[1]!.id = s.instances[0]!.id,
    (s: typeof seed) => s.instances[0]!.inProgress = true,
    (s: typeof seed) => s.overrides.push(s.overrides[0]!),
  ]) {
    const value = JSON.parse(JSON.stringify(seed))
    mutate(value)
    expect(() => parseBackup(JSON.stringify(value))).toThrow()
    expect(saveState(value)).toBeFalse()
    expect(storage.getItem(STORAGE_KEY)).toBe(data)
  }
})

test('损坏的本地数据仅提示，读取时不会覆盖', () => {
  const storage = mockStorage('{')
  const result = readSave()
  expect(result.error).toContain('无法读取')
  expect(result.state).toEqual(seed)
  expect(storage.getItem(STORAGE_KEY)).toBe('{')
})

test('无法访问存储或空间不足时保留内存副本，可恢复后再写入', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new Error('blocked') },
  })
  expect(readSave().error).toContain('导出备份')
  const state = initial()
  state.profile.xpToNext = 123
  expect(saveState(state)).toBeFalse()
  expect(readSave().state).toEqual(state)
  const old = backupJSON(initial())
  const storage = mockStorage(old)
  const write = storage.setItem
  storage.setItem = () => { throw new Error('quota') }
  state.profile.xpToNext = 111
  expect(saveState(state)).toBeFalse()
  expect(storage.getItem(STORAGE_KEY)).toBe(old)
  expect(readSave().state.profile.xpToNext).toBe(111)
  storage.setItem = write
  expect(saveState(state)).toBeTrue()
  expect(readSave().error).toBeNull()
  expect(storage.getItem(STORAGE_KEY)).toEqual(backupJSON(state))
})
