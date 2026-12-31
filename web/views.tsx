import {useMemo,useState,Fragment} from 'react'
import {ArrowRight,CaretDown,CaretRight,CheckCircle,Clock,ClockCountdown,Flask,Hammer,HardHat,Lightning,MagnifyingGlass,PencilSimple,Plus,SlidersHorizontal,Star,Timer,TrendUp,CastleTurret,Stack} from '@phosphor-icons/react'
import {type Step,isDue} from './engine'
import {Art,Levels,Xp,Station,Empty,armory,when,duration,clock,hm,modes,getNext,approximation,type UI,getDef,Modal,canStartStep} from './shared'
import {ClockCounterClockwise,Check,WarningCircle,ArrowCounterClockwise,MoonStars} from '@phosphor-icons/react'
import {undoCompletion} from './rollback'
import {availableAt,sleepLabel,effectiveRate,nextRest} from './sleep'
import {BoostBar} from './boostPlanner'
import {QueueBudget,TicketAdvice} from './queueBoost'
import {projectQueue,queueKey} from './queuePlan'
import {emptyWallet} from './boostWallet'
import {HOUR} from './boost'
import {ResourceCost} from './ResourceCost'
import {BUILDINGS} from './catalog'
import {ReminderLink} from './reminders'

function ProfileHero({state,open,now,sim}:UI){
 const p=state.profile, pending=state.instances.some(i=>isDue(i,now))
 return <section className="hero">
  <div className="identity"><h1>{p.name}</h1><span className="lvl"><Star weight="fill"/>Lv.{p.playerLevel}</span>
  <button className="heroEdit" title="编辑玩家档案" aria-label="编辑玩家档案" onClick={()=>open({type:'profile'})}><PencilSimple weight="bold"/></button></div>
  <div className="heroStats">
   <span><CastleTurret weight="fill"/>司令部 <b>{p.hqLevel}</b> 级</span>
   <span><Flask weight="fill"/>研究所 <b>{armory(state)??'—'}</b> 级</span>
   <span><HardHat weight="fill"/>工人 <b>{p.builders}</b> 名</span>
  </div>
  <button className="xpEdit" onClick={()=>open({type:'xp'})}><TrendUp weight="bold"/>
   {p.xpToNext?<><span>距 {p.playerLevel+1} 级还差 <strong>{p.xpToNext}</strong> 经验</span><span>{pending?'待核对完工进度':sim.levelUpAt?'预计'+when(sim.levelUpAt,now)+' 升级':'当前队列经验不足'}</span></>:<span>填写剩余经验，预估升级时间</span>}
   <CaretRight weight="bold"/>
  </button>
 </section>
}

function useTicketTrial(ui:UI,enabled:boolean){
 const {state,sim,now}=ui
 return useMemo(()=>enabled&&!state.wallet
    ?projectQueue(state,now,{...emptyWallet(),tickets:100},Math.floor(now/60000)*60000+48*HOUR)
    :undefined,[enabled,state,sim])
}

