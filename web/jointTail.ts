import type {Choice} from './boost'
import {credit,plan,type State,type Step} from './engine'
import {availableAt} from './sleep'

const MINUTE=60_000
const byCompletion=(a:Step,b:Step)=>a.readyAt-b.readyAt||a.finishAt-b.finishAt

// Preserve the selected prefix, including same-minute completions. Real timers
// that extend past the horizon still occupy their original worker and item.
export function extendJoint(state:State,now:number,until:number,forecast:Step[],best:Choice):{
  steps:Step[];levelUpAt:number|null
}{
  const active=new Map(forecast.filter(s=>s.inProgress).map(s=>[s.id,s]))
  const steps=best.jobs.map(({step,start,finish,ready}):Step=>{
    const current=step.inProgress?active.get(step.id):undefined
    if(current)active.delete(step.id)
    return {...step,startAt:current?.startAt??(step.inProgress?step.startAt:start),
      finishAt:finish,readyAt:ready,cumXp:0,levelUpHere:false}
  })
  for(const s of active.values())steps.push({...s,cumXp:0,levelUpHere:false})
  steps.sort((a,b)=>a.startAt-b.startAt||Number(b.inProgress)-Number(a.inProgress))

  const {builders,queueSteps}=state.profile
  const remaining={building:queueSteps,research:queueSteps}
  for(const s of steps)if(!s.inProgress)remaining[s.kind]--
  const projected=state.instances.map(i=>({...i,inProgress:false,worker:null,endsAt:null}))
  const items=new Map(projected.map(i=>[i.id,i]))
  const pending=steps.slice().sort(byCompletion)
  let profile=state.profile,time=availableAt(profile,now)

  while(remaining.building>0||remaining.research>0){
    while(pending.length&&pending[0]!.readyAt<=time){
      const done=pending.shift()!
      items.get(done.id)!.level=done.to
      profile=credit(profile,done.key,done.to,done.xp)
    }
    let retry=Infinity
    // A future reservation is just as binding as a currently busy worker.
    const reserved=new Set(pending.map(s=>s.id))
    let candidates:ReturnType<typeof plan>['candidates']|undefined
    for(const kind of ['building','research'] as const){
      if(remaining[kind]<=0)continue
      const limit=kind==='building'?builders:1
      const free=Array.from({length:limit},(_,i)=>i+1)
        .filter(w=>!pending.some(s=>s.kind===kind&&s.worker===w))
      if(!free.length)continue
      // Reuse the live eligibility, level gates and names without recursively
      // planning another queue. Credits from the other track are now visible.
      candidates??=plan({...state,profile:{...profile,queueSteps:0},instances:projected},time).candidates
      const choices=candidates.filter(c=>c.kind===kind&&c.eligible&&!reserved.has(c.id))
        .map(c=>{
          const finish=time+Math.round(c.minutes*MINUTE)
          const ready=availableAt(profile,finish)
          const score=profile.mode==='sleep'?c.xp*60*MINUTE/Math.max(MINUTE,ready-time):c.score
          return {c,finish,ready,score}
        })
        .filter(({ready})=>{
          // Do not add an unbudgeted reward inside the optimized window.
          if(ready>until)return true
          retry=availableAt(profile,(Math.floor(until/MINUTE)+1)*MINUTE)
          return false
        })
        .sort((a,b)=>b.score-a.score||b.c.xph-a.c.xph||a.c.minutes-b.c.minutes)
      for(const worker of free){
        const next=choices.shift()
        if(!next||remaining[kind]<=0)break
        const tail:Step={...next.c,worker,startAt:time,finishAt:next.finish,readyAt:next.ready,
          cumXp:0,levelUpHere:false}
        steps.push(tail)
        pending.push(tail)
        remaining[kind]--
      }
    }
    pending.sort(byCompletion)
    time=Math.min(pending[0]?.readyAt??Infinity,retry)
    if(!Number.isFinite(time))break
  }

  steps.sort((a,b)=>a.startAt-b.startAt)
  let levelUpAt:number|null=null
  const totals={building:0,research:0}
  profile=state.profile
  for(const s of steps.slice().sort(byCompletion)){
    totals[s.kind]+=s.xp
    s.cumXp=totals[s.kind]
    const next=credit(profile,s.key,s.to,s.xp)
    s.levelUpHere=next.playerLevel>profile.playerLevel
    if(s.levelUpHere)levelUpAt=s.readyAt
    profile=next
  }
  return {steps,levelUpAt}
}
