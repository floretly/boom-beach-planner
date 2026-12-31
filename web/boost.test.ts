import {expect,test} from 'bun:test'
import {allocate,forecastSteps,HOUR,TICKET,type Choice} from './boost'
import {emptyWallet,type Wallet} from './boostWallet'
import {type State,type Step} from './engine'
import {availableAt} from './sleep'
import {initial} from './storage'

const at=(time:string,day=0)=>Date.parse('2026-12-31T'+time+'+08:00')+day*24*HOUR
const now=at('10:36')
const money=(tickets=0,diamonds=0):Wallet=>({...emptyWallet(),tickets,diamonds,
  useDiamonds:diamonds>0,diamondLimit:diamonds})

// Tiny fixed queues let us check the allocation independently of the ranker.
function job(id:number,worker:number,start:number,minutes:number,xp:number,extra:Partial<Step>={}):Step {
  const finishAt=start+minutes*60000
  return {id,worker,kind:'building',key:'sniper',name:'狙击塔',label:'狙击塔 #'+id,
    from:1,to:2,minutes,xp,req:1,xph:xp*60/minutes,eligible:true,reason:'',
    inProgress:false,estimated:false,score:0,startAt:start,finishAt,readyAt:finishAt,
    cumXp:xp,levelUpHere:false,...extra}
}
function fixture(steps:Step[]):State{
  const {profile}=initial()
  return {profile,overrides:[],instances:steps.map(s=>({id:s.id,buildingKey:s.key,level:s.from,
    inProgress:s.inProgress,worker:s.worker,endsAt:s.inProgress?s.finishAt:null,remainingMinutes:null}))}
}

function checkPlan(state:State,choice:Choice,until:number){
  let xp=0,tickets=0,diamonds=0
  const busy=new Map<string,number>()
  const seen=new Set<string>()
  for(const j of choice.jobs){
    const s=j.step,key=s.id+'/'+s.to
    expect(seen.has(key)).toBeFalse()
    seen.add(key)
    for(const k of [s.kind+s.worker,String(s.id)]){
      expect(j.start).toBeGreaterThanOrEqual(busy.get(k)??0)
      busy.set(k,j.ready)
    }
    if(!s.inProgress||j.tickets||j.diamonds)expect(availableAt(state.profile,j.start)).toBe(j.start)
    expect(j.ready).toBe(availableAt(state.profile,j.finish))
    expect(j.ready).toBeLessThanOrEqual(until)
    if(j.tickets){
      expect(s.kind).toBe('building')
      expect(j.finish).toBe(Math.max(j.start,j.before-j.tickets*TICKET))
      expect(j.diamonds).toBe(0)
    }else expect(j.finish).toBe(j.diamonds?j.start:j.before)
    xp+=s.xp;tickets+=j.tickets;diamonds+=j.diamonds
  }
  expect(choice).toMatchObject({xp,tickets,diamonds})
}

test('100 张试算不动存档或原队列，保留券不可分配，未加速的基线按可确认时间计算',()=>{
  const state=initial(),until=now+48*HOUR
  state.profile.queueSteps=3
  const original=structuredClone(state)
  const steps=forecastSteps(state,now)
  expect(steps.filter(s=>s.kind==='building'&&!s.inProgress).length).toBeGreaterThan(3)
  const w=money(100),quotes={758:10}
  const before=structuredClone({steps,w,quotes})
  const result=allocate(state,steps,now,until,w,quotes)
  const baseline=steps.filter(s=>s.readyAt<=until).reduce((sum,s)=>sum+s.xp,0)
  expect(result.base).toMatchObject({xp:baseline,tickets:0,diamonds:0})
  expect(result.best.xp).toBeGreaterThan(baseline)
  expect(result.best.tickets).toBeLessThanOrEqual(100)
  expect(result.best).toEqual(result.ticketsOnly)
  for(const choice of [result.base,result.best,result.efficient!])checkPlan(state,choice,until)
  const fewer=allocate(state,steps,now,until,{...w,reserve:75})
  expect(fewer.best.tickets).toBeLessThanOrEqual(25)
  expect(fewer.best.xp).toBeLessThanOrEqual(result.best.xp)
  expect(fewer.best.xp).toBeGreaterThanOrEqual(baseline)
  const all=allocate(state,steps,now,until,{...w,reserve:100})
  expect(all.best).toEqual(result.base)
  expect(all.efficient).toBeUndefined()
  expect(state).toEqual(original)
  expect({steps,w,quotes}).toEqual(before)
})

