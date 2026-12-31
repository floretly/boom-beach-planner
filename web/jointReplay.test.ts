import {expect,test} from 'bun:test'
import {HOUR,TICKET} from './boost'
import {emptyWallet,spend} from './boostWallet'
import {assignWorkers,finish,isDue,plan,type State} from './engine'
import {RESEARCH_MAP} from './catalog'
import {projectQueue,queueKey} from './queuePlan'
import {availableAt} from './sleep'
import {initial} from './storage'

// Replan after each individual action. No future timer, award, or ticket debit
// is copied from the preview. The actual timer must be started at full length.
for(const [hour,goal] of [['10:36',761],['11:00',764]] as const){
  test('48 小时实操回放 '+hour+'，逐项确认和重排后仍获得 '+goal+' 经验并留一张券',()=>{
    const start=Date.parse('2026-12-31T'+hour+':00+08:00')
    const until=start+48*HOUR
    let state:State=initial()
    state.wallet={...emptyWallet(),until,tickets:100}
    const completed=new Set<string>()
    let now=start, earned=0, used=0, finished=false
    for(let n=0;n<100;n++){
      const w=state.wallet!
      const label=hour+' #'+n+' 北京时间 '+new Date(now+8*HOUR).toISOString().slice(5,16)
      expect(now,label).toBeLessThanOrEqual(until)
      expect(availableAt(state.profile,now),label).toBe(now)
      expect(w.tickets,label).toBe(100-used)
      expect(w.until,label).toBe(until)
      const active=state.instances.filter(i=>i.inProgress)
      const workers=assignWorkers(state)
      const occupied=new Set<string>()
      for(const a of active){
        const kind=RESEARCH_MAP.has(a.buildingKey)?'research':'building'
        const slot=kind+'-'+a.worker
        expect(occupied.has(slot),label).toBeFalse()
        expect(workers.get(a.id),label).toBe(a.worker!)
        expect(completed.has(a.id+'-'+(a.level!+1)),label).toBeFalse()
        occupied.add(slot)
      }
      const q=projectQueue(state,now,w,until)
      expect(earned+q.best.xp,label).toBe(goal)
      expect(q.best.tickets,label).toBeLessThanOrEqual(w.tickets)
      expect(q.best.diamonds,label).toBe(0)
      expect(q.best.jobs.reduce((sum,j)=>sum+j.tickets,0),label).toBe(q.best.tickets)
      for(const j of q.best.jobs){
        expect(j.ready,label).toBeLessThanOrEqual(until)
        expect(availableAt(state.profile,j.finish),label).toBe(j.ready)
        expect(completed.has(queueKey(j.step)),label).toBeFalse()
        if(!j.step.inProgress||j.tickets)expect(availableAt(state.profile,j.start),label).toBe(j.start)
      }

      const use=q.best.jobs.find(j=>j.step.inProgress&&j.tickets&&j.start<=now)
      if(use){
        const current=active.find(a=>a.id===use.step.id)!
        expect(use.step.kind,label).toBe('building')
        expect(current.level,label).toBe(use.step.from)
        expect(current.endsAt,label).toBe(use.before)
        expect(use.start,label).toBe(now)
        const next=spend(state,current.id,use.tickets,0,now)
        const timer=next.instances.find(i=>i.id===current.id)!
        expect(timer.inProgress,label).toBeTrue()
        expect(timer.endsAt,label).toBe(Math.max(now,current.endsAt!-use.tickets*TICKET))
        expect(timer.endsAt,label).toBe(use.finish)
        expect(timer.level,label).toBe(current.level)
        expect(next.history,label).toEqual(state.history)
        used+=use.tickets
        state=next
        continue
      }

      const done=q.steps.find(s=>s.inProgress&&s.readyAt<=now)
      if(done){
        const current=active.find(i=>i.id===done.id)!
        expect(isDue(current,now),label).toBeTrue()
        expect(availableAt(state.profile,current.endsAt!),label).toBe(now)
        expect(current.level,label).toBe(done.from)
        const next=finish(state,done.id,now)
        const receipt=next.history![0]!
        expect(receipt,label).toMatchObject({at:now,id:done.id,xp:done.xp,level:done.to})
        expect(next.wallet,label).toEqual(w)
        completed.add(queueKey(done))
        earned+=receipt.xp
        state=next
        continue
      }

      const begin=q.best.jobs.find(j=>!j.step.inProgress&&j.start<=now)
      if(begin){
        const x=begin.step
        expect(begin.start,label).toBe(now)
        expect(occupied.has(x.kind+'-'+x.worker),label).toBeFalse()
        expect(active.some(a=>a.id===x.id),label).toBeFalse()
        const c=plan({...state,profile:{...state.profile,queueSteps:0}},now)
          .candidates.find(c=>c.id===x.id)!
        expect(c,label).toMatchObject({eligible:true,from:x.from,to:x.to,xp:x.xp,minutes:x.minutes})
        const endsAt=now+Math.round(c.minutes*60000)
        expect(begin.before,label).toBe(endsAt)
        state={...state,instances:state.instances.map(i=>i.id===x.id
          ?{...i,startedAt:now,endsAt,inProgress:true,worker:x.worker,estimated:true}:i)}
        continue
      }
      const later=Math.min(...q.best.jobs.map(j=>j.step.inProgress?j.ready:j.start).filter(t=>t>now))
      if(!Number.isFinite(later)||later>until){finished=true;break}
      now=later
    }
    expect(finished).toBeTrue()
    expect(earned).toBe(goal)
    expect(used).toBe(99)
    expect(state.wallet?.tickets).toBe(1)
  },30000)
}
