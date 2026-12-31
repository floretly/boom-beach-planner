import {expect,test} from 'bun:test'
import {allocate,forecastSteps,HOUR,type Choice,type TimedJob} from './boost'
import {emptyWallet} from './boostWallet'
import {plan,type Inst,type State,type Step} from './engine'
import {extendJoint} from './jointTail'
import {availableAt} from './sleep'
import {initial} from './storage'

const at=(time:string,day=0)=>Date.parse('2026-12-31T'+time+':00+08:00')+day*24*HOUR
const now=at('10:36')
const blank:Choice={jobs:[],xp:0,tickets:0,diamonds:0}
const inst=(id:number,buildingKey:string,level:number):Inst=>({
  id,buildingKey,level,inProgress:false,endsAt:null,remainingMinutes:null
})
const example=(...instances:Inst[]):State=>({
  profile:{...initial().profile,builders:1,queueSteps:3},instances,overrides:[]
})

function verify(state:State,steps:Step[],until:number,best:Choice){
  const levels=new Map(state.instances.map(i=>[i.id,i.level]))
  const reserved=new Map<string,number>()
  for(const step of steps){
    expect(levels.get(step.id)).toBe(step.from)
    levels.set(step.id,step.to)
    if(!step.inProgress)expect(availableAt(state.profile,step.startAt)).toBe(step.startAt)
    for(const key of [step.kind+step.worker,String(step.id)]){
      expect(step.startAt).toBeGreaterThanOrEqual(reserved.get(key)??0)
      reserved.set(key,step.readyAt)
    }
  }
  const xp={building:0,research:0}
  for(const s of steps.slice().sort((a,b)=>a.readyAt-b.readyAt||a.finishAt-b.finishAt)){
    xp[s.kind]+=s.xp
    expect(s.cumXp).toBe(xp[s.kind])
  }
  const included=steps.filter(s=>s.readyAt<=until)
  expect(included.reduce((n,j)=>n+j.xp,0)).toBe(best.xp)
  expect(included).toHaveLength(best.jobs.length)
}

test('延长已优化的多工位排程，保留在建计时和窗口内每一级奖励',()=>{
  for(const hours of [2,24,48]){
    const state=initial(),until=now+hours*HOUR
    state.profile.queueSteps=14
    const forecast=forecastSteps(state,now)
    const {best}=allocate(state,forecast,now,until,{...emptyWallet(),tickets:100})
    const input=structuredClone({state,forecast,best})
    const {steps}=extendJoint(state,now,until,forecast,best)
    expect({state,forecast,best}).toEqual(input)
    verify(state,steps,until,best)
    expect(steps.filter(s=>s.inProgress)).toHaveLength(3)
    for(const kind of ['building','research']){
      expect(steps.filter(s=>s.kind===kind&&!s.inProgress).length).toBeGreaterThanOrEqual(14)
    }
  }
})

test('同建筑连续即时完成按等级顺序结算，真实计时起点不改',()=>{
  const state=example({...inst(1,'sniper',1),inProgress:true,worker:1,startedAt:now-HOUR,endsAt:now+3000})
  state.profile.xpToNext=3
  const forecast=plan(state,now).steps
  const jobs:TimedJob[]=forecast.slice(0,2).map(step=>({step,start:now,before:now+3000,
    finish:now,ready:now,tickets:1,diamonds:0}))
  const best={jobs,xp:7,tickets:2,diamonds:0}
  const {steps,levelUpAt}=extendJoint(state,now,now,forecast,best)
  verify(state,steps,now,best)
  expect(steps.map(s=>s.to)).toEqual([2,3,4,5])
  expect(steps[0]?.startAt).toBe(now-HOUR)
  expect(steps[1]?.levelUpHere).toBeTrue()
  expect(levelUpAt).toBe(now)
  expect(steps[2]?.startAt).toBe(now)
})

test('不能抢占另一工人稍后才使用的建筑',()=>{
  const state=example(inst(1,'sniper',3))
  state.profile.builders=2
  const forecast=plan(state,now).steps
  const start=now+HOUR,finish=start+15*60000
  const step={...forecast[0]!,worker:2}
  const best={jobs:[{step,start,before:finish,finish,ready:finish,tickets:0,diamonds:0}],
    xp:step.xp,tickets:0,diamonds:0}
  const {steps}=extendJoint(state,now,finish,forecast,best)
  verify(state,steps,finish,best)
  expect(steps[0]).toMatchObject({worker:2,startAt:start})
  expect(steps[1]?.startAt).toBe(finish)
})

test('延展按确认时间依次解锁玩家等级、司令部、研究所和后续研究',()=>{
  const state=example(inst(1,'headquarters',4),inst(2,'armory',1),inst(3,'r_mine',1))
  Object.assign(state.profile,{playerLevel:8,hqLevel:4,xpToNext:1})
  const time=at('22:40')
  const {steps,levelUpAt}=extendJoint(state,time,time,[],blank)
  verify(state,steps,time,blank)
  expect(steps[0]).toMatchObject({key:'r_mine',readyAt:at('09:00',1)})
  expect(levelUpAt).toBe(at('09:00',1))
  const hq=steps.find(s=>s.key==='headquarters')!
  const lab=steps.find(s=>s.key==='armory')!
  expect(hq.startAt).toBe(levelUpAt!)
  expect(lab.startAt).toBe(hq.readyAt)
  expect(steps.find(s=>s.key==='r_mine'&&s.to===3)?.startAt).toBe(lab.readyAt)
})

test('优先在空档安排跨截止任务，只有短项目时等到窗口后清醒时再开',()=>{
  const state=example(inst(1,'sniper',3),inst(2,'cannon',7))
  const first=extendJoint(state,now,now+HOUR,[],blank).steps[0]!
  expect(first).toMatchObject({id:2,startAt:now})
  expect(first.readyAt).toBeGreaterThan(now+HOUR)
  const short=example(inst(1,'sniper',3))
  const next=extendJoint(short,now,at('22:59'),[],blank).steps[0]!
  expect(next.startAt).toBe(at('09:00',1))
})