test('固定期限内跨工人比选，最大总经验与每券收益最高可以是不同方案',()=>{
  const steps=[job(1,1,now,75,10),job(2,2,now,105,24)]
  const run=(n:number)=>allocate(fixture(steps),steps,now,now+HOUR,money(n))
  expect(run(0).base.xp).toBe(0)
  expect(run(2).best).toMatchObject({tickets:1,xp:10})
  const {best,efficient}=run(3)
  expect(best).toMatchObject({tickets:3,xp:24})
  expect(efficient).toMatchObject({tickets:1,xp:10})
  expect(run(100).best).toMatchObject({tickets:4,xp:34})
  const equal=[steps[0]!,{...steps[1]!,xp:10}]
  expect(allocate(fixture(equal),equal,now,now+HOUR,money(3)).best).toMatchObject({xp:10,tickets:1})
})

test('与双工人所有小额用券组合逐一核对，总经验相同时选择最少券',()=>{
  const steps=[job(1,1,now,53,9),job(2,2,now,39,13),
    job(3,2,now+39*60000,58,27),job(4,1,now+53*60000,37,19)]
  const state=fixture(steps)
  for(const minutes of [30,50,60,90]){
    const until=now+minutes*60000
    const options:{xp:number;tickets:number}[]=[]
    // Exhaustive reference deliberately has no pruning or shared optimizer.
    for(let a=0;a<=4;a++)for(let b=0;b<=3;b++)
      for(let c=0;c<=4;c++)for(let d=0;d<=3;d++){
        const end=(m:number,k:number)=>Math.max(0,m-15*k)
        const x=end(53,a),y=end(39,b)
        const xp=Number(x<=minutes)*9+Number(y<=minutes)*13+
          Number(y+end(58,c)<=minutes)*27+Number(x+end(37,d)<=minutes)*19
        options.push({xp,tickets:a+b+c+d})
      }
    options.sort((a,b)=>b.xp-a.xp||a.tickets-b.tickets)
    for(let n=0;n<=12;n++){
      const {best}=allocate(state,steps,now,until,money(n))
      expect(best).toMatchObject(options.find(o=>o.tickets<=n)!)
    }
  }
})

test('建筑可以用券，研究仅可用已开启且有有效报价和预算的钻石，不重复消费',()=>{
  const steps=[job(1,1,now,120,20,{inProgress:true}),
    job(2,1,now,180,50,{inProgress:true,kind:'research',key:'r_mine'})]
  const state=fixture(steps)
  const run=(w:Wallet,quotes:Record<number,number>={})=>allocate(state,steps,now,now+HOUR,w,quotes)
  const w=money(100,30)
  for(const price of [0,-1,NaN,2.5,31]){
    expect(run(w,{2:price}).best).toMatchObject({xp:20,tickets:4,diamonds:0})
  }
  expect(run(w).best.xp).toBe(20)
  expect(run({...w,useDiamonds:false},{2:10}).best.xp).toBe(20)
  expect(run({...w,diamondLimit:9},{2:10}).best.xp).toBe(20)
  const result=run(w,{1:5,2:10})
  expect(result.best).toMatchObject({xp:70,tickets:4,diamonds:10})
  expect(result.ticketsOnly).toMatchObject({xp:20,tickets:4,diamonds:0})
  expect(result.best.jobs.find(j=>j.step.id===2)).toMatchObject({finish:now,ready:now,tickets:0,diamonds:10})
  expect(run(money(0,10),{1:5,2:10}).best).toMatchObject({xp:50,diamonds:10})
  expect(run(money(0,15),{1:5,2:10}).best).toMatchObject({xp:70,diamonds:15})
  expect(state.instances.every(s=>s.inProgress)).toBeTrue()
})

