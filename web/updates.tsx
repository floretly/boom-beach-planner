import {useEffect,useState} from 'react'
import {ArrowSquareOut,ArrowsClockwise,CaretRight,CheckCircle,DownloadSimple,Package,WarningCircle,X} from '@phosphor-icons/react'
import {Modal,when,type UI} from './shared'

type Action='check'|'download'|'install'|'permission'|'browser'
type UpdateBridge=Record<Action,()=>void>&{snapshot():string;auto(enabled:boolean):void}
declare global {interface Window {IslandUpdates?:UpdateBridge}}

const titles={
 idle:'检查新版本',checking:'正在检查更新',current:'已是最新版本',
 available:'发现新版本',downloading:'正在下载更新',ready:'更新已就绪',error:'检查更新失败'
}
type Snapshot={
 current:string;phase:keyof typeof titles;latest:string;notes:string;message:string
 automatic:boolean;canInstall:boolean;bytes:number;progress:number;lastCheck:number
}
export type Updates=Snapshot&{run:(action:Action|'auto',value?:boolean)=>void}
const unavailable:Snapshot={
 current:'',phase:'error',latest:'',notes:'',message:'更新服务暂时不可用。请稍后重试，离线规划仍可使用。',
 automatic:false,canInstall:false,bytes:0,progress:0,lastCheck:0
}
const text=(v:unknown)=>typeof v==='string'?v:''
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,v):0
const version=(v:unknown)=>text(v).replace(/^v/,'')
const display=(n:number)=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB'

function read():Snapshot|undefined{
 const bridge=window.IslandUpdates
 if(!bridge)return
 try{
  const s=JSON.parse(bridge.snapshot())
  if(!s||typeof s.phase!=='string'||!Object.prototype.hasOwnProperty.call(titles,s.phase)||!version(s.current))return unavailable
  return {current:version(s.current),phase:s.phase,latest:version(s.latest),notes:text(s.notes),
   message:text(s.message),automatic:s.automatic===true,canInstall:s.canInstall===true,
   bytes:number(s.bytes),progress:Math.min(100,Math.floor(number(s.progress))),lastCheck:number(s.lastCheck)}
 }catch{return unavailable}
}

// Release checks and APK operations stay in the native app. Never mix these
// transient events with saveState, the game backup format, or the undo stack.
export function useUpdates():Updates|undefined{
 const [state,setState]=useState(read)
 useEffect(()=>{
  if(!window.IslandUpdates)return
  const sync=()=>setState(read())
  window.addEventListener('island-update',sync)
  window.addEventListener('focus',sync)
  sync()
  return ()=>{
   window.removeEventListener('island-update',sync)
   window.removeEventListener('focus',sync)
  }
 },[])
 if(!state)return
 function run(action:Action|'auto',value=false){
  const bridge=window.IslandUpdates
  if(!bridge)return
  try{
   if(action==='auto')bridge.auto(value)
   else bridge[action]()
  }catch{
   setState(previous=>({...unavailable,current:previous?.current??'',automatic:previous?.automatic??false}))
  }
 }
 return {...state,run}
}

export function UpdateMenu({ui}:{ui:UI}){
 const u=ui.updates
 if(!u)return null
 const busy=u.phase==='downloading'||u.phase==='ready'||u.phase==='checking'
 const hint=u.phase==='downloading'?'下载中 '+u.progress+'%':u.phase==='ready'?'可安装 v'+u.latest:
  u.latest?'新版 v'+u.latest:u.phase==='idle'||u.phase==='error'?'':titles[u.phase]
 const open=()=>{
  ui.open({type:'updates'})
  if(!busy)u.run('check')
 }
 return <button type="button" className="menuRow updateMenu" onClick={open}>
  <ArrowsClockwise/><span>检查更新<small>{u.current?'当前 v'+u.current:'更新服务暂时不可用'}{hint?' · '+hint:''}</small></span><CaretRight/>
 </button>
}

const dismissKey='island-updates:dismissed:v1'
const day=24*60*60*1000
function dismissed(){
 try{
  const entry=JSON.parse(localStorage.getItem(dismissKey)??'null')
  return {version:text(entry?.version),at:number(entry?.at)}
 }catch{return {version:'',at:0}}
}

