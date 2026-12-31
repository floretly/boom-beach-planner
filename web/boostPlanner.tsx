import {useMemo,useState} from 'react'
import {Ticket,Diamond,ArrowRight,ClockCounterClockwise,CaretRight,Plus,ChartLineUp} from '@phosphor-icons/react'
import {Art,Modal,when,duration,slot, type UI} from './shared'
import {forecastSteps,HOUR,TICKET,type Choice,type TimedJob,type Quotes} from './boost'
import {optimize} from './joint'
import {MAX_BALANCE,emptyWallet,type Wallet} from './boostWallet'
import {availableAt} from './sleep'
import type {State} from './engine'

function wall(t:number){return new Date(t+8*HOUR).toISOString().slice(0,16)}
const parseWall=(v:string)=>Date.parse(v+':00+08:00')
const active=(s:State,id:number,now:number)=>s.instances.some(i=>i.id===id&&i.inProgress&&i.endsAt!=null&&i.endsAt>now)
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_BALANCE
const cost=(c:Choice)=>c.tickets+' 张'+(c.diamonds?' + '+c.diamonds+' 钻':'')
const earned=(c:Choice,base:Choice)=>c.xp-base.xp
const timeOf=(state:State,now:number)=>state.wallet?.until&&state.wallet.until>now?state.wallet.until:now+48*HOUR

export function BoostBar({ui}:{ui:UI}){
 const {state,open,now,queue}=ui
 const w=state.wallet
 const first=queue?.best.jobs.find(j=>j.tickets||j.diamonds)
 return <div className="boostBar panel">
   <button type="button" className="boostEntry" onClick={()=>open({type:'boost'})}>
    <span className="boostIcon"><Ticket weight="duotone"/></span>
    <span className="boostName"><strong>加速规划</strong>
     <span>{w?w.tickets+' 张省时券'+(w.useDiamonds?' · 预算 '+w.diamondLimit+' 钻':''):'15 分钟 / 张 · 试算 100 张'}</span>
    </span>
    <span className="boostPlanHint">{!w?'比较用券前后的经验，看看每张券用在哪最值':
      first&&queue?(first.start<=now&&first.step.inProgress?'现在':when(first.start,now))+' · '+first.step.label+' 用 '+(first.tickets?first.tickets+' 张':first.diamonds+' 钻')+'，预计多拿 '+(queue.best.xp-queue.base.xp)+' 经验':
      w.tickets>w.reserve?'本轮用券暂时不会增加经验':'兑换新券后，可在这里补充库存'}</span>
    <strong className="goBoost">{!w?'试算用券':'查看方案'}<CaretRight weight="bold"/></strong>
   </button>
   {w&&<button className="boostHistory" type="button" onClick={()=>open({type:'boostLog'})} aria-label="加速记录"><ClockCounterClockwise weight="bold"/><span>加速记录</span></button>}
 </div>
}

type FieldProps={label:string;name:string;value:number;onChange:(n:number)=>void;placeholder?:string;zeroBlank?:boolean}
function Amount({label,name,value,onChange,placeholder,zeroBlank}:FieldProps){
 return <label className="field">{label}<input name={name} value={Number.isNaN(value)||zeroBlank&&!value?'':value} type="number" min={0} max={MAX_BALANCE} step={1}
  placeholder={placeholder} inputMode="numeric" onFocus={e=>e.currentTarget.select()}
  onChange={e=>onChange(e.target.value===''?(zeroBlank?0:NaN):e.target.valueAsNumber)}/></label>
}

