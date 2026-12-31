import {nextData,plan,type State,type Step} from './engine'
import type {Choice,TimedJob} from './boost'
import {availableAt} from './sleep'

type Group={span:number;top:number;count:number;other:number;stride:number}
type Upgrade={step:Step;group:Group;equiv:string}
type Clock={at:number;index:number;edges?:{to:Clock;group:Group}[]}
type Move={upgrade:Upgrade;chain:number;to:Clock;left:number;upper:number;rate:number}
const MAX_CLOCKS=1024,MAX_STATES=36000,MAX_NODES=2400
const stop=Symbol('search budget')
function job(step:Step):TimedJob{
  return {step,start:step.startAt,before:step.finishAt,finish:step.finishAt,ready:step.readyAt,tickets:0,diamonds:0}
}

// Additional no-spend candidate for two builders. Keep current eligibility
// gates fixed: the general planner can also explore newly unlocked upgrades.
export function zeroBuildings(state:State,forecast:Step[],now:number,until:number):Choice{
  const p=state.profile
  const best:Choice={xp:0,jobs:[],tickets:0,diamonds:0}
  if(p.builders!==2||!(until>now)||until-now>96*3600000||
    state.instances.length>500||state.overrides.length>500)return best
  const active=forecast.filter(s=>s.inProgress&&s.kind==='building')
  const open=availableAt(p,now)
  const heads=[1,2].map(worker=>active.find(s=>s.worker===worker))
  if(active.length!==heads.filter(Boolean).length)return best
  for(const s of active)if(s.readyAt<=until){
    best.jobs.push(job({...s}))
    best.xp+=s.xp
  }
  const current=best.jobs.slice()
  const pendingCount=current.length
  const {candidates}=plan({...state,profile:{...p,queueSteps:0}},now)
  const durations=new Map<number,Group>()
  const chains:Upgrade[][]=[]
  for(const c of candidates){
    if(c.kind!=='building'||c.from==null)continue
    const head=active.find(s=>s.id===c.id)
    if(c.inProgress&&!head)return {xp:0,jobs:[],tickets:0,diamonds:0}
    const levels:Upgrade[]=[]
    let earliest=head?.readyAt??open
    for(let from=head?.to??c.from;levels.length<30;from++){
      const data=nextData(state,c.key,from+1)
      if(!data||data.req>(c.key==='headquarters'?p.playerLevel:p.hqLevel))break
      const span=Math.round(data.minutes*60000),xp=data.xp
      if(!(span>0&&xp>=0))break
      earliest=availableAt(p,earliest+span)
      if(earliest>until)break
      let group=durations.get(span)
      if(!group){
        group={span,top:xp,count:0,other:-1,stride:0}
        durations.set(span,group)
      }
      if(xp>group.top){group.other=group.top;group.top=xp;group.count=0}
      if(xp===group.top)group.count++
      else group.other=Math.max(group.other,xp)
      const xph=xp*3600000/span
      const step:Step={...c,...data,from,to:from+1,inProgress:false,estimated:false,
        eligible:true,reason:'',xph,score:xph,worker:0,startAt:0,finishAt:0,readyAt:0,cumXp:0,levelUpHere:false}
      levels.push({step,group,equiv:c.key+'/'+from})
    }
    if(levels.length)chains.push(levels)
  }
  if(!chains.length||durations.size>40)return best
  const groups=[...durations.values()].sort((a,b)=>a.span-b.span)
  if(groups[0]!.span*40<until-now)return best // avoid deep recursion on short or custom timers

  // For a bound, ignore level order and allow unlimited copies of the best XP
  // per duration. Count the scarce highest-yield exceptions in a mixed radix
  // index. When exhausted, the next-best XP remains available indefinitely.
  let radix=1
  const rare=groups.filter(g=>g.count<=2).sort((a,b)=>b.top/b.span-a.top/a.span)
  for(const g of rare.slice(0,5)){
    g.stride=radix
    radix*=g.count+1
  }
  const times=new Map<number,Clock>()
  function clock(at:number):Clock{
    const found=times.get(at)
    if(found)return found
    if(times.size>=MAX_CLOCKS)throw stop
    const item={at,index:times.size}
    times.set(at,item)
    return item
  }
  const memo=new Map<number,number>()
  function upper(a:Clock,b:Clock,left:number):number{
    if(a.at>b.at)return upper(b,a,left)
    if(a.at>=until)return 0
    const key=(a.index*MAX_CLOCKS+b.index)*radix+left
    const old=memo.get(key)
    if(old!==undefined)return old
    if(memo.size>=MAX_STATES)throw stop
    if(!a.edges){
      a.edges=[]
      for(const group of groups){
        const t=availableAt(p,a.at+group.span)
        if(t>until)break
        a.edges.push({group,to:clock(t)})
      }
    }
    let value=0
    for(const {group:g,to} of a.edges){
      const spent=g.stride&&Math.floor(left/g.stride)%(g.count+1)===0
      const gain=spent?g.other:g.top
      if(gain<0)continue
      const total=gain+upper(to,b,spent?left:left-g.stride)
      if(total>value)value=total
    }
    memo.set(key,value)
    return value
  }

  // Start a real upgrade on the first free worker. Only the other worker
  // can still have an item reserved. A handoff is legal at its ready time.
  const position=chains.map(()=>0)
  let nodes=0
  function search(a:Clock,b:Clock,worker:number,blocked:number|undefined,xp:number,left:number){
    if(++nodes>MAX_NODES)throw stop
    if(xp>best.xp){best.xp=xp;best.jobs=current.slice()}
    if(current.length-pendingCount>=30||xp+upper(a,b,left)<=best.xp)return
    const moves:Move[]=[],seen=new Set<string>()
    for(let i=0;i<chains.length;i++){
      const upgrade=chains[i]![position[i]!]
      if(!upgrade||upgrade.step.id===blocked||seen.has(upgrade.equiv))continue
      seen.add(upgrade.equiv)
      const {step,group}=upgrade
      const ready=availableAt(p,a.at+group.span)
      if(ready>until)continue
      const to=clock(ready),remaining=left-(step.xp===group.top?group.stride:0)
      const limit=xp+step.xp+upper(to,b,remaining)
      if(limit>best.xp)moves.push({upgrade,chain:i,to,left:remaining,upper:limit,rate:step.xp/(ready-a.at)})
    }
    moves.sort((x,y)=>y.upper-x.upper||y.rate-x.rate||y.chain-x.chain)
    for(const m of moves){
      if(m.upper<=best.xp)break
      const {step,group}=m.upgrade
      position[m.chain]!++
      current.push(job({...step,worker,startAt:a.at,finishAt:a.at+group.span,readyAt:m.to.at}))
      if(m.to.at<b.at)search(m.to,b,worker,blocked,xp+step.xp,m.left)
      else search(b,m.to,3-worker,m.to.at>b.at?step.id:undefined,xp+step.xp,m.left)
      current.pop()
      position[m.chain]!--
    }
    if(a.at<b.at&&b.at<until)search(b,b,worker,undefined,xp,left)
  }
  try{
    const a=clock(heads[0]?.readyAt??open),b=clock(heads[1]?.readyAt??open)
    if(a.at>b.at)search(b,a,2,heads[0]?.id,best.xp,radix-1)
    else search(a,b,1,a.at<b.at?heads[1]?.id:undefined,best.xp,radix-1)
  }catch(error){
    if(error!==stop)throw error
  }
  let cumulative=0
  for(const j of best.jobs.slice().sort((a,b)=>a.ready-b.ready||a.finish-b.finish)){
    cumulative+=j.step.xp
    j.step.cumXp=cumulative
  }
  return best
}
