import {useRef,useState,useEffect} from 'react'
import {Ticket,Diamond,ClockCounterClockwise,ArrowRight,CaretRight,CheckCircle} from '@phosphor-icons/react'
import {when,hm,duration,canStartStep,getNext,type UI} from './shared'
import {type Step} from './engine'
import {spend} from './boostWallet'
import {queueKey} from './queuePlan'
import {availableAt} from './sleep'

export function QueueBudget({ui,trial,onPreview}:{ui:UI;trial:boolean;onPreview:()=>void}){
 const {state,open,queue:q,now}=ui
 const w=state.wallet
 const best=q?.best
 const tickets=w?.tickets??100
 const counts=best&&q?.jobs.size
 const projected=!!counts&&!!best
 const first=q?.steps.map(s=>q.jobs.get(queueKey(s))).filter(j=>!!j).sort((a,b)=>a.start-b.start)[0]
 const noTickets=w&&w.tickets===w.reserve
 const wantsQuote=!!w?.useDiamonds&&w.diamondLimit>0&&!Object.values(ui.quotes).some(Boolean)
 return <section className="queueBudget panel" aria-label="队列加速规划">
  <div className="budgetHead">
   <span className="boostIcon"><Ticket weight="duotone"/></span>
   <div className="budgetMain">
    <div className="budgetTitle"><strong>加速规划</strong>
     {trial?<span className="trialTag">100 张试算 · 未入账</span>:w?<span>库存 <b>{tickets}</b> 张{w.reserve?' · 保留 '+w.reserve+' 张':''}</span>:<span>待填写库存</span>}
    </div>
    <small>{!w&&!trial?state.profile.mode==='sleep'?'按作息一起排建筑、工位和用券时间，比较未来 48 小时能拿的经验。':'填入省时券数量，队列会标出用券的建筑、时间和张数。':projected?
      '建议用 '+best.tickets+' 张'+(best.diamonds?'、'+best.diamonds+' 钻':'')+'，余 '+(tickets-best.tickets)+' 张 · 预计多拿 '+(best.xp-q!.base.xp)+' 经验':
      noTickets?'暂无可分配的省时券，可调整库存和保留数量。':'按当前截止时间，加速不能多拿经验，建议留券。'}</small>
   </div>
   <div className="budgetActions">
    {!w&&<button className="link trialSwitch" onClick={onPreview}>{trial?'退出试算':'预览 100 张'}</button>}
    {w&&<button className="link boostHistory" aria-label="加速记录" onClick={()=>open({type:'boostLog'})}><ClockCounterClockwise weight="bold"/>加速记录</button>}
    <button className="secondary queueBoostSetup" onClick={()=>open({type:'boost'})}>{w?'调整库存与目标':'填写库存'}<CaretRight weight="bold"/></button>
   </div>
  </div>
  {q?.joint&&q.old&&q.best.xp>q.old.xp&&<p className="queueDelta">同样预算 · 原顺序 {q.old.xp} 经验 → 换序后 {q.best.xp} 经验 <strong>+{q.best.xp-q.old.xp}</strong></p>}
  {first&&<div className="budgetNext">
   <span>{first.start<=now&&first.step.inProgress?'现在可用':'下次加速'}</span>
   <b>{first.start<=now&&first.step.inProgress?'':when(first.start,now)+' · '}{first.step.label} · {first.tickets?first.tickets+' 张':first.diamonds+' 钻'}</b>
   <small>{trial?'仅预览，尚未保存库存':'时间已含加速，游戏内用过再确认'}</small>
  </div>}
  {wantsQuote&&<button type="button" className="link refreshQuote" onClick={()=>open({type:'boost'})}>填写游戏即时报价后，钻石才会参与规划 <ArrowRight/></button>}
 </section>
}

