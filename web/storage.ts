import { BUILDING_MAP, RESEARCH_MAP } from './catalog'
import type { Completion, Inst, State } from './engine'
import { checkSpend, MAX_BALANCE, type Spend, type Wallet } from './boostWallet'
import seed from './seed.json'

export const STORAGE_KEY = 'island-xp:planner:v5'
const FORMAT = 'island-xp'
const storageWarning = '当前浏览器无法保存进度，请在关闭页面前导出备份。'
let unsaved: string | null = null

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value), '备份中的记录格式有误。')
  return value as Record<string, unknown>
}

function num(value: unknown, min: number, max: number, label: string, integer = true): number {
  check(typeof value === 'number' && value >= min && value <= max && (!integer || Number.isSafeInteger(value)),
    `${label}应为 ${min} 到 ${max} 之间的${integer ? '整数' : '数值'}。`)
  return value
}

function timestamp(time: unknown) {
  return time === null ? null : num(time, 0, 8640000000000000, '时间戳')
}

function definition(key: unknown) {
  check(typeof key === 'string', '缺少建筑或研究名称。')
  const def = BUILDING_MAP.get(key) ?? RESEARCH_MAP.get(key)
  check(def, '备份包含当前版本无法识别的建筑或研究项目。')
  return def
}

function progress(row: Record<string, unknown>) {
  return {
    playerLevel: num(row.playerLevel, 1, 99, '玩家等级'),
    hqLevel: num(row.hqLevel, 1, 29, '司令部等级'),
    xpToNext: row.xpToNext === null ? null : num(row.xpToNext, 0, 100000, '升级所需经验'),
  }
}

function instance(raw: unknown): Inst {
  const row = record(raw)
  const { key, name, levels } = definition(row.buildingKey)
  const id = num(row.id, 1, Number.MAX_SAFE_INTEGER, '项目编号')
  const level = row.level === null ? null : num(row.level, 0, levels.length, name + '等级')
  check(typeof row.inProgress === 'boolean', `${name}的升级状态有误。`)
  if (row.inProgress) {
    check(level !== null && level < levels.length && (!RESEARCH_MAP.has(key) || level > 0), `${name}无法按此等级升级。`)
  }
  const item: Inst = {
    id, buildingKey: key, level, inProgress: row.inProgress,
    endsAt: timestamp(row.endsAt),
    remainingMinutes: row.remainingMinutes === null ? null : num(row.remainingMinutes, 0, 100000, '剩余分钟', false),
  }
  if (row.estimated !== undefined) {
    check(typeof row.estimated === 'boolean', '预计完成时间标记有误。')
    item.estimated = row.estimated
  }
  if (row.startedAt !== undefined) item.startedAt = timestamp(row.startedAt)
  if (row.worker !== undefined) item.worker = row.worker === null ? null : num(row.worker, 1, 4, '工位编号')
  return item
}

function completion(raw: unknown, items: Map<number, Inst>): Completion {
  const row = record(raw)
  const id = num(row.id, 1, Number.MAX_SAFE_INTEGER, '完工项目编号')
  const item = items.get(id)
  check(item, '完工记录中的项目不存在。')
  const entry: Completion = {
    id,
    level: num(row.level, 1, definition(item.buildingKey).levels.length, '完工等级'),
    xp: num(row.xp, 0, 10000, '完工经验'),
    at: num(row.at, 0, 8640000000000000, '确认时间'),
  }
  if (row.undo === undefined) return entry

  // Levels and available workers can change after a completion. Check the
  // snapshot against its own event, using today's roster only for identity.
  const data = record(row.undo)
  const before = instance(data.before)
  check(before.id === id && before.buildingKey === item.buildingKey, '撤销记录与完工项目不匹配。')
  check(before.inProgress && before.level === entry.level - 1, '撤销记录中的原始等级或状态有误。')
  const lab = RESEARCH_MAP.has(before.buildingKey)
  check(before.worker != null && (!lab || before.worker === 1), '撤销记录中的原工位无效。')
  entry.undo = {before, ...progress(data)}
  if (data.next !== undefined) {
    const next = instance(data.next)
    check(items.get(next.id)?.buildingKey === next.buildingKey, '撤销记录中连开的项目不存在或名称不匹配。')
    check(RESEARCH_MAP.has(next.buildingKey) === lab, '连开项目必须与完工项目属于同一条队列。')
    check(!next.inProgress && next.level !== null && next.level < definition(next.buildingKey).levels.length
      && (!lab || next.level > 0), '连开前的项目状态或等级有误。')
    check(next.id !== id || next.level === entry.level, '同一项目的连开等级与完工等级不符。')
    entry.undo.next = next
  }
  return entry
}

function wallet(raw: unknown, items: Map<number, Inst>): Wallet {
  const row = record(raw)
  const tickets = num(row.tickets,0,MAX_BALANCE,'省时券余额')
  const diamonds = num(row.diamonds,0,MAX_BALANCE,'钻石余额')
  const reserve = num(row.reserve,0,tickets,'保留券数')
  const diamondLimit = num(row.diamondLimit,0,diamonds,'钻石预算')
  check(typeof row.useDiamonds === 'boolean','钻石加速开关有误。')
  check(Array.isArray(row.history) && row.history.length <= 20,'加速记录应为最多 20 条的列表。')
  const history = row.history.map(raw => {
    const data = record(raw)
    const id = num(data.id,1,Number.MAX_SAFE_INTEGER,'加速项目编号')
    const item = items.get(id)
    check(item,'加速记录中的项目不存在。')
    const entry: Spend = {
      id, level:num(data.level,0,definition(item.buildingKey).levels.length-1,'加速前等级'),
      startedAt:timestamp(data.startedAt),
      at:num(data.at,0,8640000000000000,'加速时间'),
      before:num(data.before,0,8640000000000000,'原完工时间'),
      after:num(data.after,0,8640000000000000,'加速后完工时间'),
      tickets:num(data.tickets,0,MAX_BALANCE,'消耗券数'),
      diamonds:num(data.diamonds,0,MAX_BALANCE,'消耗钻石'),
    }
    checkSpend(entry,item)
    return entry
  })
  const result: Wallet = {tickets,diamonds,reserve,diamondLimit,useDiamonds:row.useDiamonds,history}
  if (row.until !== undefined) result.until = num(row.until,0,8640000000000000,'加速规划截止时间')
  return result
}