function Running({s,ui}:{s:Step;ui:UI}){
 const {state,now,open}=ui
 const inst=state.instances.find(i=>i.id===s.id)!
 const unknown=inst.endsAt==null
 const remaining=Math.max(0,(inst.endsAt??s.finishAt)-now)
 const due=isDue(inst,now)
 const hasNext=ui.sim.steps.some(t=>!t.inProgress&&t.worker===s.worker&&t.kind===s.kind)
 const full=inst.startedAt!=null && inst.startedAt<s.finishAt?Math.max(s.minutes*60000,s.finishAt-inst.startedAt):s.minutes*60000
 const fraction=Math.max(0,Math.min(100,100*(1-remaining/Math.max(1,full))))
 return <article className={'activity panel running '+(s.kind==='research'?'lab ':'')+(due?'needsCheck':'')}>
  <button className="activityBody" onClick={()=>open({type:'timer',id:s.id})} aria-label={s.label+'，调整时间或完成'}>
  <span className="spread cap"><Station s={s}/><span className="subtleEdit"><PencilSimple size={15} weight="bold"/>{due?'还没好，改时间':'调整时间'}</span></span>
  <span className="subject"><Art k={s.key} level={s.to} size={76}/><span className="subjectInfo"><b>{s.name}</b><Levels c={s}/></span><Xp xp={s.xp}/></span>
  <span className="timerline spread"><span className="count nums">{due?<WarningCircle size={20} weight="fill"/>:<ClockCountdown size={20} weight="bold"/>}{due?'待确认':unknown?'待校准':clock(remaining)}</span><span className="finishTime">{unknown?'按全程预估':(due?'原预计 ':s.estimated?'约 ':'预计 ')+when(inst.endsAt!,now)}</span></span>
  <span className="track"><span style={{width:(unknown?0:fraction)+'%'}}/></span>
  <ResourceCost item={s}/>
  {!unknown&&s.readyAt>s.finishAt&&<span className="nightHint"><MoonStars weight="fill"/>{ui.queue?.jobs.get(queueKey(s))?.tickets?'不用券，':''}{when(s.readyAt,now)} 可接下一项</span>}
  </button>
  {s.kind==='building'&&!due&&<TicketAdvice ui={ui} s={s} trial={!state.wallet} card/>}
  <div className="quickActions">
   <button onClick={()=>open({type:'finish',id:s.id})}><Check weight="bold"/>标记完成</button>
   {hasNext&&<button className="nextBtn" onClick={()=>open({type:'continue',id:s.id})}>{s.kind==='research'?'研究下一项':'升级下一个'}<ArrowRight weight="bold"/></button>}
  </div>
 </article>
}
function FreeCard({next,lab,n,ui}:{next?:Step;lab:boolean;n:number;ui:UI}){
 const allowed=next&&next.startAt<=ui.now+100&&canStartStep(ui,next)
 return <button className={'activity vacant panel '+(lab?'lab':'')} onClick={()=>allowed?ui.open({type:'start',id:next!.id}):next?ui.open({type:'step',step:next}):ui.goto('roster')}>
  <span className="spread cap"><span className={'station '+(lab?'green':'')}>{lab?<Flask weight="fill"/>:<Hammer weight="fill"/>}{lab?'研究所':'建筑工人 '+n}</span><span className="available"><CheckCircle weight="fill"/>空闲</span></span>
  {next?<span className="subject"><Art k={next.key} level={next.to} size={76}/><span className="subjectInfo"><b>{next.name}</b><Levels c={next}/></span><Xp xp={next.xp}/></span>:<span className="freeText">暂时没有可升级的项目</span>}
  {next&&<ResourceCost item={next}/>}
  <span className="vacantCta">{allowed?'开始'+(lab?'研究':'升级'):next?when(next.startAt,ui.now)+' 开始 · 查看详情':'查看等级管理'}<ArrowRight weight="bold"/></span>
 </button>
}

