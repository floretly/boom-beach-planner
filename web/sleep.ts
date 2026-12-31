import type {State,Step} from './engine'
import {BUILDING_MAP,RESEARCH_MAP} from './catalog'

type Profile = State['profile']
const M = 60_000, H = 60*M, DAY = 24*H, ZONE = 8*H
export const DEFAULT_SLEEP = 23*60, DEFAULT_WAKE = 9*60
export function formatWall(n:number){
  return [Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':')
}
export function sleepLabel(p:Profile){
  return formatWall(p.sleepTime??DEFAULT_SLEEP)+'–'+formatWall(p.wakeTime??DEFAULT_WAKE)
}

export function effectiveRate(step:Step){
  const hours=step.minutes/60+(step.readyAt-step.finishAt)/H
  return hours>0?step.xp/hours:step.xph
}

// Only summarize the next rest when the displayed queue covers every slot.
export function nextRest(p:Profile,now:number,steps:Step[]){
  if(p.mode!=='sleep'||availableAt(p,now)!==now)return null
  const bed=(p.sleepTime??DEFAULT_SLEEP)*M
  const start=now+(bed-(now+ZONE)%DAY+DAY)%DAY
  const end=availableAt(p,start)
  const jobs=steps.filter(s=>s.startAt<start&&s.finishAt>=start)
  if(jobs.length!==p.builders+1)return null
  const waiting=jobs.filter(s=>s.finishAt<end)
  return {waiting,end,idle:waiting.reduce((sum,s)=>sum+end-s.finishAt,0)}
}

// Beijing wall clock. Bedtime is inclusive, wake time exclusive. Never
// move a timer; move only the first opportunity to check it and start again.
export function availableAt(p:Profile,t:number){
  if(p.mode!=='sleep')return t
  const bed=(p.sleepTime??DEFAULT_SLEEP)*M,wake=(p.wakeTime??DEFAULT_WAKE)*M
  const local=((t+ZONE)%DAY+DAY)%DAY
  const asleep=bed>wake?local>=bed||local<wake:local>=bed&&local<wake
  return asleep?t+(wake-local+DAY)%DAY:t
}

export type Pick={id:number;start:number;from:number;worker:number}
type Row={i:number;id:number;group:number;xp:number;span:number;req:number;hq:boolean}
type Branch={
  levels:number[];free:number[];using:number[];path:Pick[]
  value:number;idle:number;score:number;duration:number;earned:number
}

