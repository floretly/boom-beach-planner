import {test,expect} from 'bun:test'
import {initial} from './storage'
import {plan,finish,type State,type Step} from './engine'
import {availableAt,effectiveRate,nextRest} from './sleep'
import {propose,continueTask} from './handoff'

const at = (hm:string,day=0) => Date.parse('2026-12-31T'+hm+'+08:00')+day*86400000
const now = at('10:20')
function validate(state:State,steps:Step[]){
  const occupied=new Map<string,number>()
  for(const s of steps){
    if(!s.inProgress)expect(availableAt(state.profile,s.startAt)).toBe(s.startAt)
    expect(s.readyAt).toBe(availableAt(state.profile,s.finishAt))
    for(const k of [s.kind+s.worker,String(s.id)]){
      expect(s.startAt).toBeGreaterThanOrEqual(occupied.get(k)??0)
      occupied.set(k,s.readyAt)
    }
  }
}

test('北京时间，睡眠开始时禁止安排新任务，起床时可以开工',()=>{
  const p=initial().profile
  for(const t of [at('22:59:59.999'),at('09:00'),at('11:30')])expect(availableAt(p,t)).toBe(t)
  for(const t of [at('23:00'),at('04:00',1),at('08:59:59.999',1)])expect(availableAt(p,t)).toBe(at('09:00',1))
  const custom={...p,sleepTime:60,wakeTime:8*60+15}
  expect(availableAt(custom,at('00:59'))).toBe(at('00:59'))
  expect(availableAt(custom,at('01:00'))).toBe(at('08:15'))
  expect(availableAt(custom,at('08:15'))).toBe(at('08:15'))
})
test('快照安排两条建筑路线，研究所避免凌晨换项，保留全部当前计时',()=>{
  const s=initial(),before=structuredClone(s)
  const {steps}=plan(s,now)
  expect(s).toEqual(before)
  validate(s,steps)
  const builds=steps.filter(a=>a.kind==='building'&&!a.inProgress)
  expect(builds.slice(0,4).map(x=>[x.worker,x.startAt,x.finishAt,x.readyAt])).toEqual([
    [1,at('13:53'),at('21:53'),at('21:53')],
    [2,at('15:39'),at('22:39'),at('22:39')],
    [1,at('21:53'),at('09:53',1),at('09:53',1)],
    [2,at('22:39'),at('08:39',1),at('09:00',1)],
  ])
  expect(effectiveRate(builds[3]!)).toBeCloseTo(50/(10+21/60),6)
  const summary=nextRest(s.profile,now,steps)!
  expect(summary.idle).toBe(21*60000)
  expect(summary.waiting).toEqual([builds[3]!])
  expect(nextRest(s.profile,now,builds)).toBeNull()
  const lab=steps.filter(a=>a.kind==='research'&&!a.inProgress)
  expect(lab[0]).toMatchObject({key:'r_mine',startAt:at('15:30',1),finishAt:at('20:30',1)})
  expect(lab[1]).toMatchObject({key:'r_boommine',startAt:at('20:30',1),finishAt:at('09:30',2)})
})
test('休息时空工位留到早上，经验优先仍可立即开始',()=>{
  const s=initial(),during=at('04:15')
  for(const i of s.instances){i.inProgress=false;i.endsAt=null;i.worker=null}
  const {steps}=plan(s,during)
  expect(steps.filter(x=>x.startAt===at('09:00'))).toHaveLength(3)
  validate(s,steps)
  s.profile.mode='xp'
  const xp=plan(s,during)
  expect(xp.steps.filter(x=>x.startAt===during)).toHaveLength(3)
  expect(xp.steps.every(x=>x.finishAt===x.readyAt)).toBe(true)
  expect(xp.steps[0]?.label).toBe('巨型加农炮 #4')
})
test('凌晨完工的建筑和研究只在起床时预估结算，原计时、等级及经验需手动确认',()=>{
  const s=initial()
  s.profile.xpToNext=1
  for(const i of s.instances)if(i.inProgress)i.endsAt=at('04:00',1)
  const orig=structuredClone(s)
  const {steps,levelUpAt}=plan(s,at('21:10'))
  expect(levelUpAt).toBe(at('09:00',1))
  expect(steps.filter(a=>a.inProgress&&a.finishAt===at('04:00',1))).toHaveLength(3)
  expect(steps.filter(a=>!a.inProgress&&a.startAt===at('09:00',1))).toHaveLength(3)
  const overdue=plan(s,at('06:45',1))
  expect(overdue.levelUpAt).toBe(at('09:00',1))
  expect(overdue.steps.filter(a=>a.inProgress)).toHaveLength(3)
  expect(s).toEqual(orig)
})
test('连续点四次升级下一个，工位与第一晚的实际安排一致',()=>{
  let s=initial()
  for(const [i,hm] of ['13:53','15:39','21:53','22:39'].entries()){
    const t=at(hm)
    const {steps}=plan(s,t)
    const current=steps.find(x=>x.inProgress&&x.readyAt===t)!
    const next=propose(s,current.id,t,steps)!.next!
    s=continueTask(s,current.id,next,t)!
    const started=s.instances.find(x=>x.id===next.id)!
    expect(started.worker).toBe(i%2+1)
    expect(started.endsAt).toBe([at('21:53'),at('22:39'),at('09:53',1),at('08:39',1)][i]!)
  }
  expect(s.history).toHaveLength(4)
  expect(s.instances.filter(x=>x.inProgress)).toHaveLength(3)
})
test('提前完工时连续操作使用实际时刻的推荐',()=>{
  const s=initial()
  const {steps}=plan(s,now)
  const current=steps[0]!
  const next=propose(s,current.id,now,steps)!.next!
  const after=plan(finish(s,current.id,now),now)
  expect(next.id).toBe(after.steps.find(x=>!x.inProgress&&x.kind===current.kind&&x.worker===current.worker)!.id)
})
test('修改作息后最多四名工人和研究所均遵守同一时段，任务不重复占用',()=>{
  for(const [sleepTime,wakeTime] of [[1310,615],[60,570],[0,480]] as const){
    const s=initial()
    Object.assign(s.profile,{builders:4,sleepTime,wakeTime,queueSteps:15})
    validate(s,plan(s,now).steps)
  }
})
