import React,{useState} from 'react'
import {ClockCountdown,ArrowCounterClockwise,Info,PencilSimple,CheckCircle} from '@phosphor-icons/react'
import {type State,type Step,type Candidate,type Inst,finish,nextData,isDue} from './engine'
import {propose,continueTask} from './handoff'
import {availableAt,effectiveRate} from './sleep'
import {queueKey} from './queuePlan'
import {BUILDINGS} from './catalog'
import {ResourceCost} from './ResourceCost'
import {Modal,Art,Levels,Xp,Station,when,clock,duration,approximation,getDef,isFree,canStartStep,getNext,type UI} from './shared'

function patch(state:State,id:number,data:Partial<Inst>):State {
 return {...state,instances:state.instances.map(i=>i.id===id?{...i,...data}:i)}
}
const stopData={inProgress:false,remainingMinutes:null,startedAt:null,endsAt:null,estimated:false,worker:null}
function TaskSummary({c}:{c:Candidate}){
 return <div className="taskSummary costSummary"><Art k={c.key} level={c.to} size={64}/><span className="subjectInfo"><b>{c.label}</b><Levels c={c}/></span><Xp xp={c.xp}/>
  <ResourceCost item={c} full/>
 </div>
}

export function PlanInfo({ui,s,projected,trial}:{ui:UI;s:Step;projected?:boolean;trial?:boolean}){
 const {state,sim,open,now}=ui
 const c=sim.candidates.find(t=>t.id===s.id)
 const schedule=projected?ui.queue?.steps??[]:sim.steps
 const current=schedule.find(t=>!t.inProgress&&t.id===s.id&&t.to===s.to)??s
 const suggestion=projected?ui.queue?.jobs.get(queueKey(current)):null
 const span=projected?Math.max(0,current.finishAt-current.startAt)/60000:s.minutes
 const blocked=sim.steps.filter(t=>t.inProgress&&t.kind===s.kind)
 const active=blocked.find(t=>t.worker===current.worker)
 const follows=active&&getNext(sim.steps).some(t=>t.id===s.id&&t.to===s.to)
 const sleeping=availableAt(state.profile,now)>now
 const manual=!trial&&canStartStep(ui,current)&&(!projected||getNext(schedule).includes(current))
 const canStart=manual&&(state.profile.mode!=='sleep'||current.startAt<=now)
 const gap=current.readyAt-current.finishAt
 const approx=blocked.some(t=>t.estimated)
 const ready=canStart&&current.startAt<=now
 const needsConfirmation=!ready&&current.startAt<=now
 return <Modal title="升级详情" onClose={()=>open(null)}>
  <div className="form">
   <TaskSummary c={s}/>
   <div className="kv">
    <div><span>执行位置</span><Station s={current}/></div>
    <div><span>预计开始</span><b>{ready?'现在':needsConfirmation?'上一项确认后':(approx?'约 ':'')+when(current.startAt,now,true)}</b></div>
    <div><span>预计完成</span><b>{approx?'约 ':''}{when(current.finishAt,now,true)}</b></div>
    {projected&&<div><span>队列预估</span><b>{trial?'按 100 张试算':suggestion?'开工后用 '+suggestion.tickets+' 张券':'已计入前面建议的加速'}</b></div>}
    <div><span>升级耗时</span><b>{span>0?duration(span):'立即完成'}</b></div>
    {gap>0&&<>
     <div><span>休息期间空闲</span><b>{duration(gap/60000)}</b></div>
     <div><span>可接下一项</span><b>{when(current.readyAt,now,true)}</b></div>
    </>}
    {span>0&&<div><span>{gap>0?'含空闲时间的效率':'经验效率'}</span><b>{effectiveRate({...current,minutes:span}).toFixed(2)} 经验/小时</b></div>}
    <div><span>{s.kind==='building'?'建筑':'研究'}累计经验</span><b>+{current.cumXp}</b></div>
   </div>
   {approximation(state,s.key,s.to)&&<span className="warningText note">烟雾弹 6 级经验为估算值，可按游戏内数据修正。</span>}
   {!canStart&&<div className="info"><Info size={19}/><span>{sleeping&&manual?'现在是休息时间，计划在起床后开始。如果已在游戏中开工，也可以提前记录。':follows?'请先在游戏内核对「'+active.name+'」是否完成。确认后可直接记录下一项。':'此项需要先完成前面的升级。预计时间随实际开工时间调整。'}</span></div>}
   <div className="actions">
    {c&&!c.inProgress&&c.from===s.from&&<button className="secondary" onClick={()=>open({type:'edit',id:s.id})}>修正数据</button>}
    {trial?<button className="primary" onClick={()=>open({type:'boost'})}>填写库存</button>:canStart||sleeping&&manual?<button className="primary" onClick={()=>open({type:'start',id:s.id})}>{canStart?'记录开始':'已提前开始，去记录'}</button>:follows?<button className="primary" onClick={()=>open({type:'continue',id:active.id})}>{s.kind==='research'?'研究下一项':'升级下一个'}</button>:<button className="primary" onClick={()=>open(null)}>知道了</button>}
   </div>
  </div>
 </Modal>
}