// Compare concurrent routes over a 48h horizon using a bounded beam. Pending
// levels are reserved for the worker that owns them until their ready time.
// Global prerequisites are rechecked by the main event loop on every unlock.
export function searchWindow(state:State,kind:Step['kind'],time:number,
    levels:Map<number,number|null>,pending:Step[],p:Profile,armory:number|null,
    horizon:number):Pick[]{
  const research=kind==='research',workers=research?1:p.builders
  const roster=state.instances.filter(i=>RESEARCH_MAP.has(i.buildingKey)===research)
  const level=roster.map(i=>levels.get(i.id)??-1)
  const free=Array<number>(workers).fill(time),using=Array<number>(workers).fill(-1)
  for(const active of pending){
    if(active.kind!==kind)continue
    const wi=active.worker-1,ix=roster.findIndex(i=>i.id===active.id)
    free[wi]=active.readyAt;using[wi]=ix;level[ix]=active.to
  }
  const overrides=new Map(state.overrides.map(o=>[o.buildingKey+'/'+o.level,o]))
  const groups=new Map<string,number>()
  const rows=roster.map(({id,buildingKey:key},i)=>{
    const def=BUILDING_MAP.get(key)??RESEARCH_MAP.get(key)!
    if(!groups.has(key))groups.set(key,groups.size)
    const group=groups.get(key)!*64
    return def.levels.map((row,l):Row=>{
      const o=overrides.get(key+'/'+(l+1))
      return {id,i,group:group+l,req:row[2],hq:key==='headquarters',
        span:Math.round((o?.minutes??row[0])*M),xp:o?.xp??row[1]}
    })
  })
  const width=research?36:100
  const start:Branch={levels:level,free,using,path:[],score:0,value:0,duration:0,earned:0,idle:0}
  const cap=research?(armory??-1):p.hqLevel
  const end=Math.max(time+12*H,horizon)
  let best=start,frontier=[start]
  const seen=new Uint32Array(groups.size*64+64)
  let serial=0
  function accept(b:Branch){
    if(b.value>best.value+1e-6||Math.abs(b.value-best.value)<1e-6&&
      (b.idle<best.idle||!best.path.length))best=b
  }
  for(let depth=0;frontier.length&&depth<Math.max(14,workers*8);depth++){
    const next:Branch[]=[]
    for(const b of frontier){
      let w=0
      for(let j=1;j<workers;j++)if(b.free[j]!<b.free[w]!)w=j
      const t=b.free[w]!
      if(t>=end){accept(b);continue}
      serial++
      const actions:Row[]=[]
      for(let i=0;i<rows.length;i++){
        const l=b.levels[i]!
        if(l<0||research&&l===0)continue
        const row=rows[i]![l]
        if(!row||row.req>(row.hq?p.playerLevel:cap)||seen[row.group]===serial)continue
        let reserved=false
        for(let j=0;j<workers;j++)if(b.using[j]===i&&b.free[j]!>t){reserved=true;break}
        if(reserved)continue
        seen[row.group]=serial
        actions.push(row)
      }
      if(!actions.length){
        const later=b.free.filter(f=>f>t)
        if(!later.length){accept(b);continue}
        const delay=Math.min(...later)
        next.push({...b,free:b.free.map(f=>Math.max(f,delay))})
        continue
      }
      // Prune equivalent immediate actions. Jobs that open different future
      // tiers are still separate branches even when their immediate XP ties.
      const distinct=new Set<number>()
      for(const row of actions){
        const follow=rows[row.i]![b.levels[row.i]!+1]
        const key=(row.span*10001+row.xp)*10001+(follow?.xp??0)
        if(distinct.has(key))continue
        distinct.add(key)
        const finish=t+row.span,ready=availableAt(p,finish)
        const span=Math.max(ready-t,1),hours=span/H
        const blocked=(ready-finish)/H
        const l=b.levels[row.i]!
        const step={id:row.id,start:t,from:l,worker:w+1}
        const earned=b.earned+row.xp
        // Use the completed reward at the horizon. A small continuation value
        // for work crossing the boundary avoids rewarding end-of-window idling.
        const fraction=Math.min(1,(end-t)/span)
        const gain=row.xp*(fraction===1?1:.55*fraction)
        const idle=b.idle+blocked
        const duration=b.duration+hours
        // Among close routes, favor one that does not require acting within
        // the last few minutes before bed. This is a soft preference only.
        const nearBed=availableAt(p,t+15*M)>t+15*M
        // Charge idle time for the lost chance to earn XP (up to 6 XP/h).
        // Keep even a very short, low-reward job worth doing when unavoidable.
        const value=b.value+Math.max(.05*gain,gain-6*blocked*fraction-(nearBed?4:0))
        const score=earned/Math.max(.01,duration)-.052*idle-(nearBed?.05:0)
        const result:Branch={levels:b.levels.slice(),free:b.free.slice(),using:b.using.slice(),
          path:b.path.concat(step),value,idle,duration,earned,score}
        result.levels[row.i]=l+1
        result.free[w]=ready;result.using[w]=row.i
        if(result.free.every(f=>f>=end))accept(result)
        else next.push(result)
      }
    }
    next.sort((a,b)=>b.score-a.score||a.idle-b.idle||b.value-a.value)
    frontier=next.slice(0,width)
    for(const item of frontier)accept(item)
  }
  return best.path
}