// Reconstruct only the known fields. A bad entry invalidates the whole import.
function validate(value: unknown): State {
  const root = record(value)
  const p = record(root.profile)
  check(typeof p.name === 'string' && p.name.trim() && p.name.length <= 100, '请检查玩家昵称。')
  check(p.mode === 'sleep' || p.mode === 'xp' || p.mode === 'balanced' || p.mode === 'offline', '无法识别推荐模式。')
  // Only pre-schedule saves lack both fields. Retain them even outside sleep mode
  // so an explicit return to XP mode survives later reloads and backup imports.
  const legacy = p.sleepTime === undefined && p.wakeTime === undefined
  const sleepTime = legacy ? seed.profile.sleepTime : num(p.sleepTime, 0, 1439, '睡觉时间')
  const wakeTime = legacy ? seed.profile.wakeTime : num(p.wakeTime, 0, 1439, '起床时间')
  check(sleepTime !== wakeTime, '睡觉和起床时间不能相同。')
  const profile: State['profile'] = {
    name: p.name,
    mode: legacy ? 'sleep' : p.mode,
    sleepTime, wakeTime,
    ...progress(p),
    builders: num(p.builders, 1, 4, '工人数'),
    queueSteps: num(p.queueSteps, 3, 30, '队列长度'),
    offlineHours: num(p.offlineHours, 0.5, 72, '离线时长', false),
  }
  check(Array.isArray(root.instances) && Array.isArray(root.overrides), '备份缺少项目清单或修正记录。')
  const items = new Map<number, Inst>()
  const counts = new Map<string, number>()
  let buildingSlots = 0, researchSlots = 0
  const instances = root.instances.map(instance)
  for (const item of instances) {
    const { id, buildingKey:key } = item
    const isResearch = RESEARCH_MAP.has(key)
    check(!items.has(id), '项目编号重复。')
    items.set(id,item)
    const count = (counts.get(key) ?? 0) + 1
    check(count <= (isResearch || key === 'headquarters' || key === 'armory' ? 1 : 12), `${definition(key).name}的数量有误。`)
    counts.set(key, count)
    if (item.inProgress) {
      if (isResearch) researchSlots++
      else buildingSlots++
    }
  }
  check(buildingSlots <= profile.builders && researchSlots <= 1, '进行中的项目超出了工人或研究所的数量。')
  const keys = new Set<string>()
  const overrides = root.overrides.map((raw) => {
    const row = record(raw)
    const { key, name, levels } = definition(row.buildingKey)
    const level = num(row.level, 1, levels.length, name + '修正等级')
    const pair = key + '/' + level
    check(!keys.has(pair), `${name} ${level} 级的修正记录重复。`)
    keys.add(pair)
    return {
      buildingKey: key, level,
      minutes: row.minutes === null ? null : num(row.minutes, 0, 100000, '升级分钟数', false),
      xp: row.xp === null ? null : num(row.xp, 0, 10000, '升级经验'),
    }
  })
  const state: State = { profile, instances, overrides }
  if (root.wallet !== undefined) state.wallet = wallet(root.wallet,items)
  if (root.history !== undefined) {
    check(Array.isArray(root.history) && root.history.length <= 20, '完工记录应为最多 20 条的列表。')
    state.history = root.history.map(raw => completion(raw, items))
  }
  return state
}

export function initial(): State {
  return validate(seed)
}

export function backupJSON(state: State): string {
  return JSON.stringify({ format: FORMAT, version: 1, state: validate(state) })
}

export function parseBackup(text: string): State {
  check(typeof text === 'string' && text.length <= 1024 * 1024, '请使用小于 1 MB 的 JSON 备份。')
  let data: unknown
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('无法读取 JSON，请选择升级助手导出的备份。') }
  const root = record(data)
  if ('format' in root || 'version' in root) {
    check(root.format === FORMAT && root.version === 1, '备份版本不兼容，请使用当前版本的备份。')
    return validate(root.state)
  }
  return validate(root)
}

export function readSave(): { state: State; error: string | null } {
  if (unsaved !== null) return { state: parseBackup(unsaved), error: storageWarning }
  let text: string | null
  // Older tabs cannot write to the current key. Never fall back past a corrupt save.
  try {
    text = localStorage.getItem(STORAGE_KEY)
      ?? localStorage.getItem('island-xp:planner:v4')
      ?? localStorage.getItem('island-xp:planner:v3')
      ?? localStorage.getItem('island-xp:planner:v2')
      ?? localStorage.getItem('island-xp:planner:v1')
  }
  catch { return { state: initial(), error: storageWarning } }
  try { return { state: text === null ? initial() : parseBackup(text), error: null } }
  catch { return { state: initial(), error: '本地存档无法读取，已临时载入初始数据。原存档未修改。' } }
}

export function saveState(state: State): boolean {
  let text: string
  try { text = backupJSON(state) }
  catch { return false }
  try {
    // setItem is atomic. Never remove the previous save before a write.
    localStorage.setItem(STORAGE_KEY, text)
    unsaved = null
    return true
  } catch {
    unsaved = text
    return false
  }
}