function Job({j,ui,canRecord}:{j:TimedJob;ui:UI;canRecord:boolean}){
 const {now,state,open}=ui,s=j.step
 const atOnce=s.inProgress&&j.start<=now&&active(state,s.id,now)
 const lost=Math.round((j.tickets*TICKET-(j.before-j.finish))/60000)
 const blocked=availableAt(state.profile,j.before)-j.before
 const time=atOnce?'现在':when(j.start,now)
 return <div className="boostJob">
   <Art k={s.key} level={s.to} size={40}/>
   <div className="boostWhat">
    <strong>{s.label} <small>Lv.{s.from} → {s.to}</small></strong>
    <span>{slot(s)} · {time}{s.inProgress?' 使用':' 开工后用'}</span>
    <span>完工 {when(j.before,now)} → {j.finish===j.start?'立即完成':when(j.finish,now)}</span>
    {blocked>0&&j.ready===j.finish&&<span className="boostBenefit">避开 {duration(Math.round(blocked/60000))} 空闲</span>}
    {j.ready>j.finish&&<span>{when(j.ready,now)} 可接下一项</span>}
    {lost>0&&j.tickets>0&&<span className="warningText">最后一张约有 {lost} 分钟用不上</span>}
   </div>
   <div className="boostCost"><b>{j.tickets?<><Ticket weight="fill"/>{j.tickets} 张</>:<><Diamond weight="fill"/>{j.diamonds} 钻</>}</b>
    {atOnce&&canRecord&&<button type="button" className="link" onClick={()=>open({type:'recordBoost',id:s.id,tickets:j.tickets,diamonds:j.diamonds})}>记录使用</button>}
   </div>
 </div>
}

