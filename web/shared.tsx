import React, {useEffect,useRef} from 'react'
import {Anchor,HouseLine,Flask,Hammer,Star,Coins,Binoculars,Shield,FirstAid,Warehouse,Lightning,Flag,ArrowRight,X,Atom,Package,Toolbox,Truck,Target,Boat,Fire,RocketLaunch,TreePalm,Medal,UsersThree,CastleTurret} from '@phosphor-icons/react'
import {BUILDING_MAP,RESEARCH_MAP} from './catalog'
import {buildingImage} from './buildingArt'
import type {Candidate,Step,State} from './engine'

export const modes = {sleep:'作息优先',xp:'经验优先', balanced:'均衡发展', offline:'离线匹配'}
export const modeCopy = {sleep:'按北京时间滚动比较未来 48 小时的建筑与研究方案，睡眠期间只计时，起床后再接下一项。',xp:'按每小时获得的经验从高到低安排，不考虑睡眠时间。',balanced:'兼顾经验效率与建筑、兵种的实用性。',offline:'优先安排能在离线时段内完成、经验更高的项目。'}
export const pad=(v:number)=>String(v).padStart(2,'0')
export const DAY=86400000
export function dateAt(n:number){return new Date(n+28800000)}
export const hm=(n:number)=>pad(dateAt(n).getUTCHours())+':'+pad(dateAt(n).getUTCMinutes())
export function when(ts:number, now:number,full=false){
 const d=dateAt(ts), shift=Math.floor((ts+28800000)/DAY)-Math.floor((now+28800000)/DAY)
 let date = !full && shift===0?'今天':!full && shift===1?'明天': (d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日'
 return date+' '+hm(ts)
}
export function duration(t:number){
 if (t<1) return Math.round(t*60)+'秒'
 if (t<60 && !Number.isInteger(t)) return Math.floor(t)+'分'+Math.floor(t*60%60)+'秒'
 const m=Math.round(t)
 return [m>=1440?Math.floor(m/1440)+'天':'',m%1440>=60?Math.floor(m%1440/60)+'小时':'',m%60?m%60+'分':''].filter(Boolean).join('')
}
export function clock(ms:number){
 const s=Math.max(0,Math.ceil(ms/1000))
 return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(pad).join(':')
}
export const getDef=(key:string)=> BUILDING_MAP.get(key)??RESEARCH_MAP.get(key)!
export const research=(key:string)=>RESEARCH_MAP.has(key)
export const armory=(s:State)=>s.instances.find(i=>i.buildingKey==='armory')?.level
export function slot(s:Step){return s.kind==='research'?'研究所':'建筑工人 '+s.worker}
export const isFree=(state:State,c:Candidate)=>state.instances.filter(i=>i.inProgress && research(i.buildingKey)===(c.kind==='research')).length<(c.kind==='research'?1:state.profile.builders)
export function getNext(steps:Step[]){
 const seen=new Set<string>()
 return steps.filter(s=>{
  if(s.inProgress||seen.has(slot(s)))return false
  seen.add(slot(s)); return true
 })
}
const art:Record<string, number>={r_cryoneer:2,r_mine:4,r_boommine:4,r_shockmine:4}
const icons:Record<string,typeof HouseLine>={headquarters:CastleTurret,armory:Flask,sculptor:Medal,weaponlab:Atom,gunboat:Boat,landingcraft:Boat,radar:Binoculars,rocket:RocketLaunch,flamethrower:Fire,shocklauncher:Lightning,machinegun:Target,r_medic:FirstAid,r_medkit:FirstAid,r_tank:Truck,r_laserranger:Lightning,r_barrage:RocketLaunch}
const families:Record<string,typeof HouseLine>={'核心':Flag,'进攻':Anchor,'防御':Shield,'经济':Coins,'仓库':Warehouse,'其他':Toolbox,'兵种':UsersThree,'战舰技能':Target}
export function Art({k,level,size=46}:{k:string;level?:number|null;size?:number}){
 const image=buildingImage(k,level)
 if(image)return <span className="sprite buildingArt" data-image={image} style={{width:size,height:size}} aria-hidden="true"/>
 const idx=art[k], Icon=icons[k]??families[getDef(k)?.cat]??Package
 return idx!=null?<span style={{width:size,height:size,backgroundPosition:(idx%3)*50+'% '+Math.floor(idx/3)*100+'%'}} className="sprite" aria-hidden="true"/>:<span className={'symbol '+(research(k)?'green':'')} style={{width:size,height:size}}><Icon size={size*.56} weight="duotone"/></span>
}
export function Levels({c}:{c:Candidate}){
 return <span className="levels nums"><span>Lv.{c.from}</span><ArrowRight size={14} weight="bold"/><b>Lv.{c.to}</b></span>
}
export function Station({s}:{s:Step}){
 return <span className={'station '+(s.kind==='research'?'green':'')}>{s.kind==='research'?<Flask weight="fill"/>:<Hammer weight="fill"/>}{slot(s)}</span>
}
export function Xp({xp}:{xp:number}){return <span className="xp nums"><Star weight="fill"/>+{xp}</span>}
export function Modal({title,children,onClose,wide=false}:{title:string;children:React.ReactNode;onClose:()=>void;wide?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
   const d=ref.current!;d.showModal()
   const prev=document.body.style.overflow;document.body.style.overflow='hidden'
   return ()=>{d.close();document.body.style.overflow=prev}
 },[])
 return <dialog ref={ref} className={wide?'wide':''} aria-labelledby="modal-heading" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===ref.current)onClose()}}>
  <div className="modalInside">
    <div className="modalTop"><h2 id="modal-heading">{title}</h2><button className="icon" type="button" onClick={onClose} aria-label="关闭"><X weight="bold"/></button></div>
    {children}
  </div>
 </dialog>
}
export function Empty({text}:{text:string}){return <div className="empty"><TreePalm size={34} weight="duotone"/>{text}</div>}
export type View='home'|'queue'|'roster'
export type Sheet={type:'profile'|'settings'|'strategy'|'xp'|'add'|'history'|'boostLog'|'boost'|'updates'}|{type:'recordBoost';id:number;tickets?:number;diamonds?:number}|{type:'edit'|'timer'|'start'|'finish'|'continue',id:number}|{type:'step',step:Step,projected?:boolean,trial?:boolean}|{type:'restore',state:State,reset:boolean}
export function canStartStep(ui:UI,s:Step){
 const c=ui.sim.candidates.find(i=>i.id===s.id)
 return !!c&&c.eligible&&s.from===c.from&&isFree(ui.state,c)&&!ui.sim.steps.some(item=>item.inProgress&&item.kind===s.kind&&item.worker===s.worker)
}
export type UI={
 updates?:import('./updates').Updates
 state:State;now:number;sim:ReturnType<typeof import('./engine').plan>
 queue?:import('./queuePlan').QueuePlan;quotes:import('./boost').Quotes
 open:(sheet:Sheet|null)=>void;notify:(text:string)=>void
 change:(s:State,msg:string,quotes?:import('./boost').Quotes)=>void;goto:(view:View)=>void
}
export const getArmory=armory
export const approximation=(s:State,k:string,to:number)=>k==='r_smoke'&&to===6&&!s.overrides.some(o=>o.buildingKey===k&&o.level===to&&o.xp!=null)