// Keep the real timer separate from its projection. A row always refers to a
// particular building ID and level, even when several upgrades share a name.
export function TicketAdvice({ui,s,trial=false,card=false}:{ui:UI;s:Step;trial?:boolean;card?:boolean}){
 const {now,state,queue:q,open}=ui
 const [error,show]=useState('')
 const guard=useRef(false)
 useEffect(()=>{guard.current=false;show('')},[state])
 const j=q?.jobs.get(queueKey(s))
 const inst=state.instances.find(i=>i.id===s.id)
 const w=state.wallet
 const current=s.inProgress&&inst?.inProgress&&inst.level===s.from
 const last=current&&w?.history.find(h=>h.id===s.id&&h.level===s.from&&h.startedAt===(inst.startedAt??null))
 const running=current&&inst?.endsAt!=null&&inst.endsAt>now
 const manual=running&&w&&(s.kind==='building'&&w.tickets>w.reserve||w.useDiamonds&&w.diamondLimit>0)
 const edit=()=>open({type:'recordBoost',id:s.id,tickets:j?.tickets,diamonds:j?.diamonds})
 const setup=()=>open({type:'boost'})
 if(card&&current&&inst.endsAt==null)return <div className="cardTicket">
   <Ticket weight="duotone"/><b>校准时间后计算用券</b>
   <button onClick={()=>open({type:'timer',id:s.id})}>校准时间</button>
 </div>
 if(card&&!j){
   if(!running)return null
   const balance=!w?'100 张试算':!w.tickets?'库存 0 张':w.tickets===w.reserve?'全部保留':'可用 '+(w.tickets-w.reserve)+' 张'
   return <div className="cardTicket" data-id={s.id} data-to={s.to} data-tickets={0}>
    <Ticket weight="duotone"/><b>暂不用券</b>
    {last?<button className="cardReceipt" onClick={()=>open({type:'boostLog'})}>已记录 {last.tickets?last.tickets+' 张':last.diamonds+' 钻'} <CaretRight/></button>:<>
      <span>{balance}</span>
      <button onClick={w&&w.tickets>w.reserve?edit:setup}>{!w?'填库存':w.tickets===w.reserve?'调整库存':'手动记录'}</button>
    </>}
   </div>
 }
 if(!j){
   if(!current||!w||!last&&!manual)return null
   return <div className="queueUsed">
    {last?<button className="appliedBoost" onClick={()=>open({type:'boostLog'})}><CheckCircle weight="fill"/>已记录 {last.tickets?last.tickets+' 张':last.diamonds+' 钻'} · {hm(last.at)}</button>:<span>{s.kind==='building'?'当前不用券':'未安排加速'}</span>}
    {manual&&<button className="link" onClick={edit}>{s.kind==='building'?'手动记录加速':'记录钻石'}</button>}
    {!running&&last&&<button className="link" onClick={()=>open({type:'finish',id:s.id})}>核对完工</button>}
   </div>
 }
 const gems=j.diamonds>0
 const amount=gems?j.diamonds+' 钻':j.tickets+' 张'
 const runnable=!trial&&!!w&&running&&j.start<=now&&availableAt(state.profile,now)===now
 const immediate=j.start===j.finish
 const starting=!s.inProgress&&s.startAt<=now&&canStartStep(ui,s)&&getNext(ui.sim.steps).includes(s)
 const useWhen=runnable?'现在':when(j.start,now)
 const label=useWhen+(s.inProgress?' 用 ':' 开工后用 ')+amount
 function confirm(){
   if(guard.current||!runnable||!j||!w||!q||gems)return
   const at=Date.now()
   if(at>=q.until||at<j.start||availableAt(state.profile,at)!==at||inst?.endsAt!==j.before||
     !inst.inProgress||inst.level!==s.from||inst.endsAt<=at){
     show('计时或计划已变化，请核对后再记录。');return
   }
   try{
     guard.current=true
     const next=spend(state,s.id,j.tickets,0,at)
     const done=next.wallet!.history[0]!.after<=at
    ui.change(next,s.label+' 已用 '+amount+'，'+(done?'完工待确认':'队列已更新'))
   }catch(e){guard.current=false;show(e instanceof Error?e.message:'请核对库存和剩余时间。')}
 }
 const day=(t:number)=>Math.floor((t+28800000)/86400000)
 if(card){
   if(!running)return null
   const later=j.start>now
   const eta=immediate?'立即完工':(day(j.finish)===day(now)?hm(j.finish):when(j.finish,now))+' 完工'
   return <div className="cardTicket cardSpend" data-id={s.id} data-to={s.to} data-tickets={j.tickets}>
    <div className="cardSuggestion">
      {gems?<Diamond weight="fill"/>:<Ticket weight="fill"/>}
      <div><b>{gems?'暂不用券 · ':''}{later?when(j.start,now)+' 再用':'现在用'} {amount}</b>
        <small>{trial?'100 张试算 · ':'用后 '}{eta}</small></div>
    </div>
    {trial?<button onClick={setup}>填库存</button>:runnable?gems?
      <button onClick={edit}>核价并记录</button>:<div className="cardConfirm">
        <button className="useTickets" aria-label={'确认使用 '+amount+' · '+s.label} onClick={e=>{if(e.detail<2)confirm()}}>确认使用 {amount}</button>
      </div>:<span>到时再确认</span>}
    {runnable&&!gems&&<div className="cardEdit"><span>在游戏里用过后再确认</span><button onClick={edit}>改张数</button></div>}
    {error&&<small className="error" role="alert">{error}</small>}
   </div>
 }
 return <div className={'ticketAdvice'+(runnable?' canSpend':'')+(gems?' gemAdvice':'')} data-id={s.id} data-to={s.to} data-tickets={j.tickets} data-diamonds={j.diamonds}>
   <div className="adviceBody">
    {gems?<Diamond weight="fill"/>:<Ticket weight="fill"/>}
    <div className="adviceInfo">
     <b>{label}</b>
     <span>完工 {day(j.before)===day(j.finish)?hm(j.before):when(j.before,now)} → {immediate?'立即完成':day(j.before)===day(j.finish)?hm(j.finish):when(j.finish,now)}
      {!immediate&&' · 省 '+duration(Math.round((j.before-j.finish)/60000))}</span>
     {error&&<small className="error" role="alert">{error}</small>}
    </div>
   </div>
   {runnable?<div className="useActions">{gems?<button className="secondary" onClick={edit}>核价并记录</button>:<>
     <button className="link editTickets" onClick={edit}>改张数</button>
     <button className="useTickets" aria-label={'确认使用 '+amount+' · '+s.label} onClick={e=>{if(e.detail<2)confirm()}}>确认使用 {amount}</button>
    </>}</div>:trial?<span className="adviceState">试算</span>:starting?
    <button className="link" onClick={()=>open({type:'start',id:s.id})}>记录开工 <ArrowRight/></button>:
    <span className="adviceState">{s.inProgress?'起床后确认':'待开工'}</span>}
 </div>
}
