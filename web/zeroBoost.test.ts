import {expect,test} from 'bun:test'
import {forecastSteps,HOUR,type Choice} from './boost'
import {nextData,type Inst,type State} from './engine'
import {availableAt} from './sleep'
import {initial} from './storage'
import {zeroBuildings} from './zeroBoost'

const at=(time:string)=>Date.parse('2026-12-31T'+time+'+08:00')
const item=(id:number,key:string,level:number,endsAt:number|null=null,worker?:number):Inst=>({
  id,buildingKey:key,level,endsAt,inProgress:endsAt!==null,remainingMinutes:null,worker,
})
function check(state:State,now:number,until:number,choice:Choice){
  const levels=new Map(state.instances.map(i=>[i.id,i.level]))
  const workers=new Map<number,number>(),busy=new Map<number,number>()
  let xp=0
  for(const j of choice.jobs){
    const s=j.step
    expect(s.kind).toBe('building')
    expect([1,2]).toContain(s.worker)
    expect(j.start).toBeGreaterThanOrEqual(Math.max(busy.get(s.id)??0,workers.get(s.worker)??0))
    expect(s.from).toBe(levels.get(s.id)!)
    expect(s.to).toBe(s.from!+1)
    expect(s).toMatchObject(nextData(state,s.key,s.to)!)
    if(!s.inProgress){
      expect(j.start).toBeGreaterThanOrEqual(now)
      expect(availableAt(state.profile,j.start)).toBe(j.start)
      expect(j.finish-j.start).toBe(Math.round(s.minutes*60000))
      expect(s.req).toBeLessThanOrEqual(s.key==='headquarters'?state.profile.playerLevel:state.profile.hqLevel)
    }
    expect(j).toMatchObject({before:j.finish,ready:availableAt(state.profile,j.finish),tickets:0,diamonds:0})
    expect(j.ready).toBeLessThanOrEqual(until)
    busy.set(s.id,j.ready)
    workers.set(s.worker,j.ready)
    levels.set(s.id,s.to)
    xp+=s.xp
  }
  expect(choice).toMatchObject({xp,tickets:0,diamonds:0})
}

for(const [time,xp] of [['10:36',480],['11:00',488]] as const){
  test(time+' 起算 48 小时，双工人不加速可达到独立枚举的建筑经验',()=>{
    const state=initial(),now=at(time),until=now+48*HOUR
    const steps=forecastSteps(state,now)
    const saved=structuredClone({state,steps})
    const result=zeroBuildings(state,steps,now,until)
    expect(result.xp).toBe(xp)
    expect(result.jobs.filter(j=>j.step.inProgress)).toHaveLength(2)
    check(state,now,until,result)
    expect({state,steps}).toEqual(saved)
  })
}

test('睡觉时到期的工位要等到起床才可接下一项，截止后完工的工位始终占用',()=>{
  const now=at('22:30'),morning=at('09:00')+24*HOUR
  const state=initial()
  state.instances=[item(91,'cannon',3,at('23:00'),2),item(82,'cannon',4,morning+2*HOUR,1)]
  const steps=forecastSteps(state,now)
  const run=(until:number)=>zeroBuildings(state,steps,now,until)
  expect(run(morning-1).xp).toBe(0)
  expect(run(morning).xp).toBe(18)
  const result=run(morning+HOUR)
  expect(result.xp).toBe(38)
  expect(result.jobs[1]).toMatchObject({start:morning,step:{id:91,worker:2,from:4,to:5}})
  check(state,now,morning+HOUR,result)
})

test('使用手动修正值、相同建筑的不同编号和真实等级门槛',()=>{
  const state=initial(),now=at('10:00'),until=now+HOUR
  state.profile.hqLevel=6
  state.instances=[item(901,'sniper',5),item(77,'sniper',5),item(103,'cannon',1)]
  state.overrides=[
    {buildingKey:'sniper',level:6,minutes:45,xp:34},
    {buildingKey:'sniper',level:7,minutes:15,xp:19},
    {buildingKey:'cannon',level:3,minutes:15,xp:1000}, // locked at HQ 6
  ]
  const result=zeroBuildings(state,forecastSteps(state,now),now,until)
  expect(result.xp).toBe(2*(34+19))
  check(state,now,until,result)
})

test('超长窗口、过短计时器以及非双工人配置交给其他搜索',()=>{
  const state=initial(),now=at('10:00')
  state.instances=[item(9,'sniper',0)]
  const steps=forecastSteps(state,now)
  expect(zeroBuildings(state,steps,now,now+48*HOUR).jobs).toHaveLength(0)
  expect(zeroBuildings(state,steps,now,now+10000*HOUR).jobs).toHaveLength(0)
  state.profile.builders=1
  expect(zeroBuildings(state,steps,now,now+60000).jobs).toHaveLength(0)
})
