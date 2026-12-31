import {expect,test} from 'bun:test'
import {HOUR,TICKET} from './boost'
import {emptyWallet,spend,undoSpend} from './boostWallet'
import {nextData,type State,type Step} from './engine'
import {availableAt} from './sleep'
import {initial} from './storage'
import {projectQueue,queueKey,type QueuePlan} from './queuePlan'

const at=(time:string,day=0)=>Date.parse('2026-12-31T'+time+'+08:00')+day*24*HOUR
const now=at('10:36'),end=now+48*HOUR
const wallet=(tickets=100)=>({...emptyWallet(),tickets})
const row=(q:QueuePlan,key:string)=>q.steps.find(s=>queueKey(s)===key)!

function validate(s:State,q:QueuePlan){
  const free=new Map<string,number>(),levels=new Map(s.instances.map(i=>[i.id,i.level]))
  let previous=0
  for(const step of q.steps){
    expect(step.startAt).toBeGreaterThanOrEqual(previous)
    previous=step.startAt
    if(!step.inProgress)expect(availableAt(s.profile,step.startAt)).toBe(step.startAt)
    expect(availableAt(s.profile,step.finishAt)).toBe(step.readyAt)
    expect(step.finishAt).toBeGreaterThanOrEqual(step.startAt)
    expect(levels.get(step.id)).toBe(step.from)
    expect(step.to).toBe(step.from!+1)
    expect(nextData(s,step.key,step.to)).toMatchObject({minutes:step.minutes,xp:step.xp})
    levels.set(step.id,step.to)
    for(const key of [step.kind+step.worker,String(step.id)]){
      expect(step.startAt).toBeGreaterThanOrEqual(free.get(key)??0)
      free.set(key,step.readyAt)
    }
  }
  const confirmed=q.steps.filter(x=>x.readyAt<=q.until)
  expect(confirmed.reduce((sum,s)=>sum+s.xp,0)).toBe(q.best.xp)
  expect(confirmed.map(queueKey).sort()).toEqual(q.best.jobs.map(j=>queueKey(j.step)).sort())
  expect(q.base.tickets).toBe(0)
  expect(q.base.diamonds).toBe(0)
  expect(q.jobs.size).toBe(q.best.jobs.filter(j=>j.tickets||j.diamonds).length)
  expect(q.best.jobs.reduce((sum,j)=>sum+j.tickets,0)).toBe(q.best.tickets)
  expect(q.best.jobs.reduce((sum,j)=>sum+j.diamonds,0)).toBe(q.best.diamonds)
  for(const j of q.best.jobs){
    const step=row(q,queueKey(j.step))
    expect(step.finishAt).toBe(j.finish)
    expect(step.readyAt).toBe(j.ready)
    expect(step.worker).toBe(j.step.worker)
    expect(step.startAt).toBe(step.inProgress?j.step.startAt:j.start)
    expect(q.jobs.has(queueKey(step))).toBe(!!(j.tickets||j.diamonds))
    if(j.tickets||j.diamonds){
      expect(availableAt(s.profile,j.start)).toBe(j.start)
      if(j.tickets){
        expect(step.kind).toBe('building')
        expect(j.diamonds).toBe(0)
        expect(j.tickets).toBeLessThanOrEqual(Math.ceil((j.before-j.start)/TICKET))
        expect(j.finish).toBe(Math.max(j.start,j.before-j.tickets*TICKET))
      }else expect(j.finish).toBe(j.start)
    }
    if(!step.inProgress)expect(j.before).toBe(j.start+Math.round(step.minutes*60000))
  }
  const totals={building:0,research:0}
  for(const step of q.steps.slice().sort((a,b)=>a.readyAt-b.readyAt||a.finishAt-b.finishAt)){
    totals[step.kind]+=step.xp
    expect(step.cumXp).toBe(totals[step.kind])
  }
}

test('100 张预览在完整队列命中每个目标等级，按可确认时间重算累计与升级门槛',()=>{
  const s=initial(),w=wallet()
  s.profile.xpToNext=600
  const before=structuredClone(s)
  const q=projectQueue(s,now,w,end)
  expect(s).toEqual(before)
  expect(w).toEqual(wallet())
  // The frozen-order planner's benchmark was 554 without tickets, 748 with.
  expect(q.base.xp).toBeGreaterThanOrEqual(554)
  expect(q.best.xp).toBeGreaterThan(748)
  expect(q.best.xp).toBeGreaterThan(q.base.xp)
  expect(q.best.tickets).toBeGreaterThan(0)
  expect(q.best.tickets).toBeLessThanOrEqual(100)
  expect(q.best.diamonds).toBe(0)
  expect(q.jobs.size).toBeGreaterThan(0)
  const chronological=q.steps.slice().sort((a,b)=>a.readyAt-b.readyAt||a.finishAt-b.finishAt)
  let earned=0
  const milestone=chronological.find(x=>(earned+=x.xp)>=600)!
  expect(q.levelUpAt).toBe(milestone.readyAt)
  expect(q.steps.filter(s=>s.levelUpHere).map(queueKey)).toEqual([queueKey(milestone)])
  validate(s,q)
})