export function History({state,sim,open,now,change}:UI){
 const list=state.history??[]
 const [selection,select]=useState<number|null>(null)
 const selected=selection==null?null:list[selection]
 const label=(id:number)=>sim.candidates.find(c=>c.id===id)?.label??'该项目'
 if(selected){
   const result=undoCompletion(state,selected)
   const back=()=>select(null)
   if('error' in result)return <Modal title="先核对后续进度" onClose={()=>open(null)}>
    <div className="form">
     <p className="plainText">{result.error}</p>
     <div className="actions"><button className="secondary" onClick={back}>返回记录</button>
      {result.dependency!=null?<button className="primary" onClick={()=>select(result.dependency!)}>查看后续记录</button>:<button className="primary" onClick={()=>open(null)}>关闭</button>}
     </div>
    </div></Modal>
   const {state:previous,restored,cancel,keptManualXp,legacy}=result
   const playerChanged=previous.profile.playerLevel!==state.profile.playerLevel
   const xpChanged=previous.profile.xpToNext!==state.profile.xpToNext
   const lab=restored.buildingKey.startsWith('r_')
   const timer=restored.endsAt==null?'待校准':isDue(restored,now)?'原计时已到，待确认':(restored.estimated?'约 ':'')+when(restored.endsAt,now)
   return <Modal title="撤销这次完成？" onClose={()=>open(null)}>
    <div className="form rollback">
     <div className="taskSummary"><Art k={restored.buildingKey} level={restored.level} size={54}/><span className="subjectInfo"><b>{label(selected.id)}</b><small>恢复至 Lv.{restored.level} · {lab?'研究所':'建筑工人 '+restored.worker}</small></span></div>
     <div className="kv">
      <div><span>恢复原计时</span><b>{timer}</b></div>
      {cancel&&<div><span>取消接续计时</span><b>{label(cancel.id)} · Lv.{cancel.level} → {(cancel.level??0)+1}</b></div>}
      {playerChanged&&<div><span>玩家等级</span><b>Lv.{state.profile.playerLevel} → Lv.{previous.profile.playerLevel}</b></div>}
      {xpChanged&&<div><span>距下一级</span><b>{previous.profile.xpToNext==null?'未填写':previous.profile.xpToNext+' 经验'}</b></div>}
     </div>
     {legacy?<p className="pendingNotice">旧版没有保存原计时和经验差值。撤销后请点卡片补填剩余时间，并核对玩家等级和经验。</p>:keptManualXp?<p className="pendingNotice">玩家等级或剩余经验在完工后另行修改过，将保留当前填写的数值。</p>:null}
     <p className="note">这条完成记录会移除。其他工位的进度保持不变。撤销仅影响网页存档。</p>
     {cancel&&state.wallet?.history.some(h=>h.id===cancel.id&&h.startedAt===cancel.startedAt&&h.level===cancel.level)&&<p className="pendingNotice">接续项目用过加速，撤销完工只取消接续计时，不会退还已用资源。如需更正用量，请先到「加速记录」里撤销。</p>}
     <div className="actions"><button className="secondary" onClick={back}>返回记录</button><button className="primary" onClick={()=>change(previous,'已撤销，'+label(selected.id)+'恢复至 '+restored.level+' 级')}><ArrowCounterClockwise weight="bold"/>确认撤销</button></div>
    </div>
   </Modal>
 }
 return <Modal title="完成记录" onClose={()=>open(null)}><div className="form">
  <p className="note">保留最近 20 条完成记录。撤销前可以查看将恢复的等级和计时。</p>
  {list.length?list.map((h,n)=>{
    const item=sim.candidates.find(c=>c.id===h.id)
    if(!item)return null
    return <div className="logLine" key={n}>
     <Art k={item.key} level={h.level} size={42}/><span className="logInfo"><strong>{item.label}</strong><span className="logLevel">Lv.{h.level-1} → {h.level}<Xp xp={h.xp}/></span><small>{when(h.at,now,true)} 已确认</small></span>
     <button type="button" className="undoAction" onClick={()=>select(n)}><ArrowCounterClockwise weight="bold"/>撤销</button>
    </div>
  }):<Empty text="还没有确认过完工。游戏里升级完成后，点卡片上的「标记完成」。"/>}
 </div></Modal>
}

function PendingNotice({ui}:{ui:UI}){
 const count=ui.state.instances.filter(i=>isDue(i,ui.now)).length
 const at=availableAt(ui.state.profile,ui.now)
 return count?<div role="status" className="pendingNotice"><WarningCircle weight="fill"/><span><b>{count} 项待确认。</b>请核对游戏进度，确认后才会更新等级和经验。后续排期按{at>ui.now?when(at,ui.now):'现在'}确认估算。</span></div>:null
}

function RestBand({ui}:{ui:UI}){
 const p=ui.state.profile
 if(p.mode!=='sleep')return null
 const wake=availableAt(p,ui.now)
 const rest=nextRest(p,ui.now,ui.sim.steps)
 let message=wake>ui.now?'休息中，预计'+when(wake,ui.now)+' 接下一项':'睡前优先安排长任务，休息期间完工的项目等起床后再接续'
 if(rest){
   const first=rest.waiting[0]
   const idle=duration(Math.max(1,Math.round(rest.idle/60000)))
   message=!first?'预计所有工人和研究所都能持续工作到起床':
    rest.waiting.length===1?(first.kind==='research'?'研究所':'工人 '+first.worker)+' 预计 '+hm(first.finishAt)+' 完工，'+hm(rest.end)+' 接续，空闲约 '+idle:
    '本次休息期间，'+rest.waiting.length+' 个工位预计合计空闲 '+idle
 }
 return <button className="restBand" onClick={()=>ui.open({type:'strategy'})}>
  <MoonStars weight="fill"/><b className="nums">{sleepLabel(p)} 休息</b>
  <span>{message}</span>
  <strong>调整作息<CaretRight weight="bold"/></strong>
 </button>
}

