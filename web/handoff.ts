import {finish,plan,type State,type Step,type Candidate} from './engine'
import {projectQueue} from './queuePlan'
import {HOUR} from './boost'

// A projected change never touches the stored state. The UI commits only the
// action the player explicitly confirms, as one reversible update.
export function propose(state:State,id:number,now:number,steps:Step[]){
 const current=steps.find(s=>s.id===id&&s.inProgress)
 const done=finish(state,id,now)
 if(!current||done===state)return null
 const predicted=steps.find(s=>!s.inProgress&&s.kind===current.kind&&s.worker===current.worker)
 const after=plan(done,now)
 const w=done.wallet
 const early=state.profile.mode==='sleep'&&current.finishAt>now
 const projected=early&&w?projectQueue(done,now,w,w.until&&w.until>now?w.until:Math.floor(now/60000)*60000+48*HOUR).steps:after.steps
 const revised=projected.find(s=>!s.inProgress&&s.kind===current.kind&&s.worker===current.worker)
 const options=after.candidates.filter(c=>c.kind===current.kind&&c.eligible&&c.minutes>0)
  .sort((a,b)=>b.score-a.score||b.xph-a.xph||a.minutes-b.minutes)
 const lookup=(s?:Step)=>options.find(c=>c.id===s?.id&&c.from===s.from)
 // Finishing early changes which job will fit before bedtime. Use the same
 // recommendation as confirming first and then tapping the freed position.
 const next=(early?lookup(revised)??lookup(predicted):lookup(predicted)??lookup(revised))??options[0]
 return {current,done,next,options}
}
export function continueTask(state:State,id:number,expected:Candidate,now:number):State|null {
 const handoff=propose(state,id,now,plan(state,now).steps)
 if(!handoff||!handoff.next)return null
 const {options,done,current}=handoff
 const next=options.find(c=>c.id===expected.id&&c.key===expected.key)
 if(!next||next.from!==expected.from||next.minutes!==expected.minutes)return null
 const endsAt=now+Math.round(60000*next.minutes)
 const beforeNext=done.instances.find(i=>i.id===next.id)!
 const history=done.history!.map((h,index)=>index===0?{...h,undo:{...h.undo!,next:{...beforeNext}}}:h)
 return {...done,history,instances:done.instances.map(i=>i.id===next.id?{...i,inProgress:true,worker:current.worker,
      startedAt:now,endsAt,remainingMinutes:null,estimated:true}:i)}
}
