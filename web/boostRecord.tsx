import {useState} from 'react'
import {ArrowCounterClockwise,Diamond,Ticket} from '@phosphor-icons/react'
import {Art,Empty,Levels,Modal,clock,duration,when,type UI} from './shared'
import {emptyWallet,spend,undoSpend,type Spend} from './boostWallet'
import {availableAt} from './sleep'

const errorText=(e:unknown)=>e instanceof Error?e.message:'请核对库存和当前计时。'
const cost=(s:Spend)=>s.tickets?s.tickets+' 张省时券':s.diamonds+' 颗钻石'
function span(ms:number){
 const sec=Math.max(1,Math.ceil(ms/1000)),mins=Math.floor(sec/60)
 return (mins?duration(mins):'')+(sec%60?sec%60+'秒':'')
}

type RecordProps={ui:UI;id:number;tickets?:number;diamonds?:number}
export function BoostRecord({ui,id,tickets,diamonds}:RecordProps){
 const {now,state,sim,open,change}=ui
 const w=state.wallet??emptyWallet()
 const inst=state.instances.find(i=>i.id===id)
 const c=sim.candidates.find(i=>i.id===id)
 const lab=c?.kind==='research'
 const [gems,setGems]=useState(lab||!!diamonds)
 const [coupon,setCoupon]=useState(String(tickets||(w.tickets>w.reserve?1:'')))
 const [quote,setQuote]=useState(diamonds?String(diamonds):'')
 const [error,warn]=useState('')
 const close=()=>open(null)
 if(!c||!inst?.inProgress||inst.endsAt==null||inst.endsAt<=now){
  return <Modal title="请核对计时" onClose={close}><div className="form">
   <p className="plainText">{inst?.inProgress&&inst.endsAt==null?'请先填写游戏内剩余时间。':'当前没有可加速的计时。请核对游戏进度，已用资源保持不变。'}</p>
   {inst?.inProgress?<button className="primary" onClick={()=>open({type:'timer',id})}>管理进度</button>:<button className="primary" onClick={close}>关闭</button>}
  </div></Modal>
 }
 const before=inst.endsAt
 const remaining=before-now
 const available=gems?w.diamondLimit:w.tickets-w.reserve
 const max=gems?available:Math.min(available,Math.ceil(remaining/900000))
 const amount=Number(gems?quote:coupon)
 const valid=Number.isInteger(amount)&&amount>=1&&amount<=max&&(!gems||w.useDiamonds)
 const after=!valid?before:gems?now:Math.max(now,before-900000*amount)
 const next=availableAt(state.profile,after)
 const benefit=availableAt(state.profile,before)-next
 const problem=gems&&!w.useDiamonds?'请先在加速规划中开启钻石计算。':
  !available?(gems?'当前可用钻石预算为 0。':'没有可用的省时券，请核对库存和保留数量。'):
  amount>max?(gems?'报价超出本轮预算。':'本次最多可用 '+max+' 张。'):
  (gems?quote:coupon)&&!valid?'请填写正整数。':''
 return <Modal title="记录加速" onClose={close}>
  <form className="form boostRecord" onSubmit={e=>{
   e.preventDefault()
   if(!valid)return
   try{
    const updated=spend(state,id,gems?0:amount,gems?amount:0,Date.now())
    const entry=updated.wallet!.history[0]!
    change(updated,'已记录 '+cost(entry)+(entry.after===entry.at?'，完工待确认':''))
   }catch(e){warn(errorText(e))}
  }}>
   <div className="taskSummary">
    <Art k={c.key} level={c.to} size={48}/><span className="subjectInfo"><b>{c.label}</b><Levels c={c}/></span>
    <strong className="nums">{clock(remaining)}</strong>
   </div>
   {!lab?<div className="segmented" role="group" aria-label="加速方式">
    <button type="button" className={gems?'':'on'} aria-pressed={!gems} onClick={()=>{setGems(false);warn('')}}><Ticket weight="fill"/>省时券</button>
    <button type="button" className={gems?'on':''} aria-pressed={gems} onClick={()=>{setGems(true);warn('')}}><Diamond weight="fill"/>钻石</button>
   </div>:<p className="note">研究所不能使用省时券。钻石按游戏内立即完成的实际花费记录。</p>}
   <div className="spread boostBalance">
    <span>{gems?'钻石 '+w.diamonds+' 颗 · 可用预算 '+(w.useDiamonds?available:0):'库存 '+w.tickets+' 张 · 可用 '+available+' 张'}</span>
    <button className="link" type="button" onClick={()=>open({type:'boost'})}>调整库存</button>
   </div>
   <label className="field">
    {gems?'立即完成实际花费（钻石）':'实际使用张数（每张 15 分钟）'}
    <input name={gems?'usedDiamonds':'usedTickets'} type="number" inputMode="numeric" min="1" max={max} step="1" required
     disabled={!!(gems&&!w.useDiamonds)||!max} value={gems?quote:coupon} onFocus={e=>e.target.select()}
     placeholder={gems?'按游戏内当前报价填写':'填写使用张数'} onChange={e=>{(gems?setQuote:setCoupon)(e.target.value);warn('')}}/>
   </label>
   {(error||problem)&&<div className="error" role="alert">{error||problem}</div>}
   {valid&&<>
    <div className="kv nums">
     <div><span>原预计完工</span><b>{when(before,now)}</b></div>
     <div><span>加速后完工</span><b className="blueText">{after===now?'现在 · 待确认':when(after,now)}</b></div>
     <div><span>可接下一项</span><b>{next===now?'现在':when(next,now)}</b></div>
     {next>after&&<div><span>休息期间空闲</span><b>{span(next-after)}</b></div>}
     <div><span>记录后余额</span><b>{gems?(w.diamonds-amount)+' 颗钻石':(w.tickets-amount)+' 张省时券'}</b></div>
    </div>
    {benefit===0&&<p className="note warningText">加速后仍要等到起床，接下一项的时间没有提前。</p>}
    {!gems&&amount*900000>remaining&&<p className="note warningText">最后一张只能抵扣 {span(remaining-(amount-1)*900000)}，多余时间无法留给下一项。</p>}
   </>}
   <p className="note">请先在游戏内使用，再确认记录。这里只更新本机余额和计时，完工仍需手动确认。</p>
   <div className="actions"><button type="button" className="secondary" onClick={close}>取消</button>
    <button className="primary" disabled={!valid} type="submit">确认记录加速</button>
   </div>
  </form>
 </Modal>
}

