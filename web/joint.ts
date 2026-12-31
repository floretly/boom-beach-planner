import {plan,nextData,type State,type Step} from './engine'
import {availableAt,DEFAULT_SLEEP} from './sleep'
import {allocate,TICKET,HOUR,type Choice,type TimedJob,type Quotes} from './boost'
import type {Wallet} from './boostWallet'
import {zeroBuildings} from './zeroBoost'

const M=60000,DAY=24*HOUR
type Chain={id:number;items:Step[];span:number;locked:number}
type Pack={chains:Chain[];xp:number;span:number;count:number}
type Lane={worker:number;head?:Step;price:number;raw:number;timed:boolean}
type Team={lanes:Lane[];price:number;credit:number}
type Context={state:State;now:number;open:number;end:number;cap:number;research:boolean;checks:number;bound:number}
const span=(s:Step)=>Math.round(s.minutes*M)
const cost=(ms:number)=>Math.max(0,Math.ceil(ms/TICKET))
const xpOrder=(a:Choice,b:Choice)=>b.xp-a.xp||a.diamonds-b.diamonds||a.tickets-b.tickets
const empty=():Choice=>({jobs:[],tickets:0,diamonds:0,xp:0})

// A finish in the last, unplayable night cannot contribute to this deadline.
function lastPlayable(state:State,d:number){
  const p=state.profile
  if(availableAt(p,d)===d)return d
  const bed=(p.sleepTime??DEFAULT_SLEEP)*M
  return d-((d+8*HOUR-bed)%DAY+DAY)%DAY-1
}

// A worker already occupied at the start cannot be reassigned. A slow timer
// that cannot earn anything by the deadline may be left running at no cost.
function teams(c:Context,live:Step[],limit:number,quotes:Quotes){
 const count=c.research?1:c.state.profile.builders
 let list:Team[]=[{lanes:[],price:0,credit:0}]
 for(let worker=1;worker<=count;worker++){
   const head=live.find(s=>s.worker===worker)
   const timed=!!head&&c.state.instances.find(i=>i.id===head.id)?.endsAt!=null
   const raw=Math.max(0,(head?.finishAt??c.open)-c.open)
   const options:(Lane|null)[]=[]
   if(!head||head.finishAt<=c.end||!c.research&&timed&&cost(head.finishAt-c.end)<=c.cap)
     options.push({worker,head,price:0,raw,timed})
   if(head&&head.finishAt>c.end)options.push(null)
   const price=head?quotes[head.id]??0:0
   if(head&&timed&&raw>0&&c.open===c.now&&Number.isSafeInteger(price)&&price>0&&price<=limit)
     options.push({worker,head,price,raw:0,timed})
   list=list.flatMap(t=>options.flatMap(o=>!o?[t]:o.price+t.price>limit?[]:
     [{lanes:t.lanes.concat(o),price:t.price+o.price,credit:t.credit+(head?.xp??0)}]))
 }
 return list
}

// Multiple-choice packing supplies a bound, not a schedule. Each option is
// a whole legal level prefix of ONE instance. Its exact order, workers and
// ticket counts still have to pass the calendar search below.
function packs(c:Context,team:Team,templates:Step[],live:Step[]){
 const {state,open,end,cap,research}=c
 const room=team.lanes.reduce((sum,l)=>sum+end-open-l.raw,0)+cap*TICKET
 const lab=state.instances.find(i=>i.buildingKey==='armory')?.level??0
 const groups:Chain[][]=[]
 let unit=TICKET
 for(const st of templates){
   if(st.from==null||research&&st.from===0)continue
   const active=live.find(s=>s.id===st.id)
   if(active&&!team.lanes.some(l=>l.head?.id===st.id))continue
   const first=active?active.to:st.from
   let ms=0
   const items:Step[]=[],options:Chain[]=[]
   for(let from=first;from<first+30;from++){
     const data=nextData(state,st.key,from+1)
     const capLevel=research?lab:st.key==='headquarters'?state.profile.playerLevel:state.profile.hqLevel
     if(!data||data.req>capLevel)break
     const time=Math.round(data.minutes*M)
     ms+=time
     if(ms>room)break
     if(time%unit)unit=60000
     const xph=data.xp*60/Math.max(1,data.minutes)
     items.push({...st,...data,worker:0,from,to:from+1,inProgress:false,estimated:false,
      eligible:true,reason:'',xph,score:xph,startAt:0,finishAt:0,readyAt:0,cumXp:0,levelUpHere:false})
     const locked=active?.worker??0
     options.push({id:st.id,items:items.slice(),span:ms,locked})
   }
   if(options.length)groups.push(options)
 }
 // Bound memory for very large, manually edited timer values. Calendar
 // validation below always uses exact milliseconds, including partial coupons.
 unit=Math.max(unit,Math.ceil(room/2400))
 const cells=Math.max(0,Math.min(2400,Math.floor(room/unit)))
 const blank:Pack={xp:0,span:0,chains:[],count:0}
 const dp:(Pack|undefined)[]=new Array(cells+1)
 dp[0]=blank
 for(const group of groups){
   const prev=dp.slice()
   for(const g of group){
     const xp=g.items.reduce((a,x)=>a+x.xp,0)
     const units=Math.floor(g.span/unit)
     for(let n=units;n<=cells;n++){
       const old=prev[n-units]
       if(!old||old.count+g.items.length>30||old.span+g.span>room)continue
       const incumbent=dp[n]
       if(incumbent&&incumbent.xp>=old.xp+xp)continue
       dp[n]={xp:old.xp+xp,chains:old.chains.concat(g),span:old.span+g.span,count:old.count+g.items.length}
     }
   }
 }
 let top=-1
 return dp.filter((x):x is Pack=>{if(!x||x.xp<=top)return false;top=x.xp;return true}).reverse()
}

