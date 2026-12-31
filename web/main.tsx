import {useState,useEffect,useRef,useMemo} from 'react'
import {createRoot} from 'react-dom/client'
import {Anchor,CheckCircle,Warning,GearSix,House,Stack,Rows} from '@phosphor-icons/react'
import {plan,isDue,type State} from './engine'
import {type View,type UI,type Sheet} from './shared'
import {readSave,saveState,STORAGE_KEY,parseBackup} from './storage'
import {Home,Queue,Roster,History} from './views'
import {Preferences} from './preferences'
import {BoostRecord,BoostLog} from './boostRecord'
import {BoostPlanner} from './boostPlanner'
import {projectQueue} from './queuePlan'
import {HOUR,type Quotes} from './boost'
import {PlanInfo,Timing,Edit,Add} from './tasks'
import {useUpdates,UpdateDialog,UpdateNotice} from './updates'
import {useReminders,ReminderDialog} from './reminders'

function Layer({ui,sheet}:{ui:UI;sheet:Sheet}){
 if(sheet.type==='reminders')return <ReminderDialog ui={ui}/>
 if(sheet.type==='updates')return <UpdateDialog ui={ui}/>
 if(sheet.type==='boost')return <BoostPlanner ui={ui}/>
 if(sheet.type==='boostLog')return <BoostLog ui={ui}/>
 if(sheet.type==='recordBoost')return <BoostRecord ui={ui} id={sheet.id} tickets={sheet.tickets} diamonds={sheet.diamonds}/>
 if(sheet.type==='step')return <PlanInfo ui={ui} s={sheet.step} projected={sheet.projected} trial={sheet.trial}/>
 if(sheet.type==='history')return <History {...ui}/>
 if(sheet.type==='add')return <Add ui={ui}/>
 if('id' in sheet){
   const c=ui.sim.candidates.find(i=>i.id===sheet.id)
   if(!c)return null
   if(sheet.type==='edit')return <Edit ui={ui} c={c}/>
   return <Timing ui={ui} c={c} start={sheet.type==='start'} confirmFirst={sheet.type==='finish'||sheet.type==='continue'} combined={sheet.type==='continue'}/>
 }
 return <Preferences ui={ui} sheet={sheet}/>
}
const tabs=[['home','升级概览',House],['queue','升级队列',Rows],['roster','等级管理',Stack]] as const
const boot=readSave()
const initial=boot.state
function App(){
 const updates=useUpdates()
 const [state,setState]=useState(initial)
 const [now,setNow]=useState(()=>Date.now())
 const [view,setView]=useState<View>('home')
 const [sheet,open]=useState<Sheet|null>(null)
 const [msg,notify]=useState('')
 const [undo,remember]=useState<State|null>(null)
 const [problem,report]=useState(boot.error)
 const [quotes,setQuotes]=useState<Quotes>({})
 const protect=useRef(Boolean(boot.error?.includes('无法读取')))
 const dueCount=state.instances.filter(i=>isDue(i,now)).length
 const actual=useMemo(()=>plan(state,now),[state,Math.floor(now/60000),dueCount])
 const queue=useMemo(()=>{
   const w=state.wallet
   if(!w||state.profile.mode!=='sleep'&&w.tickets===w.reserve&&(!w.useDiamonds||!Object.keys(quotes).length))return
   const until=w.until&&w.until>now?w.until:Math.floor(now/60000)*60000+48*HOUR
   return projectQueue(state,now,w,until,quotes)
 },[state,actual,quotes])
 // Use the same recommended successors for the overview and handover. The
 // live cards still show the real timers until the player confirms a spend.
 const sim=useMemo(()=>queue?.joint?{...actual,levelUpAt:queue.levelUpAt,
   steps:queue.steps.map(s=>s.inProgress?actual.steps.find(x=>x.inProgress&&x.id===s.id)??s:s)}:actual,[queue,actual])
 function goto(v:View){setView(v);open(null);window.scrollTo({top:0})}
 const reminders=useReminders(state,actual.candidates,!protect.current,id=>{
   const current=sim.steps.find(s=>s.id===id&&s.inProgress)
   if(!current)return
   const next=sim.steps.some(s=>!s.inProgress&&s.kind===current.kind&&s.worker===current.worker)
   setNow(Date.now())
   goto('home')
   open({type:next?'continue':'finish',id})
 })
 function persist(s:State){
   if(protect.current)return
   report(saveState(s)?null:'进度暂时无法保存，关闭前请到设置中导出备份。')
 }
 function update(s:State,message:string,prices?:Quotes){
   if(sheet?.type==='restore')protect.current=false
   // Only reuse live quotes for an unchanged timer in this open page.
   if(prices)setQuotes(prices)
   else if(sheet?.type==='restore'||!s.wallet?.useDiamonds)setQuotes({})
   else if(Object.keys(quotes).length)setQuotes(Object.fromEntries(Object.entries(quotes).filter(([id])=>{
     const a=state.instances.find(x=>x.id===+id), b=s.instances.find(x=>x.id===+id)
     return a?.inProgress&&b?.inProgress&&a.level===b.level&&a.endsAt===b.endsAt&&a.startedAt===b.startedAt
   })))
   const at=Date.now()
   setNow(at);setState(s);persist(s);open(null);notify(message)
   remember(state)
 }
 useEffect(()=>{
   if(!boot.error)persist(initial)
   const tick=()=>setNow(Date.now())
   const refresh=(e:StorageEvent)=>{
     if(e.key!==STORAGE_KEY||!e.newValue)return
     try{const value=parseBackup(e.newValue);setState(value);setQuotes({});open(null);tick();remember(null);notify('已同步其他页面的修改')}catch{}
   }
   const t=setInterval(tick,1000)
   document.addEventListener('visibilitychange',tick);window.addEventListener('focus',tick);window.addEventListener('storage',refresh)
   return ()=>{clearInterval(t);document.removeEventListener('visibilitychange',tick);window.removeEventListener('focus',tick);window.removeEventListener('storage',refresh)}
 },[])
 useEffect(()=>{if(!msg)return;const t=setTimeout(()=>{notify('');remember(null)},7000);return ()=>clearTimeout(t)},[msg,undo])
 const ui:UI={state,now,sim,open,goto,notify,change:update,queue,quotes,updates,reminders}
 return <>
  <header className="top"><div className="wrap topInner">
   <button className="brand" onClick={()=>goto('home')}><span className="brandIcon"><Anchor size={25} weight="bold"/></span>海岛升级助手</button>
   <nav>{tabs.map(([key,name,Icon])=><button key={key} aria-current={view===key?'page':undefined} onClick={()=>goto(key)}><Icon weight={view===key?'fill':'regular'}/>{name}</button>)}</nav>
   <div className="tools"><button className={'saveStatus'+(problem?' issue':'')} title="存档与备份" onClick={()=>open({type:'settings'})}>{problem?<Warning weight="fill"/>:<CheckCircle weight="fill"/>}{problem?'未保存':'已保存到本机'}</button>
   <button className="icon gear" title="设置" aria-label="设置" onClick={()=>open({type:'settings'})}><GearSix weight="bold"/></button></div>
  </div></header>
  <main className="wrap">
   {problem&&<button className="notice" onClick={()=>open({type:'settings'})}>{problem}</button>}
   {view==='home'&&updates&&<UpdateNotice ui={ui}/>}
   {view==='home'?<Home {...ui}/>:view==='queue'?<Queue {...ui}/>:<Roster {...ui}/>}
   <footer>海岛奇兵 · 升级规划 <i/> {window.IslandBackup?'进度仅保存在本机':'进度仅保存在此浏览器'} <button onClick={()=>open({type:'settings'})}>备份与恢复</button>
    <span className="fanNotice">本工具为非官方玩家攻略，未获 Supercell 认可。建筑及研究配图来自 Beachapedia，版权归 Supercell 所有。<br/>玩家内容政策见 supercell.com/en/fan-content-policy/</span>
   </footer>
  </main>
  {sheet&&<Layer ui={ui} sheet={sheet} key={'id' in sheet?sheet.type+':'+sheet.id:sheet.type}/>}
  {msg&&!sheet&&<div className={'toast'+(view==='queue'?' queueToast':'')} role="status"><CheckCircle weight="fill"/><span>{msg}</span>{undo&&<button onClick={()=>{update(undo,'已撤销');remember(null)}}>撤销</button>}</div>}
 </>
}
createRoot(document.getElementById('root')!).render(<App/>)

