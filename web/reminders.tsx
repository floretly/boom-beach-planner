import {useEffect,useEffectEvent,useLayoutEffect,useMemo,useState} from 'react'
import {Alarm,ArrowSquareOut,BellSimple,BellSimpleRinging,CaretRight,MoonStars,WarningCircle} from '@phosphor-icons/react'
import type {Candidate,State} from './engine'
import {DEFAULT_SLEEP,DEFAULT_WAKE,sleepLabel} from './sleep'
import {Modal,when,type UI} from './shared'

type Action='enable'|'disable'|'quietOn'|'quietOff'|'settings'|'exact'|'test'
type Bridge={status():string;sync(json:string):void;action(name:Action):void;consume():string}
declare global {interface Window {IslandReminders?:Bridge}}
type Status={
 enabled:boolean;allowed:boolean;exact:boolean;asked:boolean;quiet:boolean
 nextId?:number;nextAt?:number;error?:string
}
export type Reminders=Status&{run:(action:Action)=>void;refresh:()=>void}
const unavailable:Status={enabled:false,allowed:false,exact:false,asked:false,quiet:true,
 error:'暂时无法读取提醒设置，请重新打开应用。'}

function read():Status|undefined{
 const bridge=window.IslandReminders
 if(!bridge)return
 try{
  const s=JSON.parse(bridge.status())
  if(!s||['enabled','allowed','exact','asked','quiet'].some(k=>typeof s[k]!=='boolean'))return unavailable
  return {...s,error:typeof s.error==='string'?s.error:undefined}
 }catch{return unavailable}
}

// Only live deadlines cross the bridge. A projected finish may already
// include unspent tickets, or be a placeholder for an uncalibrated clock.
function snapshot(state:State,candidates:Candidate[]){
 const {profile,instances}=state
 const jobs=instances.flatMap(item=>{
  if(!item.inProgress||item.endsAt==null)return []
  const c=candidates.find(c=>c.id===item.id&&c.inProgress)
  if(!c)return []
  return [{id:c.id,label:c.label,to:c.to,lab:c.kind==='research',end:item.endsAt}]
 })
 return JSON.stringify({sleep:profile.sleepTime??DEFAULT_SLEEP,wake:profile.wakeTime??DEFAULT_WAKE,jobs})
}

export function useReminders(state:State,candidates:Candidate[],valid:boolean,onOpen:(id:number)=>void):Reminders|undefined{
 const [status,setStatus]=useState(read)
 const refresh=()=>setStatus(read())
 // A corrupt save temporarily displays the example profile. Do not replace
 // existing device alarms with timers from that preview.
 const payload=useMemo(()=>valid&&window.IslandReminders?snapshot(state,candidates):'',[state,candidates,valid])
 useLayoutEffect(()=>{
  if(!payload)return
  try{window.IslandReminders?.sync(payload);refresh()}
  catch{setStatus({...unavailable,error:'完工时间同步失败，请重新打开应用。'})}
 },[payload])
 const receive=useEffectEvent(()=>{
  refresh()
  // A notification might be opened after a timer edit, undo or a new
  // upgrade of the same building. Never confirm or credit anything here.
  try{
   const raw=window.IslandReminders?.consume()
   if(!raw||!valid)return
   const target=JSON.parse(raw)
   const item=state.instances.find(i=>i.id===target?.id)
   if(item?.inProgress&&item.level!=null&&item.level+1===target.to&&
      item.endsAt!=null&&item.endsAt===target.end&&item.endsAt<=Date.now())onOpen(item.id)
  }catch{/* Ignore stale or malformed notification extras. */}
 })
 useEffect(()=>{
  if(!window.IslandReminders)return
  const onEvent=()=>receive()
  window.addEventListener('island-reminders',onEvent)
  window.addEventListener('focus',refresh)
  receive()
  return ()=>{
   window.removeEventListener('island-reminders',onEvent)
   window.removeEventListener('focus',refresh)
  }
 },[])
 if(!status)return
 function run(action:Action){
  try{window.IslandReminders?.action(action);refresh()}
  catch{setStatus({...unavailable,error:'提醒设置没有保存，请重试。'})}
 }
 return {...status,run,refresh}
}