type Link={id:number;donor:number;receiver:number}
type Split={chains:Chain[][];mins:number[];need:number;link?:Link;quality:number}
function splits(team:Team,pack:Pack,c:Context,transfer:boolean,cap:number){
 const lanes=team.lanes, groups=pack.chains
 const layout=lanes.map(()=>[] as Chain[])
 const loads=lanes.map(l=>c.open+l.raw-c.end)
 const out:Split[]=[]
 const target=lanes.length===2?180:72
 let steps=0
 function visit(i:number,link?:Link){
   if(++steps>5000||out.length>=target)return
   const need=loads.reduce((n,v)=>n+cost(v),0)
   if(need>cap)return
   if(i===groups.length){
     if(transfer!==!!link)return
     const nights=Math.max(0,Math.floor((c.end-c.open+5*HOUR)/DAY))
     let penalty=0
     for(const row of layout){
       const spans=row.flatMap(group=>group.items.map(span)).sort((a,b)=>b-a)
       for(let j=0;j<nights;j++)penalty+=Math.max(0,10-(spans[j]??0)/HOUR)
     }
     out.push({chains:layout.map(x=>x.slice()),mins:loads.map(cost),need,link,quality:penalty})
     return
   }
   const g=groups[i]!
   for(let l=0;l<lanes.length;l++){
     if(g.locked&&lanes[l]!.worker!==g.locked)continue
     loads[l]!+=g.span;layout[l]!.push(g)
     visit(i+1,link)
     layout[l]!.pop();loads[l]!-=g.span
     if(transfer&&!link&&lanes.length===2){
       const other=1-l
       // The donor can already be upgrading the shared building. The other
       // builder may take its very next level after that timer is collected.
       for(let k=g.locked?0:1;k<g.items.length;k++){
         const prefix=g.items.slice(0,k),a=prefix.reduce((s,j)=>s+span(j),0),b=g.span-a
         if(k)layout[l]!.push({...g,items:prefix,span:a})
         layout[other]!.push({...g,items:g.items.slice(k),span:b})
         loads[l]!+=a;loads[other]!+=b
         visit(i+1,{id:g.id,donor:l,receiver:other})
         if(k)layout[l]!.pop()
         layout[other]!.pop()
         loads[l]!-=a;loads[other]!-=b
       }
     }
   }
 }
 visit(0)
 return out.sort((a,b)=>a.need-b.need||a.quality-b.quality)
}

