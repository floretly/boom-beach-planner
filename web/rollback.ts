import {assignWorkers,credit,type Inst,type Completion,type State} from './engine'
import {RESEARCH_MAP,BUILDING_MAP} from './catalog'

type Options = {
  state:State
  restored:Inst
  cancel?:Inst
  legacy:boolean
  keptManualXp:boolean
}
export type RestoreResult = Options | {error:string;dependency?:number}
const sameTrack=(a:Inst,b:Inst)=> RESEARCH_MAP.has(a.buildingKey)===RESEARCH_MAP.has(b.buildingKey)
const name=(i:Inst)=>(BUILDING_MAP.get(i.buildingKey)??RESEARCH_MAP.get(i.buildingKey))?.name??'此项目'
const sameXp=(a:Pick<State['profile'],'playerLevel'|'xpToNext'>,b:Pick<State['profile'],'playerLevel'|'xpToNext'>)=>
 a.playerLevel===b.playerLevel&&a.xpToNext===b.xpToNext
const bounds=(i:Inst,s:State)=>RESEARCH_MAP.has(i.buildingKey)?1:s.profile.builders

// Remove one award, replay later independent awards using the XP actually granted,
// and rebase their undo points. Explicitly edited XP is a new user-supplied baseline.
function reverseXP(state:State,record:Completion,newer:Completion[]){
 const profile={...state.profile}, snap=record.undo
 if(!snap)return {profile,keptManualXp:true}
 let base={...profile,playerLevel:snap.playerLevel,xpToNext:snap.xpToNext}
 let expected=credit(base,'',record.level,record.xp)
 for(let j=newer.length-1;j>=0;j--){
   const event=newer[j]!,undo=event.undo
   if(!undo||!sameXp(undo,expected))return {profile,keptManualXp:true}
   newer[j]={...event,undo:{...undo,playerLevel:base.playerLevel,xpToNext:base.xpToNext}}
   base=credit(base,'',event.level,event.xp)
   expected=credit(expected,'',event.level,event.xp)
 }
 if(!sameXp(profile,expected))return {profile,keptManualXp:true}
 return {profile:base,keptManualXp:false}
}

// Pure preview. Confirmation commits this result as one change. The row object
// must still belong to the active save, so an old dialog cannot roll back twice.
export function undoCompletion(state:State,h:Completion):RestoreResult {
 const history=state.history??[]
 const index=history.indexOf(h)
 if(index<0)return {error:'这条记录已撤销或已被更新。'}
 const item=state.instances.find(i=>i.id===h.id)
 if(!item)return {error:'找不到该项目，请核对当前存档。'}
 const newer=history.slice(0,index)
 const slots=assignWorkers(state)
 const snap=h.undo
 const linked=snap?.next
 // The old web version recorded exactly the same timestamp for a confirmation
 // and its successor. Never guess a link from the duration or item type alone.
 const matches=state.instances.filter(i=>i.inProgress&&i.startedAt===h.at&&sameTrack(i,item)&&
     (!snap||linked?.id===i.id))
 const cancel=matches.length===1?matches[0]:undefined
 if(!snap&&matches.length>1)return {error:'同一时刻有多项开工，无法确定要取消哪一项。请先在首页核对计时。'}
 const preferred=snap?.before.worker??(cancel?slots.get(cancel.id):undefined)
 for(const [j,other] of newer.entries()){
   const prior=other.undo?.before
   if(other.id===h.id||other.id===linked?.id||other.undo?.next?.id===h.id||
     (prior&&preferred&&sameTrack(item,prior)&&prior.worker===preferred)){
      const dep=state.instances.find(i=>i.id===other.id)
      return {error:'同一工位或项目已有后续完工。请先撤销「'+(dep?name(dep):'后续项目')+'」升至 '+other.level+' 级的记录。',dependency:j}
   }
 }
 if(item.level!==h.level)return {error:'这个项目的等级后来改过。请在等级管理中核对后再撤销，以免覆盖新进度。'}
 if(item.inProgress&&cancel?.id!==h.id)return {error:name(item)+'已重新开工。请先核对并取消这次新计时。'}
 if(cancel&&linked&&cancel.level!==linked.level)return {error:'接续项目的等级有变化，请先核对它的当前进度。'}
 const busy=state.instances.filter(i=>i.inProgress&&sameTrack(i,item)&&i.id!==cancel?.id)
 const occupied=(worker:number)=>busy.find(i=>slots.get(i.id)===worker)
 const limit=bounds(item,state)
 const worker=preferred&&preferred<=limit?preferred:[1,2,3,4].find(n=>n<=limit&&!occupied(n))
 if(!worker||occupied(worker)){
   const conflict=worker?occupied(worker):busy[0]
   return {error:'原工位已被'+(conflict?'「'+name(conflict)+'」':'其他项目')+'占用。请先在首页核对该计时，释放空位后再撤销。'}
 }
 const restored:Inst=snap?{...snap.before,worker}:{
   ...item,level:h.level-1,inProgress:true,endsAt:null,remainingMinutes:null,startedAt:null,worker,estimated:false,
 }
 const {profile,keptManualXp}=reverseXP(state,h,newer)
 if(item.buildingKey==='headquarters'){
   profile.hqLevel=snap?.hqLevel??Math.max(1,h.level-1)
   for(let j=0;j<newer.length;j++){
     const event=newer[j]!
     if(event.undo)newer[j]={...event,undo:{...event.undo,hqLevel:profile.hqLevel}}
   }
 }
 const instances=state.instances.map(i=>{
   if(i.id===h.id)return restored
   if(i.id===cancel?.id)return linked?{...linked}:{...i,inProgress:false,startedAt:null,endsAt:null,remainingMinutes:null,estimated:false,worker:null}
   return i
 })
 const result={...state,profile,instances,history:[...newer,...history.slice(index+1)]}
 return {state:result,restored,cancel,keptManualXp,legacy:!snap}
}