test('报价只对当前仍在计时的项目有效，未来排队和剩余时间未知的项目均不能套用',()=>{
  const steps=[job(1,1,now,120,20,{inProgress:true}),job(2,2,now,180,45)]
  const state=fixture(steps)
  state.instances[0]!.endsAt=null
  const {best}=allocate(state,steps,now,now+HOUR,money(1,100),{1:1,2:2})
  expect(best).toEqual({tickets:0,diamonds:0,jobs:[],xp:0})
})

test('完工恰逢 23:00 要等到 09:00，一张券能赶上睡前交接，过夜后同收益不浪费券',()=>{
  const start=at('22:40')
  const steps=[job(1,1,start,20,13,{inProgress:true,readyAt:at('09:00',1)})]
  const state=fixture(steps)
  const {base,best}=allocate(state,steps,start,at('08:59',1),money(100))
  expect(base.xp).toBe(0)
  expect(best).toMatchObject({xp:13,tickets:1})
  expect(best.jobs[0]!.ready).toBe(at('22:45'))
  const wake=allocate(state,steps,start,at('09:00',1),money(100))
  expect(wake.best).toMatchObject({xp:13,tickets:0})
  expect(wake.best.jobs[0]!.ready).toBe(at('09:00',1))
})

test('一张券即可赶在睡前接上 12 小时任务，增加库存不应多用券',()=>{
  const start=at('22:00'),wake=at('09:00',1),until=at('11:00',1)
  const steps=[job(1,1,start,60,10,{inProgress:true,readyAt:wake}),job(2,1,wake,720,20)]
  const state=fixture(steps)
  for(const balance of [1,100,480,481,1000,4000]){
    const {best,base}=allocate(state,steps,start,until,money(balance))
    expect(base.xp).toBe(10)
    expect(best).toMatchObject({xp:30,tickets:1})
    expect(best.jobs[0]!.tickets).toBe(1)
    expect(best.jobs[1]!.start).toBe(at('22:45'))
    expect(best.jobs[1]!.ready).toBe(at('10:45',1))
  }
})

test('休息中查看尚在施工的项目，实际完工在起床前，只有确认与接续推迟到起床时',()=>{
  const asleep=at('04:00',1),wake=at('09:00',1),finish=at('05:00',1)
  const steps=[job(1,1,at('21:00'),480,15,{inProgress:true,readyAt:wake}),job(2,1,wake,30,20)]
  const state=fixture(steps)
  const {best,base}=allocate(state,steps,asleep,wake+HOUR,money(100,10),{1:2})
  expect(best).toEqual(base)
  expect(best).toMatchObject({xp:35,tickets:0,diamonds:0})
  const current=best.jobs.find(j=>j.step.inProgress)!
  expect(current.start).toBeLessThanOrEqual(current.finish)
  expect(current.finish).toBe(finish)
  expect(current.ready).toBe(wake)
  expect(best.jobs.find(j=>!j.step.inProgress)!.start).toBe(wake)
})

test('夜里不开新任务或使用即时钻石报价，起床后可以用券',()=>{
  const asleep=at('04:00',1),wake=at('09:00',1)
  const steps=[job(1,1,asleep,330,30,{inProgress:true}),job(2,2,wake,30,20)]
  const state=fixture(steps),w=money(100,50)
  const late=allocate(state,steps,asleep,wake-1,w,{1:1})
  expect(late.best).toEqual({tickets:0,diamonds:0,jobs:[],xp:0})
  const {best}=allocate(state,steps,asleep,wake+TICKET,w,{1:1})
  expect(best).toMatchObject({tickets:2,diamonds:0,xp:50})
  expect(best.jobs.every(j=>j.start===wake)).toBeTrue()
})

test('工人之间接续同一建筑时，不提前越过前一级的完成时刻',()=>{
  const first=job(1,1,now,120,18,{inProgress:true})
  const other=job(2,2,now,60,10,{inProgress:true})
  const second=job(1,2,first.readyAt,60,24,{from:2,to:3})
  const state=fixture([first,other]),steps=[first,other,second]
  const early=allocate(state,steps,now,now+HOUR,money(4))
  expect(early.best.xp).toBe(28)
  checkPlan(state,early.best,now+HOUR)
  const later=allocate(state,steps,now,now+2*HOUR,money(4))
  expect(later.best).toMatchObject({tickets:4,xp:52})
  checkPlan(state,later.best,now+2*HOUR)
})