// Exact integer ticket transitions within an explored lane. Search all
// currently available upgrades, try to leave long jobs across sleep and
// prune states that cannot finish even with all remaining vouchers.
function arrange(c:Context,lane:Lane,chains:Chain[],budget:number,linkId:number,release:number,allowance:number){
 const p=c.state.profile
 const jobs:TimedJob[]=[]
 const pos=chains.map(()=>0)
 let visits=0
 const memo=new Map<number,number>()
 const radix=chains.map(g=>g.items.length+1)
 let scale=budget+1
 const weights=radix.map(r=>{const n=scale;scale*=r;return n})
 const freeSpan=chains.reduce((t,g)=>t+g.span,0)
 function search(at:number,left:number,ms:number,index:number,startHead:boolean):boolean{
   if(ms===0&&!startHead&&pos.every((v,k)=>v===chains[k]!.items.length))return true
   if(++visits>allowance||++c.checks>c.bound||at+ms>c.end+left*TICKET)return false
   const code=index+left
   if(!startHead){
     if((memo.get(code)??Infinity)<=at)return false
     memo.set(code,at)
   }
   const list:number[]=[]
   if(startHead)list.push(-1)
   else{
     for(let i=0;i<chains.length;i++){
       const g=chains[i]!
       if(pos[i]!>=g.items.length)continue
       if(g.id===linkId&&!release)list.unshift(i)
       else list.push(i)
     }
   }
   for(const i of list){
     const isHead=i===-1,g=chains[i]
     const s=isHead?lane.head!:g!.items[pos[i]!]!
     const start=s.id===linkId&&release?Math.max(at,release):at
     const before=isHead?s.finishAt:start+span(s)
     const raw=isHead?lane.raw:span(s)
     const rest=ms-raw
     const gems=isHead?lane.price:0
     const max=c.research||gems||isHead&&!lane.timed?0:Math.min(left,cost(raw))
     const low=cost(start+raw-c.end)
     // A smaller cap can always be used. Don't force spending the remainder.
     for(let use=low;use<=max;use++){
       if(++c.checks>c.bound||visits>allowance)return false
       const finish=gems?start:use?Math.max(start,before-use*TICKET):before
       const ready=availableAt(p,finish)
       if(ready+rest>c.end+(left-use)*TICKET||ready>c.end)continue
       if(!isHead)pos[i]!++
       jobs.push({step:isHead?s:{...s,worker:lane.worker,startAt:start,finishAt:finish,readyAt:ready},
         start:isHead&&!use&&!gems?s.startAt:start,before,finish,ready,tickets:use,diamonds:gems})
       if(search(ready,left-use,rest,index+(isHead?0:weights[i]!),false))return true
       jobs.pop()
       if(!isHead)pos[i]!--
       if(!rest)break
     }
   }
   return false
 }
 const ok=search(c.open,budget,freeSpan+lane.raw,0,!!lane.head)
 return ok?jobs:null
}

function solvePack(c:Context,team:Team,pack:Pack,cap:number,effort:number){
 let best:Choice|undefined
 const free=team.lanes.reduce((n,l)=>n+c.end-c.open-l.raw,0)
 const floor=cost(pack.span-free)
 const cache=new Map<string,TimedJob[]|null>()
 for(const transfer of [false,true]){
   if(transfer&&(team.lanes.length!==2||!pack.chains.some(g=>g.locked||g.items.length>1)))break
   const partitions=splits(team,pack,c,transfer,Math.min(cap,(best?.tickets??Infinity)-1))
   const min=partitions[0]?.need??Infinity
   for(const part of partitions){
     if(c.checks>=c.bound||part.need>=(best?.tickets??Infinity))break
     let spent=0,need=part.need,release=0,failed=false
     const link=part.link
     const order=link?[link.donor,link.receiver]:team.lanes.map((_,i)=>i)
     const result:TimedJob[]=[]
     for(const i of order){
       const lane=team.lanes[i]!,row=part.chains[i]!
       const lower=part.mins[i]!
       need-=lower
       const upper=Math.min(cap,(best?.tickets??Infinity)-1,min+effort)-spent-need
       let jobs:TimedJob[]|null=null
       const tag=i+':'+row.map(g=>g.id+'-'+g.items[0]!.from+'-'+g.items.length).join('.')+':'+(link?.id??0)+':'+release
       for(let budget=lower;budget<=upper;budget++){
         const key=tag+':'+budget
         jobs=cache.get(key)??null
         if(!cache.has(key)){
           jobs=arrange(c,lane,row,budget,link?.id??0,release,effort>=4?2800:520)
           cache.set(key,jobs)
         }
         if(jobs||c.checks>=c.bound)break
       }
       if(!jobs){failed=true;break}
       for(const j of jobs){
         spent+=j.tickets
         if(link&&link.donor===i&&j.step.id===link.id)release=j.ready
         result.push(j)
       }
     }
     if(failed)continue
     if(!best||spent<best.tickets)best={jobs:result,tickets:spent,diamonds:team.price,xp:pack.xp+team.credit}
     if(spent<=floor)return best
   }
   if(!effort&&best)break
 }
 return best
}

