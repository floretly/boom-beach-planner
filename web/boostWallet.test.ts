import { expect, test } from 'bun:test'
import { finish, isDue, type State } from './engine'
import { initial, parseBackup, backupJSON } from './storage'
import { undoCompletion } from './rollback'
import { emptyWallet, spend, undoSpend } from './boostWallet'

const now = Date.parse('2026-12-31T10:30:00+08:00')
const minute = 60000
const make = (): State => ({...initial(),wallet:{...emptyWallet(),tickets:100,reserve:5,diamonds:80,diamondLimit:45}})
const item = (s: State,id=758) => s.instances.find(i=>i.id===id)!

test('空钱包没有假设余额，未开启钻石。用券只改当前建筑的完成时刻和余额',()=>{
  expect(emptyWallet()).toEqual({tickets:0,reserve:0,diamonds:0,diamondLimit:0,useDiamonds:false,history:[]})
  const state = make()
  item(state).startedAt = now - 1000
  const original = structuredClone(state)
  const next = spend(state,758,10,0,now)
  expect(state).toEqual(original)
  expect(next.wallet).toMatchObject({tickets:90,reserve:5,diamonds:80,diamondLimit:45})
  expect(item(next)).toEqual({...item(state),endsAt:item(state).endsAt!-150*minute})
  expect(next.instances.filter(i=>i.id!==758)).toEqual(state.instances.filter(i=>i.id!==758))
  expect(next.profile).toEqual(state.profile)
  expect(next.history).toEqual(state.history)
  expect(next.wallet!.history[0]).toMatchObject({id:758,level:15,startedAt:now-1000,at:now,
    before:item(state).endsAt!,after:item(next).endsAt!,tickets:10,diamonds:0})
  const reloaded = parseBackup(backupJSON(next))
  expect(undoSpend(reloaded,reloaded.wallet!.history[0]!)).toEqual(state)
})

test('不足一张可用一张，超额拒绝。到时后不自动完工，撤销完工后才能撤销加速',()=>{
  const s=make()
  item(s).endsAt=now+minute
  expect(()=>spend(s,758,2,0,now)).toThrow()
  const next=spend(s,758,1,0,now)
  expect(item(next)).toMatchObject({endsAt:now,level:15,inProgress:true})
  expect(isDue(item(next),now)).toBeTrue()
  expect(()=>spend(next,758,1,0,now)).toThrow()
  const confirmed=finish(next,758,now+1)
  expect(confirmed.wallet!.tickets).toBe(99)
  expect(()=>undoSpend(confirmed,confirmed.wallet!.history[0]!)).toThrow()
  const undone=undoCompletion(confirmed,confirmed.history![0]!)
  if('error' in undone) throw new Error(undone.error)
  const restored=undoSpend(undone.state,undone.state.wallet!.history[0]!)
  expect(restored.wallet).toEqual(s.wallet)
  expect(item(restored).endsAt).toBe(item(s).endsAt)
})

test('券仅限建筑，钻石要显式开启并受预算限制，研究按实际报价加速',()=>{
  const s=make()
  expect(()=>spend(s,765,1,0,now)).toThrow('建筑')
  expect(()=>spend(s,765,0,5,now)).toThrow('开启')
  s.wallet!.useDiamonds=true
  expect(()=>spend(s,765,0,46,now)).toThrow('预算')
  const next=spend(s,765,0,45,now)
  expect(next.wallet).toMatchObject({tickets:100,diamonds:35,diamondLimit:0})
  expect(item(next,765)).toEqual({...item(s,765),endsAt:now})
  const reload=parseBackup(backupJSON(next))
  expect(undoSpend(reload,reload.wallet!.history[0]!)).toEqual(s)
})

test('无效数值、空闲工位、未校准任务和超过可用库存的用券被拒绝',()=>{
  const s=make()
  s.wallet!.useDiamonds=true
  for (const [tickets,diamonds] of [[0,0],[1,2],[0.5,0],[-1,0],[NaN,0],[0,Infinity]] as const)
    expect(()=>spend(s,758,tickets,diamonds,now)).toThrow()
  expect(()=>spend(s,764,1,0,now)).toThrow()
  expect(()=>spend(s,9999,1,0,now)).toThrow()
  expect(()=>spend(s,758,1,0,NaN)).toThrow()
  expect(()=>spend(initial(),758,1,0,now)).toThrow()
  s.wallet!.reserve=99
  expect(()=>spend(s,758,2,0,now)).toThrow('不足')
  item(s).endsAt=null
  expect(()=>spend(s,758,1,0,now)).toThrow()
})

test('不同工位可独立撤销，保留之后兑换和其他消费。不允许重复撤销或覆盖新计时',()=>{
  const a=spend(make(),758,1,0,now)
  const b=spend(a,758,2,0,now+1)
  const c=spend(b,761,3,0,now+2)
  c.wallet!.tickets+=10
  const [other,last,first]=c.wallet!.history
  expect(()=>undoSpend(c,first!)).toThrow()
  const d=undoSpend(c,last!)
  expect(d.wallet!.tickets).toBe(106)
  expect(item(d,761)).toEqual(item(c,761))
  expect(item(d)).toEqual(item(a))
  expect(()=>undoSpend(d,last!)).toThrow()
  const e=undoSpend(d,first!)
  expect(e.wallet!.tickets).toBe(107)
  for (const update of [{startedAt:now},{level:10},{endsAt:now+minute},{inProgress:false}]){
    const copy=structuredClone(e)
    Object.assign(item(copy,761),update)
    expect(()=>undoSpend(copy,copy.wallet!.history[0]!)).toThrow()
  }
  expect(undoSpend(e,other!).wallet!.tickets).toBe(110)
})

test('仅保留最近 20 笔加速和独立的完成记录，超出余额上限的撤销不丢失记录',()=>{
  let s=make()
  s.history=[{id:758,at:now-60000,level:15,xp:1}]
  item(s).endsAt=now+24*60*minute
  for(let n=0;n<22;n++)s=spend(s,758,1,0,now+n)
  expect(s.wallet!.history).toHaveLength(20)
  expect(s.wallet!.history[19]!.at).toBe(now+2)
  expect(s.history).toHaveLength(1)
  expect(parseBackup(backupJSON(s))).toEqual(s)
  s.wallet!.tickets=999999
  expect(()=>undoSpend(s,s.wallet!.history[0]!)).toThrow()
  expect(s.wallet!.history).toHaveLength(20)
})