export function Home(ui:UI){
 const {sim,now,state,open,goto}=ui
 const active=sim.steps.filter(s=>s.inProgress)
 const trial=useTicketTrial(ui,active.some(s=>s.kind==='building'&&s.finishAt>now))
 const cardUI=trial?{...ui,queue:trial}:ui
 const next=getNext(sim.steps)
 const count=state.profile.builders+1
 return <div className="reveal">
  <ProfileHero {...ui}/>
  <BoostBar ui={ui}/>
  <div className="sectionTop"><div className="heading"><h2>进行中</h2><span className="counter nums">{active.length} / {count}</span></div><div className="historyNav"><div className="local"><Clock size={16}/>北京时间 <span className="nums">{hm(now)}:{String(new Date(now).getSeconds()).padStart(2,'0')}</span></div><ReminderLink ui={ui}/><button className="link" onClick={()=>open({type:'history'})}><ClockCounterClockwise weight="bold"/>完成记录</button></div></div>
  <PendingNotice ui={ui}/>
  <section className={'slots count'+count} aria-label="升级与研究进度">
    {Array.from({length:count},(_,i)=>{
      const lab=i===count-1,n=lab?1:i+1
      const match=(s:Step)=>s.worker===n&&s.kind===(lab?'research':'building')
      const s=active.find(match)
      return s?<Running s={s} key={s.id} ui={cardUI}/>:<FreeCard key={'free'+i} ui={ui} lab={lab} n={n} next={next.find(match)}/>
    })}
  </section>
  <div className="sectionTop"><div className="heading"><h2>下一步推荐</h2><button className="modeLink" onClick={()=>open({type:'strategy'})}>{state.profile.mode==='sleep'?<MoonStars weight="fill"/>:<Lightning weight="fill"/>}{modes[state.profile.mode]}<CaretDown weight="bold"/></button></div>
   <button className="link" onClick={()=>goto('queue')}>完整队列 <ArrowRight weight="bold"/></button></div>
  <RestBand ui={ui}/>
  <StepList rows={next} ui={ui}/>
 </div>
}

function StepList({rows,ui,detail=false,trial=false}:{rows:Step[];ui:UI;detail?:boolean;trial?:boolean}){
 const {now,open,state}=ui
 return <section className={'panel sheetList '+(detail?'extended':'')} aria-label={detail?'升级队列':'下一步推荐'}>
  {rows.length?<><div className="listRow listHead">
   <span>升级项目</span><span>执行位置</span><span>预计开始</span><span>{detail?ui.queue?.jobs.size?'预计完成（含加速）':'预计完成':'升级耗时'}</span>
   <span>获得经验</span><span>{detail?'累计经验':state.profile.mode==='sleep'?'有效经验 / 小时':'经验 / 小时'}</span><span/>
  </div>
  {rows.map(s=>{
   const inst=state.instances.find(i=>i.id===s.id)
   const due=!!(s.inProgress&&inst&&isDue(inst,now))
   const gap=s.readyAt-s.finishAt
   const ready=!s.inProgress&&s.startAt<=now&&canStartStep(ui,s)&&getNext(ui.sim.steps).includes(s)
   const waiting=!s.inProgress&&!ready&&s.startAt<=now
   const time=s.inProgress?(due?'待确认':'进行中'):ready?'现在':waiting?'上一项确认后':when(s.startAt,now)
   const smoke=approximation(state,s.key,s.to)
   const segment=ui.sim.steps.filter(x=>x.inProgress&&x.estimated&&s.kind===x.kind)
   const approx=!due&&!waiting&&!ready&&segment.length>0&&(!s.inProgress||s.estimated)
   const advice=detail&&ui.queue?.jobs.get(queueKey(s))
   return <Fragment key={queueKey(s)}><button className={'listRow entry '+(s.levelUpHere?'milestone ':'')+(advice?'withBoost':'')} onClick={()=>s.inProgress?open({type:'timer',id:s.id}):open({type:'step',step:s,projected:!!ui.queue?.joint||detail&&!!ui.queue?.jobs.size,trial})}>
     <span className="itemName"><Art k={s.key} level={s.to} size={46}/><span><strong>{s.label}</strong><Levels c={s}/>
       {detail&&<small className="mobileSlot">{s.kind==='research'?'研究所':'工人 '+s.worker} · +{s.xp} 经验</small>}
     </span></span>
    <span className="where"><Station s={s}/></span>
    <span className={'starts nums '+(ready?'ready':due||waiting?'warningText':'')}>{approx&&!s.inProgress?'约 ':''}{time}{s.levelUpHere&&<small>{due?'确认后':'预计'}升至 {state.profile.playerLevel+1} 级</small>}</span>
    <span className={'length nums '+(due?'past':'')}>{detail?(due?'原预计 '+when(inst!.endsAt!,now):(approx?'约 ':'')+when(s.finishAt,now)):duration(s.minutes)}
     {gap>0&&<small className="restDelay">{hm(s.readyAt)} 接续{!due&&' · 空闲'+duration(Math.max(1,Math.round(gap/60000)))}</small>}</span>
    <span className="reward">{smoke?'约 ':''}<Xp xp={s.xp}/></span>
    <span className="ratio nums">{detail?s.cumXp:<>{effectiveRate(s).toFixed(1)}<small> 经验/小时</small></>}</span>
    <span className="rowAction">{ready?<span className="actionText">开始</span>:<CaretRight size={17} weight="bold"/>}</span>
     <ResourceCost item={s}/>
   </button>
   {detail&&<TicketAdvice s={s} ui={ui} trial={trial}/>}
   </Fragment>
  })}</>:<Empty text="暂时没有符合条件的项目，可到等级管理核对。"/>}
 </section>
}