test('一张券改变睡前的建筑选择，起床前无法确认的完工不计入截止经验',()=>{
  const s:State={
    profile:{...initial().profile,builders:1,hqLevel:29,playerLevel:80},
    instances:['sniper','cannon'].map((buildingKey,id)=>({
      id:id+1,buildingKey,level:28,inProgress:false,remainingMinutes:null,endsAt:null
    })),
    overrides:[
      {buildingKey:'sniper',level:29,minutes:45,xp:10},
      {buildingKey:'cannon',level:29,minutes:70,xp:15}
    ]
  }
  const q=projectQueue(s,at('22:00'),wallet(1),at('08:30',1))
  expect(q.base.xp).toBe(10)
  expect(q.base.jobs.map(j=>j.step.key)).toEqual(['sniper'])
  expect(q.best).toMatchObject({tickets:1,xp:15})
  expect(q.best.jobs.map(j=>j.step.key)).toEqual(['cannon'])
  expect(row(q,'2-29').readyAt).toBe(at('22:55'))
  validate(s,q)
})

test('短队列扩展到覆盖全部推荐与前置，保留并行建筑和研究',()=>{
  const s=initial()
  s.profile.queueSteps=3
  const q=projectQueue(s,now,wallet(),end)
  expect(q.steps.filter(x=>x.kind==='building'&&!x.inProgress).length).toBeGreaterThan(3)
  expect(q.steps.filter(x=>x.kind==='research'&&!x.inProgress).length).toBeGreaterThanOrEqual(3)
  validate(s,q)
  const noBoost=projectQueue(s,now,wallet(0),end)
  expect(noBoost.jobs.size).toBe(0)
  expect(noBoost.best.xp).toBe(noBoost.base.xp)
  expect(noBoost.best.xp).toBe(q.base.xp)
  expect(noBoost.steps.filter(x=>x.kind==='building'&&!x.inProgress).length).toBeGreaterThanOrEqual(3)
})

test('在建项目开工时间保持不变，截止后续项按空闲时间提前，实用券重算并可还原',()=>{
  const s=initial(),until=now+3*HOUR
  s.wallet={...wallet(),reserve:98}
  const first=s.instances.find(i=>i.id===758)!
  first.startedAt=now-4*HOUR
  const q=projectQueue(s,now,s.wallet,until)
  const job=q.jobs.get('758-16')!
  expect(job).toMatchObject({start:now,before:at('13:53'),tickets:2})
  expect(row(q,'758-16')).toMatchObject({startAt:first.startedAt,finishAt:at('13:23')})
  const next=q.steps.find(j=>j.kind==='building'&&j.worker===1&&!j.inProgress)!
  expect(next.startAt).toBe(at('13:23'))
  expect(next.finishAt).toBe(at('13:23')+Math.round(next.minutes*60000))
  expect(first.endsAt).toBe(at('13:53'))
  validate(s,q)
  const used=spend(s,first.id,job.tickets,0,now)
  expect(used.wallet!.tickets).toBe(98)
  expect(used.instances.find(i=>i.id===758)!.endsAt).toBe(job.finish)
  const revised=projectQueue(used,now,used.wallet!,until)
  expect(revised.jobs.has('758-16')).toBeFalse()
  validate(used,revised)
  const undone=undoSpend(used,used.wallet!.history[0]!)
  expect(projectQueue(undone,now,undone.wallet!,until)).toEqual(q)
})

test('研究所仅采用本轮允许且付得起的钻石报价，不会实际变更计时',()=>{
  const s=initial(),until=now+HOUR
  const w={...wallet(0),useDiamonds:true,diamonds:100,diamondLimit:20}
  const q=projectQueue(s,now,w,until,{765:20,758:21})
  expect(q.jobs.size).toBe(1)
  expect(q.jobs.get('765-3')).toMatchObject({diamonds:20,tickets:0,start:now})
  expect(row(q,'765-3').finishAt).toBe(now)
  expect(q.steps.find(j=>j.kind==='research'&&!j.inProgress)!.startAt).toBe(now)
  expect(s.instances.find(i=>i.id===765)!.endsAt).toBe(at('15:30',1))
  validate(s,q)
})

test('夜里打开只在起床后安排操作，跨工位升级不能提前占用同一个建筑',()=>{
  const s=initial(),asleep=at('03:15',1)
  for(const i of s.instances)if(i.inProgress)i.endsAt=at('04:00',1)
  const q=projectQueue(s,asleep,wallet(),asleep+36*HOUR)
  expect(q.jobs.size).toBeGreaterThan(0)
  expect([...q.jobs.values()].every(j=>j.start>=at('09:00',1))).toBeTrue()
  const active=q.steps.filter((j:Step)=>j.inProgress)
  expect(active.every(j=>j.finishAt===at('04:00',1)&&j.readyAt===at('09:00',1))).toBeTrue()
  validate(s,q)
})