function RestReminder({ui,end,starting}:{ui:UI;end:number;starting:boolean}){
 const p=ui.state.profile, at=availableAt(p,end), wake=availableAt(p,ui.now)
 if(starting&&wake>ui.now)return <p className="note warningText">原计划 {when(wake,ui.now)} 开始。现在确认会立即计时。</p>
 return at>end&&end>ui.now?<p className="note warningText">休息期间完工，预计 {when(at,ui.now)} 接下一项，空闲约 {duration(Math.max(1,Math.round((at-end)/60000)))}。</p>:null
}

function Confirmation({ui,c,combinedMode}:{ui:UI;c:Candidate;combinedMode:boolean}){
 const {now,state,change,open,sim}=ui
 const handoff=React.useMemo(()=>propose(state,c.id,now,sim.steps),[state,c.id,sim])
 const [selection,select]=useState<number|null>(handoff?.next?.id??null)
 const [choosing,toggle]=useState(false)
 if(!handoff)return null
 const {current}=handoff
 const next=combinedMode?handoff.options.find(x=>x.id===selection):undefined
 const lab=current.kind==='research'
 const due=isDue(state.instances.find(i=>i.id===c.id)!,now)
 function combined(){
  if(!next)return
  const updated=continueTask(state,c.id,next,Date.now())
  if(updated)change(updated,c.name+'已完成，'+next.name+'已开始计时')
  else {open(null);ui.notify('推荐已变化，请重新核对')}
 }
 return <Modal title={lab?'确认研究进度':'确认升级进度'} onClose={()=>open(null)}>
  <div className="form">
   <div className="spread confirmTop"><b>游戏里已完成这项{lab?'研究':'升级'}吗？</b><Station s={current}/></div>
   <TaskSummary c={c}/>
   <p className="note">{due?'已到预计时间。':'计时尚未结束，提前完工也可确认。'}确认后升至 {c.to} 级，计入 {c.xp} 经验。</p>
   {next&&<>
    <div className="spread"><b>{lab?'下一项研究':'下一个建筑'}</b>{handoff.options.length>1&&<button className="link" onClick={()=>toggle(!choosing)}>{choosing?'收起列表':'换一个'}</button>}</div>
    {choosing&&<label className="field"><select aria-label="选择下一项" value={next.id} onChange={e=>{select(Number(e.target.value));toggle(false)}}>
      {handoff.options.map(x=><option key={x.id} value={x.id}>{x.label} · {x.from} → {x.to} 级 · {duration(x.minutes)}{x.id===handoff.next?.id?'（推荐）':''}</option>)}
    </select></label>}
    <TaskSummary c={next}/>
    <p className="note">请先在游戏里开始{lab?'研究':'升级'}。全程 {duration(next.minutes)}，预计{when(now+next.minutes*60000,now)} 完成，可随时调整。</p>
    <RestReminder ui={ui} end={now+next.minutes*60000} starting/>
   </>}
   <div className="actions">
    <button className={next?'secondary':'primary'} onClick={()=>change(finish(state,c.id),c.name+'已升至 '+c.to+' 级')}>只确认完成</button>
    {next&&<button className="primary" onClick={combined}>完成并开始计时</button>}
   </div>
   <button className="adjustInstead" onClick={()=>open({type:'timer',id:c.id})}>还没完成，调整剩余时间</button>
  </div>
 </Modal>
}
export function Timing({ui,c,start,confirmFirst=false,combined=false}:{ui:UI;c:Candidate;start:boolean;confirmFirst?:boolean;combined?:boolean}){
 const {state,now,open,change}=ui
 const inst=state.instances.find(i=>i.id===c.id)!
 const due=isDue(inst,now)
 const [remainder,set]=useState(()=>start||inst.endsAt==null?Math.ceil(c.minutes):Math.max(0,Math.ceil((inst.endsAt-now)/60000)))
 const [edited,touch]=useState(false)
 const [error,warn]=useState('')
 const [confirm,ask]=useState<'finish'|'cancel'|null>(confirmFirst?'finish':null)
 const action=c.kind==='research'?'研究':'升级'
 const expired=!start&&!inst.inProgress
 const close=()=>open(null)
 const remaining=inst.endsAt==null?null:inst.endsAt-now
 const ms=Math.round((!edited&&(start||inst.endsAt==null)?c.minutes:remainder)*60000)
 function save(e:React.FormEvent){
   e.preventDefault()
   if(!start&&!edited&&inst.endsAt!=null){if(due)warn('请填写游戏内新的剩余时间。');else close();return}
   if(ms<=0||ms>6000000000)return warn('剩余时间需要在 1 分钟至 100000 分钟之间。')
   if(start&&(!c.eligible||!isFree(state,c)))return warn('当前不能开始，请检查空位和等级要求。')
   const at=Date.now()
   const endsAt=at+ms
   const occupied=ui.sim.steps.filter(x=>x.kind===c.kind&&x.inProgress&&x.id!==c.id)
   const planned=ui.sim.steps.find(x=>x.id===c.id&&x.from===c.from&&(x.inProgress||x.startAt<=now)&&!occupied.some(o=>o.worker===x.worker))
   const worker=planned?.worker??[1,2,3,4].find(w=>!occupied.some(x=>x.worker===w))
   change(patch(state,c.id,{inProgress:true,endsAt,worker,remainingMinutes:null,estimated:!edited,startedAt:start?at:inst.startedAt??null}),c.name+'已记录，'+when(endsAt,at)+' 完成')
 }
 if(expired)return <Modal title="已完成" onClose={close}><div className="form"><p>此项已结算，队列已更新。</p><button className="primary" onClick={close}>查看进度</button></div></Modal>
 if(confirm==='finish')return <Confirmation ui={ui} c={c} combinedMode={combined}/>
 if(confirm==='cancel')return <Modal title={'取消这次'+action+'？'} onClose={close}><div className="form"><TaskSummary c={c}/>
  <p className="plainText">将释放空位，保留原等级，不结算经验。</p>
  <div className="actions"><button className="secondary" onClick={()=>ask(null)}>返回</button>
  <button className="danger" onClick={()=>change(patch(state,c.id,stopData),'已取消'+action)}>确认取消</button></div>
 </div></Modal>
 const nums=[Math.floor(remainder/1440),Math.floor(remainder%1440/60),remainder%60]
 return <Modal title={start?'记录'+action:'管理进度'} onClose={close}>
  <form className="form" onSubmit={save}>
   <TaskSummary c={c}/>
   {!start&&<div className="spread timeNow"><span><ClockCountdown weight="bold"/>{due?'待确认':remaining==null?'待校准':clock(remaining)}</span><span className="note">{inst.endsAt?(due?'原预计 ':inst.estimated?'约 ':'预计 ')+when(inst.endsAt,now):'尚未设置完成时间'}</span></div>}
   <div className="field"><span>游戏内剩余时间</span><div className="durationInput">
    {['天','小时','分钟'].map((u,k)=><label key={u}><input type="number" min="0" max={[69,23,59][k]} aria-label={u} value={nums[k]} onFocus={e=>e.currentTarget.select()} onChange={e=>{const v=Math.min([69,23,59][k],Math.max(0,Math.floor(Number(e.target.value))));set(remainder+(v-nums[k])*[1440,60,1][k]);touch(true);warn('')}}/>{u}</label>)}
   </div></div>
   <p className="note">{start&&!edited?'默认按完整耗时 '+duration(c.minutes)+' 从现在起估算。请先在游戏里开始，再确认记录。':!edited&&inst.endsAt?'修改剩余时间后，会从保存时重新计时。':'预计 '+when(now+ms,now,true)+' 完成，保存后开始倒计时。'}</p>
   <RestReminder ui={ui} end={!start&&!edited&&inst.endsAt!=null?inst.endsAt:now+ms} starting={start}/>
   {!start&&!due&&inst.endsAt!=null&&(c.kind==='building'||state.wallet?.useDiamonds)&&<button type="button" className="secondary" onClick={()=>open({type:'recordBoost',id:c.id})}>{c.kind==='building'?'记录已用省时券'+(state.wallet?.useDiamonds?'或钻石':''):'记录已用钻石'}</button>}
   {error&&<div className="error">{error}</div>}
   <div className="actions">
    {start?<button className="secondary" type="button" onClick={close}>取消</button>:<button className="secondary" type="button" onClick={()=>open({type:'finish',id:c.id})}><CheckCircle/>已完成</button>}
    <button className="primary" type="submit">{start?'确认已开始':'保存时间'}</button>
   </div>
   {!start&&<button className="textDanger" type="button" onClick={()=>ask('cancel')}>取消本次{action}</button>}
  </form>
 </Modal>
}
export function Edit({ui,c}:{ui:UI;c:Candidate}){
 const {state,open,change}=ui
 const def=getDef(c.key)
 const [lvl,L]=useState(c.from==null?'':String(c.from))
 const [custom,C]=useState(false),[mins,M]=useState(''),[xp,X]=useState('')
 const [restore,R]=useState(false),[error,warn]=useState('')
 const hq=c.key==='headquarters',special=hq||c.key==='armory'
 const level=lvl===''?null:Number(lvl)
 const target=(level??0)+1
 const defRow=level!=null?def.levels[target-1]:undefined
 const valid=level!=null&&level>=0&&level<def.levels.length&&Number.isInteger(level)&&!(c.kind==='research'&&!level)
 const known=state.overrides.find(o=>o.buildingKey===c.key&&o.level===target)
 const data=nextData(state,c.key,target)
 const isChanged=custom||restore||level!==c.from
 const allow=c.eligible&&isFree(state,c)
 function save(e:React.FormEvent){
  e.preventDefault()
  if(level!=null&&(!Number.isInteger(level)||level<0||level>def.levels.length))return warn('请输入有效等级。')
  let updated=patch(state,c.id,{level})
  if(hq&&level)updated.profile={...state.profile,hqLevel:level}
  if(valid&&(custom||restore)){
    updated.overrides=state.overrides.filter(o=>o.buildingKey!==c.key||o.level!==target)
    if(custom&&defRow){
     const minutes=mins===''?data!.minutes:Number(mins),x=xp===''?data!.xp:Number(xp)
     if(minutes<=0||minutes>100000||!Number.isInteger(x)||x<0||x>10000)return warn('请检查耗时和经验。')
     const newMinutes=mins===''?known?.minutes??null:minutes
     const newXp=xp===''?known?.xp??null:x
     if(newMinutes!=null||newXp!=null)updated.overrides.push({buildingKey:c.key,level:target,minutes:newMinutes,xp:newXp})
    }
  }
  change(updated,'已保存 '+c.label+' 的数据')
 }
 return <Modal title="编辑等级" onClose={()=>open(null)}>
  <form className="form" onSubmit={save}>
   <div className="taskSummary"><Art k={c.key} level={level} size={58}/><span className="subjectInfo"><b>{c.label}</b><small>{def.cat} · 最高 {def.levels.length} 级</small></span></div>
   <label className="field">当前等级<input type="number" value={lvl} min={special?1:0} max={def.levels.length} required={special} onChange={e=>{L(e.target.value);C(false);R(false);M('');X('')}} placeholder="未录入"/></label>
   {!special&&<p className="note">留空表示未录入{c.kind==='research'?'，填 0 表示未解锁':''}。</p>}
   {valid&&data&&defRow&&<>
    <div className="spread"><b>升至 {target} 级</b><button type="button" className="link" onClick={()=>{C(!custom);R(false)}}>{custom?'取消修正':'修正数据'}<PencilSimple/></button></div>
    {custom?<div className="pair">
     <label className="field">耗时（分钟）<input type="number" min="0.01" max="100000" step="any" placeholder={String(data.minutes)} value={mins} onChange={e=>M(e.target.value)}/></label>
     <label className="field">获得经验<input type="number" min="0" max="10000" placeholder={String(data.xp)} value={xp} onChange={e=>X(e.target.value)}/></label>
    </div>:<span className="note">{duration(restore?defRow[0]:data.minutes)} · {restore?defRow[1]:data.xp} 经验 {known&&!restore?'（已修正）':''}{approximation(state,c.key,target)?'（经验估算）':''}</span>}
    <ResourceCost item={{key:c.key,to:target}} full/>
    {custom&&<div className="note">修正适用于同类项目升至本级的时间和经验。已设置的完成时间保持不变。</div>}
    {known&&!custom&&<button className="link" type="button" onClick={()=>R(!restore)}><ArrowCounterClockwise/>{restore?'保留我的修正':'恢复此级的默认数据'}</button>}
   </>}
   {!isChanged&&<div className="note">{c.reason||(!allow?(c.kind==='research'?'研究所使用中':'建筑工人都在忙'):'')}</div>}
   {error&&<div className="error">{error}</div>}
   <div className="actions">{!isChanged&&allow?<button className="secondary" type="button" onClick={()=>open({type:'start',id:c.id})}>记录开始</button>:<button type="button" className="secondary" onClick={()=>open(null)}>关闭</button>}<button className="primary" type="submit">保存修改</button></div>
  </form>
 </Modal>
}