export function BoostPlanner({ui}:{ui:UI}){
 const {state,open,now,sim,change}=ui
 const saved=state.wallet
 const [wallet,set]=useState<Wallet>(()=>saved??{...emptyWallet(),tickets:100})
 const [quotes,quote]=useState<Quotes>(ui.quotes)
 const [add,replenish]=useState(0)
 const [adding,toggle]=useState(false)
 const [variant,choose]=useState<'best'|'efficient'|'ticketsOnly'|number>('best')
 const [date,selectDate]=useState(()=>wall(timeOf(state,now)))
 const deadline=parseWall(date)
 const [picked,pick]=useState<number|null>(()=>saved?.until&&saved.until>now?null:48)
 function update(patch:Partial<Wallet>){set(w=>({...w,...patch}));choose('best')}
 const w=wallet
 const error=!valid(w.tickets)||!valid(w.reserve)||w.reserve>w.tickets?'请填写整数张数，保留数量不能超过库存。':
   !valid(w.diamonds)||!valid(w.diamondLimit)||w.diamondLimit>w.diamonds?'钻石库存和预算需为整数，预算不能高于库存。':
   w.useDiamonds&&Object.values(quotes).some(q=>!valid(q))?'请按游戏报价填写整数颗钻石。':
   !Number.isFinite(deadline)||deadline<=now?'请选择晚于现在的截止时间。':''
 const [lookAt]=useState(now)
 const tick=Math.floor(now/60000)
 const steps=useMemo(()=>forecastSteps(state,now),[state,sim])
 const preview=useMemo(()=>error?null:optimize(state,steps,now,deadline,w,quotes),[state,deadline,tick,w,quotes,error,steps])
 const canRecord=!!saved&&saved.tickets===w.tickets&&saved.reserve===w.reserve&&saved.useDiamonds===w.useDiamonds&&
    saved.diamonds===w.diamonds&&saved.diamondLimit===w.diamondLimit
 const activeSteps=sim.steps.filter(j=>j.inProgress&&active(state,j.id,now))
 const due=sim.steps.some(j=>j.inProgress&&!active(state,j.id,now))
 const selected=(typeof variant==='number'?preview?.levels.find(x=>x.tickets===variant):preview?.[variant])??preview?.best
 const jobs=selected?.jobs.filter(j=>j.tickets||j.diamonds)??[]
 const bases=new Set(preview?.base.jobs.map(j=>j.step.id+'/'+j.step.to))
 const extra=selected?.jobs.filter(j=>!bases.has(j.step.id+'/'+j.step.to))??[]
 const selectedIds=new Set(selected?.jobs.map(j=>j.step.id+'/'+j.step.to))
 const displaced=preview?.base.jobs.filter(j=>!selectedIds.has(j.step.id+'/'+j.step.to))??[]
 const close=()=>open(null)
 const showCheap=preview?.efficient&&preview.efficient.tickets<preview.ticketsOnly.tickets
 const current=availableAt(state.profile,now)
 const savedExpired=saved?.until!=null&&saved.until<=lookAt
 function apply(limitToSelection=false){
  if(error)return
  const reserve=limitToSelection&&selected?w.tickets-selected.tickets:w.reserve
  const prices=w.useDiamonds&&!(limitToSelection&&!selected?.diamonds)?quotes:{}
  change({...state,wallet:{...wallet,reserve,until:deadline}},'已更新升级队列，未消耗资源',prices)
  if(limitToSelection)ui.goto('queue')
 }
 function takeNew(){
   if(!valid(add)||add<=0||!valid(w.tickets+add))return
   update({tickets:w.tickets+add})
   replenish(0);toggle(false)
 }
 return <Modal title="加速规划" wide onClose={close}>
  <div className="form boostForm">
    <div className="spread boostIntro"><span>{saved?'只计算已兑换的券':'试算不会扣券，保存后才记入库存'}</span>
     <button type="button" className="link" onClick={()=>open({type:'boostLog'})}><ClockCounterClockwise/>加速记录</button>
    </div>
    <div className="boostInputs">
      <Amount label="省时券库存（张）" name="tickets" value={w.tickets} onChange={tickets=>update({tickets})}/>
      <Amount label="保留不用（张）" name="reserve" value={w.reserve} onChange={reserve=>update({reserve})}/>
      <button className="secondary" type="button" onClick={()=>toggle(!adding)}><Plus weight="bold"/>新兑换</button>
    </div>
    {adding&&<div className="addTickets"><Amount label="本次兑换张数" name="refill" value={add} onChange={replenish} zeroBlank placeholder="输入已领取的数量"/>
      <button type="button" className="secondary" onClick={takeNew} disabled={!valid(add)||!add||!valid(w.tickets+add)}>加入库存</button></div>}
    <div className="spread boostBalance"><span>每张抵 15 分钟，仅限建筑</span>
      {valid(w.tickets-w.reserve)&&<b>可用 {w.tickets-w.reserve} 张 · {(w.tickets-w.reserve)/4} 小时</b>}</div>
    <div className="boostTime">
     <label className="field">截止时间（北京时间）<input aria-label="截止时间" type="datetime-local" value={date} onChange={e=>{pick(null);selectDate(e.target.value);choose('best')}}/></label>
     <div className="segmented" role="group" aria-label="规划时长">{[24,48,72].map(h=>
      <button key={h} type="button" className={picked===h?'on':''} onClick={()=>{pick(h);choose('best');selectDate(wall(now+h*HOUR))}}>{h} 小时</button>)}</div>
    </div>
    {savedExpired&&<p className="note">上轮已截止，当前按新一轮时间试算。</p>}
    <label className="boostSwitch"><Diamond weight="duotone"/>加入钻石计算<input type="checkbox" name="useDiamonds" checked={w.useDiamonds} onChange={e=>{update({useDiamonds:e.target.checked});quote({})}}/></label>
    {w.useDiamonds&&<div className="gemBox">
     <div className="pair">
       <Amount label="钻石库存" name="diamonds" value={w.diamonds} onChange={diamonds=>update({diamonds})}/>
       <Amount label="本轮预算上限" name="diamondLimit" value={w.diamondLimit} onChange={diamondLimit=>update({diamondLimit})}/>
     </div>
     <p className="note">填入当前「立即完成」报价。留空不参与计算。报价仅在本页有效，刷新或修改对应计时后需重新填写，使用前请核价。</p>
     {current>now?<p className="note warningText">休息期间不建议立即完工，起床后再核对报价。</p>:activeSteps.length?
      <div className="gemPrices">{activeSteps.map(s=><Amount key={s.id} label={s.label} name={'price'+s.id} value={quotes[s.id]??0} onChange={v=>{quote({...quotes,[s.id]:v});choose('best')}} zeroBlank placeholder="当前报价"/>)}</div>:
      <p className="note">没有仍在计时的项目。</p>}
    </div>}
    {error&&<p role="alert" className="error">{error}</p>}
    {preview&&selected&&<>
     <div className="boostCompare">
      <div className="boostTotal"><span><ChartLineUp weight="bold"/>不加速 → 加速后</span><div className="nums">{preview.base.xp}<ArrowRight weight="bold"/><b>{selected.xp}</b></div></div>
      <div className="boostGain"><b>多拿 {earned(selected,preview.base)} 经验</b>
       <span>用 {cost(selected)} · 剩 {w.tickets-selected.tickets} 张</span></div>
     </div>
     {preview.joint&&<div className="jointCompare"><b>按作息同时选择建筑、工位和用券量</b>
       {selected===preview.best&&preview.best.xp>preview.old.xp?<span>同样的预算，按原顺序预计 {preview.old.xp} 经验，换序后多拿 {preview.best.xp-preview.old.xp} 经验。</span>:
       <span>两种排法分别计算，只计入截止前可确认的建筑和研究经验。</span>}</div>}
     {(showCheap||preview.best.diamonds>0)&&<div className="boostVariants">
      <button type="button" className={selected===preview.best?'on':''} onClick={()=>choose('best')}>经验最多 · {cost(preview.best)}</button>
      {preview.best.diamonds>0&&<button type="button" className={variant==='ticketsOnly'?'on':''} onClick={()=>choose('ticketsOnly')}>只用券 · 多 {earned(preview.ticketsOnly,preview.base)} 经验</button>}
      {showCheap&&<button type="button" className={selected===preview.efficient?'on':''} onClick={()=>choose('efficient')}>省券推荐 · {preview.efficient!.tickets} 张多 {earned(preview.efficient!,preview.base)} 经验</button>}
     </div>}
     {preview.levels.length>2&&<details className="boostDetails tierList">
      <summary>比较不同用券量的经验收益</summary>
      <div><b>用券数量</b><span>多拿经验</span><strong>平均每张</strong></div>
      {preview.levels.map(c=><button type="button" key={c.tickets} aria-pressed={c===selected} onClick={e=>{choose(c.tickets);e.currentTarget.closest('details')!.open=false}}>
        <b>{c.tickets} 张</b><span>+{c.xp-preview.base.xp}</span><strong>{((c.xp-preview.base.xp)/c.tickets).toFixed(2)}<CaretRight/></strong>
      </button>)}
     </details>}
     {due&&<p className="note warningText">还有项目待确认或校时，核对后再用券会更准确。</p>}
     {jobs.length?<div className="boostJobs">
      <div className="spread"><b>建议用法</b><span>按使用时间排序</span></div>
      {jobs.map(j=><Job key={j.step.id+'-'+j.step.to} j={j} ui={ui} canRecord={canRecord}/>)}
     </div>:<p className="boostKeep">建议先留着。按当前截止时间和预算，加速暂时不能多拿经验。</p>}
     {extra.length>0&&<details className="boostDetails"><summary>和不加速相比，新增 {extra.length} 项{displaced.length>0&&'，调出 '+displaced.length+' 项'}</summary>
      {[...extra,...displaced].map(j=><div key={j.step.id+'-'+j.step.to}><b>{j.step.label} · Lv.{j.step.to}</b><span>{extra.includes(j)?'新增':'调出'}</span><strong>{extra.includes(j)?'+':'−'}{j.step.xp}</strong></div>)}
     </details>}
     {selected.jobs.length>0&&<details className="boostDetails">
       <summary>查看截止前能完成的 {selected.jobs.length} 项</summary>
       {selected.jobs.map(j=><div key={j.step.id+'-'+j.step.to}><b>{j.step.label} · Lv.{j.step.from} → {j.step.to}
         <small className="jobMeta">{slot(j.step)}{j.tickets||j.diamonds?' · '+when(j.start,now)+' 用 '+(j.tickets?j.tickets+' 张':j.diamonds+' 钻'):''}</small></b>
         <span>{j.step.inProgress?'进行中':when(j.start,now)} → {when(j.ready,now)} 可确认</span><strong>+{j.step.xp}</strong></div>)}
     </details>}
     {preview.limited&&<p className="warningText note">已算到队列上限，请缩短比较时段。</p>}
    </>}
    <p className="note boostExplain">{state.profile.mode==='sleep'?'休息时段内不安排操作，起床后再计入经验。':'按当前工位顺序比较，合计建筑与研究经验。'}同样的经验，先省钻石，再省券。假设资源充足且按时接续，实际进度变化后会重新计算。</p>
    {preview&&selected&&selected!==preview.best&&<button type="button" className="secondary" disabled={adding&&add>0} onClick={()=>apply(true)}>按此方案排队 · 保留 {w.tickets-selected.tickets} 张</button>}
    <div className="actions"><button type="button" className="secondary" onClick={close}>关闭试算</button>
     <button type="button" className="primary" disabled={!!error||adding&&add>0} onClick={()=>apply()}>保存库存与截止时间</button></div>
    <p className="note boostExplain">保存后按可用库存排队，不会扣券。游戏里用过后，在「升级队列」对应建筑下确认使用。</p>
  </div>
 </Modal>
}
