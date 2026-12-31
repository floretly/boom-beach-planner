import { BUILDING_MAP, RESEARCH_MAP } from './catalog'
import type { Inst, State } from './engine'

export interface Spend {
  id: number
  level: number
  startedAt: number | null
  at: number
  before: number
  after: number
  tickets: number
  diamonds: number
}

export interface Wallet {
  tickets: number
  diamonds: number
  reserve: number
  diamondLimit: number
  useDiamonds: boolean
  until?: number
  history: Spend[]
}

export const MAX_BALANCE = 999999
const TICKET_MS = 15 * 60_000
const validAmount = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_BALANCE
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000

export function emptyWallet(): Wallet {
  return {tickets:0, diamonds:0, reserve:0, diamondLimit:0, useDiamonds:false, history:[]}
}

function balanceCheck(w: Wallet) {
  if (![w.tickets,w.diamonds,w.reserve,w.diamondLimit].every(validAmount)
    || w.reserve > w.tickets || w.diamondLimit > w.diamonds || typeof w.useDiamonds !== 'boolean') {
    throw new Error('请核对余额、保留券数和钻石预算。')
  }
}

// Reuse the same rules for imports and recorded actions. A past transaction
// need not match the current timer, balance, level, or use-diamonds setting.
export function checkSpend(entry: Spend, item: Inst) {
  const {id,level,startedAt,at,before,after,tickets,diamonds} = entry
  const research = RESEARCH_MAP.has(item.buildingKey)
  const def = RESEARCH_MAP.get(item.buildingKey) ?? BUILDING_MAP.get(item.buildingKey)
  if (item.id !== id || !def || !Number.isInteger(level) || level < (research ? 1 : 0) || level >= def.levels.length)
    throw new Error('加速项目或等级有误。')
  if (![at,before,after].every(validTime) || before <= at
      || (startedAt !== null && (!validTime(startedAt) || startedAt > at)))
    throw new Error('请核对加速操作和原始计时的时间。')
  if (!validAmount(tickets) || !validAmount(diamonds) || (tickets > 0) === (diamonds > 0))
    throw new Error('每次请选择一种加速方式，填写正整数。')
  if (tickets && research) throw new Error('省时券只能用于建筑。')
  if (tickets > Math.ceil((before - at) / TICKET_MS)) throw new Error('券数超过剩余计时所需，请减少用券数量。')
  const expected = tickets ? Math.max(at,before-tickets*TICKET_MS) : at
  if (after !== expected) throw new Error('加速记录中的时间与消耗不符。')
}

export function spend(state:State,id:number,tickets:number,diamonds:number,at:number): State {
  const item = state.instances.find(i=>i.id === id)
  if (!item?.inProgress || item.level == null || item.endsAt == null || item.endsAt <= at)
    throw new Error('请先核对游戏进度，只能加速仍在计时的项目。')
  const w = state.wallet ?? emptyWallet()
  balanceCheck(w)
  const before = item.endsAt
  const after = tickets ? Math.max(at,before-tickets*TICKET_MS) : at
  const entry:Spend = {id,level:item.level,startedAt:item.startedAt??null,at,before,after,tickets,diamonds}
  checkSpend(entry,item)
  if (tickets > w.tickets - w.reserve) throw new Error('可用省时券不足，请核对余额和保留数量。')
  if (diamonds && !w.useDiamonds) throw new Error('请先开启钻石加速。')
  if (diamonds > w.diamondLimit) throw new Error('超出钻石预算，请核对余额和预算。')
  const wallet = {...w,tickets:w.tickets-tickets,diamonds:w.diamonds-diamonds,
    diamondLimit:w.diamondLimit-diamonds,history:[entry,...w.history].slice(0,20)}
  // Completion remains a separate, manual action, even if the timer hits zero.
  return {...state,wallet,instances:state.instances.map(i=>i.id===id?{...i,endsAt:after}:i)}
}

export function undoSpend(state:State,entry:Spend): State {
  const w = state.wallet
  if (!w || !w.history.includes(entry)) throw new Error('这条加速记录已撤销或已更新。')
  if (w.history.find(row=>row.id===entry.id)!==entry)
    throw new Error('该项目还有后续加速，请先撤销最近一次。')
  const item = state.instances.find(i=>i.id===entry.id)
  if (!item?.inProgress || item.level!==entry.level || item.endsAt!==entry.after
      || (item.startedAt??null)!==entry.startedAt)
    throw new Error('该项目已完成或计时有变动，请先核对当前进度。')
  checkSpend(entry,item)
  // Reverse just this debit, preserving unrelated spends and later top-ups.
  const wallet = {...w,tickets:w.tickets+entry.tickets,diamonds:w.diamonds+entry.diamonds,
    diamondLimit:w.diamondLimit+entry.diamonds,history:w.history.filter(row=>row!==entry)}
  balanceCheck(wallet)
  return {...state,wallet,instances:state.instances.map(i=>i.id===entry.id?{...i,endsAt:entry.before}:i)}
}