export function BoostLog({ui}:{ui:UI}){
 const {state,now,sim,change,open}=ui
 const list=state.wallet?.history??[]
 const [selected,select]=useState<Spend|null>(null)
 const close=()=>open(null)
 const item=(s:Spend)=>sim.candidates.find(c=>c.id===s.id)
 if(selected){
  const c=item(selected)
  const back=()=>select(null)
  let preview
  try{preview=undoSpend(state,selected)}
  catch(e){
   return <Modal title="暂时无法撤销" onClose={close}><div className="form">
    <p className="plainText">{errorText(e)}</p>
    <button className="secondary" onClick={back}>返回记录</button>
   </div></Modal>
  }
  const wallet=preview.wallet!
  return <Modal title="撤销这次加速？" onClose={close}>
   <div className="form boostRecord">
    {c&&<div className="taskSummary"><Art k={c.key} level={selected.level+1} size={48}/><span className="subjectInfo"><b>{c.label}</b><small>{when(selected.at,now,true)} · Lv.{selected.level} → {selected.level+1}</small></span></div>}
    <div className="kv">
     <div><span>恢复原计时</span><b>{selected.before<=now?'原计时已到，待确认':when(selected.before,now)}</b></div>
     <div><span>返还至本机库存</span><b>{cost(selected)}</b></div>
     <div><span>撤销后余额</span><b>{selected.tickets?wallet.tickets+' 张省时券':wallet.diamonds+' 颗钻石'}</b></div>
    </div>
    <p className="note">只在误记时撤销。游戏内已经使用的资源不会退回。</p>
    <div className="actions"><button className="secondary" onClick={back}>返回记录</button>
     <button className="primary" onClick={()=>change(preview,'已撤销加速，恢复原计时和库存')}>确认撤销</button>
    </div>
   </div>
  </Modal>
 }
 return <Modal title="加速记录" onClose={close}><div className="form boostRecord">
  <p className="note">保留最近 20 条。可以撤销仍在计时或待确认项目的最新加速记录。</p>
  {list.length?list.map((entry,i)=>{
   const c=item(entry)
   return <div key={i} className="logLine">
    {c&&<Art k={c.key} level={entry.level+1} size={40}/>}
    <span className="logInfo">
     <strong>{c?.label??'项目 #'+entry.id} · Lv.{entry.level+1}</strong>
     <span className="logLevel">{cost(entry)}</span>
     <small>{when(entry.at,now,true)} · {entry.after===entry.at?'立即完成':'缩短 '+span(entry.before-entry.after)}</small>
    </span>
    <button className="undoAction" onClick={()=>select(entry)}><ArrowCounterClockwise weight="bold"/>撤销</button>
   </div>
  }):<Empty text="暂无加速记录"/>}
  <button className="secondary" onClick={()=>open({type:'boost'})}>返回加速规划</button>
 </div></Modal>
}