export function ReminderLink({ui,menu=false}:{ui:UI;menu?:boolean}){
 const r=ui.reminders
 if(!r)return null
 const attention=r.error||r.enabled&&!r.allowed
 const Icon=attention?WarningCircle:r.enabled?BellSimpleRinging:BellSimple
 const hint=attention?'请检查提醒设置':r.enabled?'已开启 · 建筑和研究所':'未开启 · 建筑和研究所'
 return <button type="button" className={menu?'menuRow':'link reminderLink'+(attention?' caution':r.enabled?' enabled':'')}
  aria-label={menu?'完工提醒':'完工提醒，'+(attention?'请检查设置':r.enabled?'已开启':'未开启')} title={hint} onClick={()=>ui.open({type:'reminders'})}>
  <Icon weight={r.enabled?'fill':'bold'}/>
  {menu?<><span>完工提醒<small>{hint}</small></span><CaretRight/></>:'完工提醒'}
 </button>
}

export function ReminderDialog({ui}:{ui:UI}){
 const r=ui.reminders
 const due=!!r?.nextAt&&r.nextAt<=ui.now
 useEffect(()=>{
  r?.refresh()
  if(!due)return
  // Inexact alarms can be delivered after their target. Only poll while
  // the user is viewing a pending reminder, never every countdown tick.
  const t=window.setInterval(()=>r?.refresh(),30000)
  return ()=>clearInterval(t)
 },[due,r?.nextAt])
 if(!r)return null
 const {enabled,allowed,quiet,exact,run}=r
 const active=enabled&&allowed
 const blocked=enabled&&!allowed
 const next=active&&r.nextAt&&ui.sim.candidates.find(c=>c.id===r.nextId&&c.inProgress)
 const Icon=blocked?WarningCircle:active?BellSimpleRinging:BellSimple
 return <Modal title="完工提醒" onClose={()=>ui.open(null)}>
  <div className="form reminderBody">
   <div className={'reminderStatus'+(blocked?' blocked':active?' active':'')} role="status">
    <Icon weight="duotone"/>
    <div><b>{blocked?'请允许系统通知':!active?'建筑升级和研究完成时提醒':next?'下次提醒 · '+when(r.nextAt!,ui.now):'已开启完工提醒'}</b>
     <small>{blocked?'请在系统设置中允许海岛升级助手发送通知，并打开完工提醒。':
       !active?'应用在后台时，手机也会提醒你安排下一项。':
       next?(next.kind==='research'?'研究所':'建筑')+' · '+next.label+' → '+next.to+' 级':
       '暂无待发送的提醒，记录新的计时后会自动安排。'}</small>
    </div>
   </div>
   {r.error&&<p role="alert" className="error">{r.error}</p>}
   <p className="note">提醒以这里的倒计时为准。点通知查看下一项，在游戏里核对进度后再确认。</p>
   {!enabled&&<button type="button" className="primary" onClick={()=>run('enable')}><BellSimple weight="bold"/>开启提醒</button>}
   {blocked&&<button type="button" className="primary" onClick={()=>run('enable')}>允许通知</button>}
   <div className="reminderOption">
    <label className="boostSwitch"><MoonStars weight="duotone"/>休息时段免打扰
     <input type="checkbox" aria-label="休息时段免打扰" checked={quiet} onChange={e=>run(e.currentTarget.checked?'quietOn':'quietOff')}/>
    </label>
    <p className="note">{quiet?'北京时间 '+sleepLabel(ui.state.profile)+' 到点的项目，起床时再提醒。':'休息时段也会发送通知。'}</p>
   </div>
   {active&&<div className="reminderOption">
    <div className="spread"><b><Alarm weight="duotone"/>准时提醒</b>
     {exact?<span>已允许</span>:<button type="button" className="link" onClick={()=>run('exact')}>去授权<ArrowSquareOut/></button>}
    </div>
    <p className="note">{exact?'省电或后台限制仍可能让通知延迟。':'可选。允许「闹钟和提醒」能减少通知延迟。'}</p>
   </div>}
   {enabled&&<div className="actions">
    <button type="button" className="secondary" onClick={()=>run('disable')}>关闭提醒</button>
    {active?<button type="button" className="primary" onClick={()=>run('test')}>发送测试通知</button>:
      <button type="button" className="secondary" onClick={()=>run('settings')}>系统通知设置</button>}
   </div>}
  </div>
 </Modal>
}