export function Add({ui}:{ui:UI}){
 const {state,open,change}=ui
 const count=(k:string)=>state.instances.filter(i=>i.buildingKey===k).length
 const choices=BUILDINGS.filter(b=>count(b.key)<Math.min(12,b.avail[state.profile.hqLevel-1]??0))
 const [key,K]=useState(choices[0]?.key??'')
 const [level,L]=useState('')
 const def=getDef(key)
 return <Modal title="添加建筑" onClose={()=>open(null)}>
  {def?<form className="form" onSubmit={e=>{
   e.preventDefault()
   const id=Math.max(0,...state.instances.map(i=>i.id))+1
   change({...state,instances:[...state.instances,{...stopData,id,buildingKey:key,level:level===''?null:Number(level)}]},'已添加'+def.name)
  }}>
   <label className="field">建筑类型<select value={key} onChange={e=>{K(e.target.value);L('')}}>{choices.map(b=><option key={b.key} value={b.key}>{b.name}（已录 {count(b.key)} / {b.avail[state.profile.hqLevel-1]}）</option>)}</select></label>
   <label className="field">当前等级<input value={level} onChange={e=>L(e.target.value)} type="number" min={0} max={def.levels.length} placeholder="未录入"/></label>
   <span className="note">只列出当前司令部等级下还有空位的建筑。新建项目填 0 级。</span>
   <div className="actions"><button type="button" className="secondary" onClick={()=>open(null)}>取消</button><button className="primary">添加</button></div>
  </form>:<div className="form"><p>当前司令部等级下的建筑已全部录入。</p><button className="primary" onClick={()=>open(null)}>好的</button></div>}
 </Modal>
}

