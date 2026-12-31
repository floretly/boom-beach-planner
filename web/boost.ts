import {plan,type State,type Step} from './engine'
import {availableAt} from './sleep'
import type {Wallet} from './boostWallet'

export const HOUR=3600000, TICKET=15*60000
export type Quotes=Record<number,number>
export interface TimedJob {
  step:Step; start:number; before:number; finish:number; ready:number
  tickets:number; diamonds:number
}
export interface Choice {
  xp:number; tickets:number; diamonds:number; jobs:TimedJob[]
}
type Slot={step:Step; release:number; timed:boolean}
type Path={at:number;used:number;jobs:TimedJob[];changes:number}

// Keep the same order per worker. At cross-worker handoffs, reserve the
// original unlock time, so no projected level is used twice or too early.
export function slots(state:State,steps:Step[],now:number){
  const lanes=new Map<string,Slot[]>(), known=new Map<number,Step>()
  const clocks=new Set(state.instances.filter(i=>i.inProgress&&i.endsAt!=null).map(i=>i.id))
  const track=(s:Step)=>s.kind+s.worker
  const gates:Step[]=[]
  const armory=state.instances.find(i=>i.buildingKey==='armory')?.level??0
  for(const step of steps){
    const key=track(step)
    if(!lanes.has(key))lanes.set(key,[])
    let release=now
    const hold=(prior?:Step)=>{
      if(prior&&track(prior)!==key)release=Math.max(release,prior.readyAt)
    }
    hold(known.get(step.id))
    if(!step.inProgress){
      if(step.kind==='research'&&step.req>armory)hold(gates.find(g=>g.key==='armory'&&g.to>=step.req))
      if(step.kind==='building'&&step.key!=='headquarters'&&step.req>state.profile.hqLevel)
        hold(gates.find(g=>g.key==='headquarters'&&g.to>=step.req))
      if(step.key==='headquarters'&&step.req>state.profile.playerLevel)
        release=Math.max(release,step.startAt)
    }
    lanes.get(key)!.push({step,release,timed:!step.inProgress||clocks.has(step.id)})
    known.set(step.id,step)
    if(step.key==='armory'||step.key==='headquarters')gates.push(step)
  }
  return Array.from(lanes.values())
}
const blank=():Choice=>({xp:0,tickets:0,diamonds:0,jobs:[]})

// For each prefix, preserve the earliest next start at each spend level.
// Arriving no earlier at greater cost can never improve a later job.
// A fresh in-game instant-finish quote provides a separate first-step branch.
function laneOptions(lane:Slot[],state:State,now:number,until:number,limit:number,instant:number){
  const p=state.profile
  const out:Choice[]=[blank()]
  let frontier:Path[]=[{at:now,used:0,jobs:[],changes:0}],xp=0
  for(const {step,release,timed} of lane){
    const next=new Map<number,Path>()
    const diamonds=step.inProgress?instant:0
    for(const prev of frontier){
      const start=availableAt(p,Math.max(release,prev.at))
      const before=step.inProgress?step.finishAt:start+Math.round(step.minutes*60000)
      const available=before-start
      if(start>until)continue
      const n=step.kind==='building'&&timed&&!diamonds&&available>0
        ?Math.min(limit-prev.used,Math.ceil(available/TICKET)):0
      const add=(tickets:number)=>{
        const finish=diamonds?start:tickets?Math.max(start,before-tickets*TICKET):before
        const ready=availableAt(p,finish)
        if(ready>until)return
        const used=prev.used+tickets, prior=next.get(used)
        const changes=prev.changes+Number(!!(tickets||diamonds))
        if(prior&&(prior.at<ready||prior.at===ready&&prior.changes<=changes))return
        const job={step,start:step.inProgress&&!tickets&&!diamonds?step.startAt:start,before,finish,ready,tickets,diamonds}
        next.set(used,{at:ready,used,changes,jobs:prev.jobs.concat(job)})
      }
      // Every integer quantity that could finish by the deadline matters:
      // even one ticket can move a handover out of the sleep window.
      const min=diamonds?0:Math.max(0,Math.ceil((before-until)/TICKET))
      for(let t=min;t<=n;t++)add(t)
    }
    frontier=[]
    let earliest=Infinity
    for(const path of Array.from(next.values()).sort((a,b)=>a.used-b.used)){
      if(path.at>=earliest)continue
      frontier.push(path);earliest=path.at
    }
    if(!frontier.length)break
    xp+=step.xp
    const best=frontier[0]!
    out.push({xp,tickets:best.used,diamonds:instant,jobs:best.jobs})
  }
  return out
}

function better(a:Choice,b:Choice){
  return b.xp-a.xp||a.diamonds-b.diamonds||a.tickets-b.tickets||b.jobs.length-a.jobs.length
}
export function forecastSteps(state:State,now:number){
  // Avoid running out of future jobs just because only three are shown on Home.
  const profile={...state.profile,queueSteps:30}
  return plan({...state,profile},now).steps
}
export function allocate(state:State,steps:Step[],now:number,until:number,w:Wallet,quotes:Quotes={}){
  const limit=Math.max(0,w.tickets-w.reserve)
  const gems=w.useDiamonds?Math.min(w.diamonds,w.diamondLimit):0
  let combos=[blank()]
  for(const lane of slots(state,steps,now)){
    const head=lane[0]!, price=quotes[head.step.id]??0
    const complete=lane.every(row=>row.step.readyAt<=until)
    const options=laneOptions(lane,state,now,until,complete?0:limit,0)
    if(!complete&&head.step.inProgress&&head.timed&&head.step.finishAt>now&&availableAt(state.profile,now)===now
        &&Number.isSafeInteger(price)&&price>0&&price<=gems)
      options.push(...laneOptions(lane,state,now,until,limit,price).slice(1))
    const joined=new Map<string,Choice>()
    for(const a of combos)for(const b of options){
      const tickets=a.tickets+b.tickets,diamonds=a.diamonds+b.diamonds
      if(tickets>limit||diamonds>gems)continue
      const k=tickets+'/'+diamonds, old=joined.get(k)
      const xp=a.xp+b.xp
      if(!old||old.xp<xp||old.xp===xp&&old.jobs.length<a.jobs.length+b.jobs.length)
        joined.set(k,{xp,tickets,diamonds,jobs:a.jobs.concat(b.jobs)})
    }
    // Pareto prune: a cheaper option with at least the same XP leaves
    // at least as much of BOTH resources for every remaining worker.
    combos=[]
    for(const c of Array.from(joined.values()).sort(better)){
      if(!combos.some(x=>x.diamonds<=c.diamonds&&x.tickets<=c.tickets))combos.push(c)
    }
  }
  for(const c of combos)c.jobs.sort((a,b)=>a.start-b.start||a.ready-b.ready)
  const base=combos.find(x=>!x.diamonds&&!x.tickets)!
  const best=combos[0]!, ticketsOnly=combos.find(x=>!x.diamonds)!
  const levels=combos.filter(x=>!x.diamonds&&x.xp>base.xp).sort((a,b)=>a.tickets-b.tickets)
  const efficient=levels.slice().sort((a,b)=>(b.xp-base.xp)/b.tickets-(a.xp-base.xp)/a.tickets||better(a,b))[0]
  const limited=best.jobs.some(job=>!job.step.inProgress&&
    best.jobs.filter(j=>j.step.kind===job.step.kind&&!j.step.inProgress).length>=30)
  return {base,best,ticketsOnly,efficient,limited,levels}
}