const tracks=['全部','建筑','研究所']
export function Queue(ui:UI){
 const [filter,set]=useState(0)
 const [peek,preview]=useState(false)
 const {state,now,open}=ui,p=state.profile
 const trial=peek&&!state.wallet
 const draft=useTicketTrial(ui,trial)
 const queue=ui.queue??draft
 const sim=queue?.jobs.size||queue?.joint?{...ui.sim,steps:queue.steps,levelUpAt:queue.levelUpAt}:ui.sim
 const projected={...ui,queue,sim}
 const showing=filter===3&&!queue?.jobs.size?0:filter
 const rows=sim.steps.filter(s=>showing===3?queue?.jobs.has(queueKey(s)):!showing||s.kind===(showing===1?'building':'research'))
 const totals=showing===3?sim.steps:rows
 const xp=totals.reduce((sum,s)=>sum+s.xp,0)
 const last=totals.reduce((max,s)=>Math.max(max,s.readyAt),now)
 const target=queue?.jobs.size||queue?.joint?queue:undefined
 const earning=target?.best.jobs.filter(j=>showing===1?j.step.kind==='building':showing===2?j.step.kind==='research':true)
 return <div className="reveal subview">
  <div className="sectionTop"><h1>升级队列</h1><button className="secondary" onClick={()=>open({type:'strategy'})}><SlidersHorizontal weight="bold"/>{modes[p.mode]}</button></div>
  <PendingNotice ui={ui}/>
  <section className="queueStats panel">
   <div><span><Stack/>{target?'截止前可完成':'队列项目'}</span><b>{earning?.length??totals.length} 项</b></div>
   <div><span><Timer/>{target?'规划截止时间':'预计总耗时'}</span><b>{target?when(target.until,now):duration((last-now)/60000)}</b></div>
   <div><span><Star/>{target?'截止前预计经验':'预计总经验'}</span><b>+{earning?.reduce((n,j)=>n+j.step.xp,0)??xp}</b></div>
   <button onClick={()=>open({type:'xp'})}><span><TrendUp/>升至 {p.playerLevel+1} 级</span><b>{!p.xpToNext?'填写剩余经验':state.instances.some(i=>isDue(i,now))?'待核对完工进度':sim.levelUpAt?when(sim.levelUpAt,now):'队列内经验不足'}<CaretRight size={15}/></b></button>
  </section>
  <QueueBudget ui={projected} trial={trial} onPreview={()=>{preview(!trial);set(0)}}/>
  <div className="toolbar queueTools"><div className="segmented">{tracks.map((t,i)=><button key={t} className={showing===i?'on':''} onClick={()=>set(i)}>{t}</button>)}
    {!!queue?.jobs.size&&<button className={'ticketFilter '+(showing===3?'on':'')} aria-pressed={showing===3} onClick={()=>set(showing===3?0:3)}>{queue.best.diamonds?'只看加速':'只看用券'} {queue.jobs.size}</button>}
  </div><span className="note">{queue?.jobs.size?'请先在游戏里加速，再点对应建筑下的确认按钮':'按开始时间排序，建筑与研究的累计经验分开统计'}</span></div>
  <RestBand ui={projected}/>
  <StepList rows={rows} ui={projected} detail trial={trial}/>
  <p className="note sectionNote">{target?'截止时间后的项目也会显示，顶部只统计截止前可确认的经验。':''}{p.mode==='sleep'?'休息期间完工的项目按起床时间估算经验。':'队列按工人和研究所空闲后立即开工预估。'}请先在游戏内操作，再到这里确认下一项。</p>
 </div>
}
// Legacy labels are searchable, but never used for display or stored in backups.
const searchAliases:Record<string,string>={
 cannon:'小加农炮',critter:'小动物发射器',ironmine:'铁矿',
 engraver:'铭刻工坊',prototroop:'原型部队工坊',
 r_rifleman:'步枪兵',r_heavy:'重机枪兵',r_zooka:'祖卡',r_warrior:'野人',
 r_grenadier:'掷弹兵',r_scorcher:'烧焦者',r_laserranger:'激光兵',
 r_cryoneer:'冷冻兵 冰妹',r_bombardier:'炸弹兵',r_mech:'机甲兵 战争机甲',
 r_artillery:'炮弹',r_flare:'照明弹',r_medkit:'急救包 医疗包',
 r_barrage:'导弹齐射',r_critters:'小动物',r_boommine:'巨型地雷'
}
// A full name, optionally followed by an instance number, should select
// only its own building type. Partial searches still find related names.
const buildingKeysByName=new Map(BUILDINGS.map(b=>[b.name,b.key]))
for(const {key} of BUILDINGS)if(searchAliases[key])buildingKeysByName.set(searchAliases[key],key)
export function Roster(ui:UI){
 const [tab,setTab]=useState(0),[filter,setFilter]=useState('全部状态'),[query,setQuery]=useState(''),[sort,setSort]=useState('默认顺序')
 const {sim,open,state}=ui
 const all=sim.candidates
 const count=all.filter(c=>c.from==null).length
 const term=query.trim().toLowerCase()
 const named=term.match(/^([^#＃]+?)(?:\s*[#＃]\s*(\d+))?$/)
 const building=named&&buildingKeysByName.get(named[1])
 function matches(key:string,label:string){
   if(!term)return true
   if(building)return key===building&&(!named?.[2]||label.endsWith(' #'+named[2]))
   const cat=getDef(key)?.cat
   return label.toLowerCase().includes(term)||cat?.includes(term)||
     searchAliases[key]?.includes(term)||(cat==='战舰能力'&&'战舰技能 炮舰武器'.includes(term))
 }
 const sorted=all.filter(c=>(tab===0||c.kind===(tab===1?'building':'research'))&&
    (filter==='全部状态'||(filter==='可升级'?c.eligible:filter==='进行中'?c.inProgress:filter==='未录入'?c.from===null:!c.eligible&&!c.inProgress&&c.from!=null))&&
    matches(c.key,c.label))
 if(sort==='经验效率')sorted.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.xph-a.xph)
 if(sort==='等级从低到高')sorted.sort((a,b)=>(a.from??-1)-(b.from??-1))
 return <div className="reveal subview">
  <div className="sectionTop"><div className="heading"><h1>等级管理</h1><span className="counter">{all.length-count} / {all.length}</span></div><button className="primary" onClick={()=>open({type:'add'})}><Plus weight="bold"/>添加建筑</button></div>
  {count>0&&<button className="missing" onClick={()=>{setTab(0);setFilter('未录入');setQuery('')}}><PencilSimple weight="bold"/>{count===1?all.find(c=>c.from==null)?.name+'尚未录入等级':count+' 项尚未录入等级'}<CaretRight/></button>}
  <div className="toolbar filters"><div className="segmented">{tracks.map((t,i)=><button key={t} onClick={()=>setTab(i)} className={tab===i?'on':''}>{t}</button>)}</div>
   <label className="search"><MagnifyingGlass/><input type="search" aria-label="搜索名称或类别" placeholder="搜索名称或类别" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   <select aria-label="状态筛选" value={filter} onChange={e=>setFilter(e.target.value)}>{['全部状态','可升级','进行中','未录入','受限或满级'].map(k=><option key={k}>{k}</option>)}</select>
   <select aria-label="排序" value={sort} onChange={e=>setSort(e.target.value)}>{['默认顺序','经验效率','等级从低到高'].map(k=><option key={k}>{k}</option>)}</select>
  </div>
  <div className="panel roster">
   {sorted.length?sorted.map(c=><button key={c.id} className="rosterItem" onClick={()=>open({type:c.inProgress?'timer':'edit',id:c.id})}>
    <Art k={c.key} level={c.from} size={48}/><span className="rosterName"><strong>{c.label}</strong><small className={c.inProgress?'blueText':c.from==null?'warningText':''}>{c.reason||((approximation(state,c.key,c.to)?'约 ':'')+c.xph.toFixed(1)+' 经验/小时')}</small></span>
    <span className="itemLevel nums">{c.from==null?'—':'Lv.'+c.from}</span><PencilSimple size={16}/>
   </button>):<Empty text="没有匹配的项目，试试其他关键词或筛选条件。"/>}
  </div><p className="note sectionNote">共 {sorted.length} 项 · 同类建筑按编号区分，点选可修正等级或升级数据。</p>
 </div>
}