function optimizeTrack(c:Context,forecast:Step[],items:Step[],limit:number,quotes:Quotes){
 const live=forecast.filter(s=>s.inProgress&&(s.kind==='research')===c.research)
 const choices:Choice[]=[empty()]
 if(c.end<c.open)return choices
 for(const team of teams(c,live,limit,quotes)){
   if(!team.lanes.length)continue
   const options=packs(c,team,items,live)
   let costCeiling=c.cap,baseFound=false,won=false
   const maxWork=c.research?60000:team.price?450000:1450000
   c.bound=c.checks+maxWork
   // A no-spend comparison must not lose its search budget to the 100-ticket
   // scenario. Solve the zero-ticket packing separately before this pass.
   for(const option of options){
     if(c.checks>=c.bound||costCeiling<0||baseFound)break
     const bound=c.bound
     const effort=won?1:6
     c.bound=Math.min(bound,c.checks+(won?35000:380000))
     const x=solvePack(c,team,option,costCeiling,effort)
     c.bound=bound
     if(!x)continue
     choices.push(x)
     costCeiling=x.tickets-1
     baseFound=!x.tickets
     won=true
   }
 }
 return choices
}

export function optimize(state:State,forecast:Step[],now:number,until:number,w:Wallet,quotes:Quotes={}){
 const previous=allocate(state,forecast,now,until,w,quotes)
 const old=previous.best
 if(state.profile.mode!=='sleep')return {...previous,old,joint:false}
 const money=w.useDiamonds?Math.min(w.diamonds,w.diamondLimit):0
 const cap=Math.max(0,w.tickets-w.reserve)
 const {candidates}=plan({...state,profile:{...state.profile,queueSteps:0}},now)
 const templates=candidates.map(t=>({...t,worker:0,startAt:now,finishAt:now,readyAt:now,cumXp:0,levelUpHere:false}))
 const context:Context={state,now,open:availableAt(state.profile,now),end:lastPlayable(state,until),cap:0,research:false,checks:0,bound:0}
 const lab=optimizeTrack({...context,research:true},forecast,templates.filter(t=>t.kind==='research'),money,quotes)
 const buildings=templates.filter(t=>t.kind==='building')
 const works=optimizeTrack({...context},forecast,buildings,money,quotes)
 works.push(zeroBuildings(state,forecast,now,until))
 if(cap)works.push(...optimizeTrack({...context,cap},forecast,buildings,money,quotes))
 const choices:Choice[]=[old,previous.base,...previous.levels]
 function combine(tracks:Choice[]){
   for(const a of tracks)for(const b of lab){
     if(a.diamonds+b.diamonds>money)continue
     choices.push({xp:a.xp+b.xp,tickets:a.tickets,diamonds:a.diamonds+b.diamonds,
       jobs:a.jobs.concat(b.jobs).sort((x,y)=>x.start-y.start)})
   }
 }
 combine(works)
 // A search focused on the highest XP can exhaust its time allowance before
 // it reaches the low-cost end. Recheck the cheapest useful budget on its own.
 const baseline=choices.reduce((n,x)=>x.diamonds||x.tickets?n:Math.max(n,x.xp),0)
 const low=choices.reduce((n,x)=>x.diamonds||x.xp<=baseline?n:Math.min(n,x.tickets),cap)
 if(low>0&&low*2<=cap)combine(optimizeTrack({...context,cap:low},forecast,buildings,0,{}))
 choices.sort(xpOrder)
 const best=choices[0]!,ticketsOnly=choices.find(x=>!x.diamonds)!
 const base=choices.find(x=>!x.diamonds&&!x.tickets)!
 const levels:Choice[]=[]
 for(const x of choices){
   if(x.diamonds||x.xp<=base.xp||levels.some(c=>c.tickets<=x.tickets))continue
   levels.unshift(x)
 }
 const efficient=levels.slice().sort((a,b)=>(b.xp-base.xp)/b.tickets-(a.xp-base.xp)/a.tickets||xpOrder(a,b))[0]
 const limited=(['building','research'] as const).some(k=>best.jobs.filter(j=>j.step.kind===k&&!j.step.inProgress).length>=30)
 return {best,old,base,levels,efficient,ticketsOnly,joint:true,limited}
}
