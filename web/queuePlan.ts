import {forecastSteps,slots,type Choice,type Quotes,type TimedJob} from './boost'
import {optimize} from './joint'
import {extendJoint} from './jointTail'
import type {Wallet} from './boostWallet'
import {credit,plan,type State,type Step} from './engine'
import {availableAt} from './sleep'

export type QueuePlan={
  steps:Step[]
  levelUpAt:number|null
  jobs:Map<string,TimedJob>
  best:Choice
  base:Choice
  until:number
  joint?:boolean
  old?:Choice
}

export function queueKey(s:Step):string {
  return s.id+'-'+s.to
}

// Keep a prefix of each track. A late recommended upgrade may depend on
// intermediate levels and unlocks outside the user's usual preview length.
function visibleSteps(state:State,ordered:Step[],selected:Map<string,TimedJob>){
  const cutoff={building:-1,research:-1}
  const count={building:0,research:0}
  ordered.forEach((s,i)=>{
    if(s.inProgress||++count[s.kind]<=state.profile.queueSteps||selected.has(queueKey(s)))
      cutoff[s.kind]=i
  })
  // Walk backwards to include cross-track prerequisites of newly included
  // rows as well. Same-worker and same-building dependencies are prefixes.
  for(let i=ordered.length-1;i>=0;i--){
    const s=ordered[i]!
    if(i>cutoff[s.kind]||s.inProgress)continue
    if(s.kind==='research'){
      const gate=ordered.findIndex(g=>g.key==='armory'&&g.to===s.req)
      if(gate<i)cutoff.building=Math.max(cutoff.building,gate)
    }else if(s.key==='headquarters'&&s.req>state.profile.playerLevel){
      for(let j=cutoff.research+1;j<i;j++){
        const earned=ordered[j]!
        if(earned.kind==='research'&&earned.readyAt<=s.startAt)cutoff.research=j
      }
    }
  }
  return ordered.filter((s,i)=>i<=cutoff[s.kind])
}

export function projectQueue(state:State,now:number,w:Wallet,until:number,quotes:Quotes={}):QueuePlan {
  const forecast=forecastSteps(state,now)
  const {base,best,old,joint}=optimize(state,forecast,now,until,w,quotes)
  const selected=new Map(best.jobs.map(j=>[queueKey(j.step),j]))
  const jobs=new Map([...selected].filter(([,j])=>j.tickets>0||j.diamonds>0))
  if(joint){
    const {steps,levelUpAt}=extendJoint(state,now,until,forecast,best)
    return {steps,levelUpAt,jobs,best,base,old,joint,until}
  }
  if(!jobs.size){
    const {steps,levelUpAt}=plan(state,now)
    return {steps,levelUpAt,jobs,best,base,until}
  }
  const rows=new Map<Step,Step>()
  for(const lane of slots(state,forecast,now)){
    let free=now
    for(const {step,release} of lane){
      const job=selected.get(queueKey(step))
      // For an active timer, job.start is the suggested time to spend. Its
      // real start stays intact. Only the queue projects an earlier finish.
      const startAt=step.inProgress?step.startAt:job?.start??availableAt(state.profile,Math.max(release,free))
      const finishAt=job?.finish??(step.inProgress?step.finishAt:startAt+Math.round(step.minutes*60000))
      const readyAt=job?.ready??availableAt(state.profile,finishAt)
      rows.set(step,{...step,startAt,finishAt,readyAt,cumXp:0,levelUpHere:false})
      free=readyAt
    }
  }
  // Stable ties preserve the order of instant finishes on the same worker.
  const ordered=forecast.map(s=>rows.get(s)!).sort((a,b)=>a.startAt-b.startAt)
  const steps=visibleSteps(state,ordered,selected)
  const cumulative={building:0,research:0}
  let profile=state.profile,levelUpAt:number|null=null
  for(const s of steps.slice().sort((a,b)=>a.readyAt-b.readyAt||a.finishAt-b.finishAt)){
    cumulative[s.kind]+=s.xp
    s.cumXp=cumulative[s.kind]
    const next=credit(profile,s.key,s.to,s.xp)
    if(next.playerLevel>profile.playerLevel){
      s.levelUpHere=true
      levelUpAt=s.readyAt
    }
    profile=next
  }
  return {steps,levelUpAt,jobs,best,base,until}
}