export function UpdateNotice({ui}:{ui:UI}){
 const u=ui.updates
 const [skip,setSkip]=useState(dismissed)
 if(!u?.latest||u.phase==='checking')return null
 if(skip.version===u.latest&&ui.now>=skip.at&&ui.now-skip.at<day)return null
 const info=u.phase==='downloading'?'正在下载 · '+u.progress+'%':u.phase==='ready'?'更新已就绪':'发现新版本'
 const hide=()=>{
  const entry={version:u.latest,at:ui.now}
  setSkip(entry)
  try{localStorage.setItem(dismissKey,JSON.stringify(entry))}catch{/* Honor snooze in memory. */}
 }
 return <aside className="updateNotice" aria-label="版本提醒">
  <button type="button" onClick={()=>ui.open({type:'updates'})}><Package weight="duotone"/>
   <b>{info} v{u.latest}</b><span>查看<CaretRight weight="bold"/></span>
  </button>
  <button type="button" aria-label="24 小时后再提醒" onClick={hide}><X weight="bold"/></button>
 </aside>
}

export function UpdateDialog({ui}:{ui:UI}){
 const u=ui.updates
 if(!u)return null
 const {phase,latest,run,canInstall}=u
 const active=!!latest&&phase!=='checking'&&phase!=='current'
 const ready=active&&phase==='ready'
 const downloading=active&&phase==='downloading'
 const waiting=phase==='checking'||downloading
 const retry=phase==='error'
 const heading=retry&&active?'发现新版本':titles[phase]
 const Icon=retry?WarningCircle:phase==='current'||ready?CheckCircle:active?DownloadSimple:ArrowsClockwise
 return <Modal title="应用更新" onClose={()=>ui.open(null)}>
  <div className="form updateBody">
   <div className={'updateStatus phase-'+phase} role="status">
    <Icon weight="duotone"/>
    <div><b>{heading}{active?' v'+latest:''}</b>
     <small>{u.current?'当前版本 v'+u.current:'请稍后重试'}{active&&u.bytes>0?' · '+display(u.bytes):''}</small>
    </div>
   </div>
   {downloading&&<div className="updateProgress"><progress aria-label="下载进度" max="100" value={u.progress}/><b>{u.progress}%</b></div>}
   {u.message&&<p role={retry?'alert':'status'} className={retry||ready||phase==='available'?'error':'note'}>{u.message}</p>}
   {active&&u.notes&&<section className="releaseNotes"><b>更新内容</b><p>{u.notes}</p></section>}
   {ready&&!canInstall&&<p className="note">请在系统设置中允许「海岛升级助手」安装此来源的应用。返回这里，再点「确认安装」。</p>}
   {active&&!downloading&&<p className="note">直接覆盖安装，保留本机进度。请勿卸载旧版。</p>}
   {!waiting&&(ready?
    <button type="button" className="primary" onClick={()=>run(canInstall?'install':'permission')}>{canInstall?'确认安装':'允许安装此来源'}</button>:
    active&&phase==='available'?<button type="button" className="primary" onClick={()=>run('download')}><DownloadSimple/>下载更新</button>:
    <button type="button" className="secondary" onClick={()=>run('check')}><ArrowsClockwise/>{retry?'重新检查':'检查更新'}</button>)}
   <div className="updatePrefs">
    <label className="boostSwitch">自动检查更新<input type="checkbox" checked={u.automatic} onChange={e=>run('auto',e.currentTarget.checked)}/></label>
    <p className="note">打开或返回应用时，每 6 小时自动检查一次，失败后 15 分钟可自动重试。仅向 GitHub 查询版本，不上传存档。</p>
   </div>
   <div className="updateBottom">
    <span>{u.lastCheck?'上次检查 '+when(u.lastCheck,ui.now):''}</span>
    <button type="button" className="link" onClick={()=>run('browser')}>GitHub 发布页<ArrowSquareOut/></button>
   </div>
  </div>
 </Modal>
}
