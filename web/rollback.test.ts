import {expect,test} from 'bun:test'
import {finish,plan,type State} from './engine'
import {initial,backupJSON,parseBackup} from './storage'
import {undoCompletion} from './rollback'
import {continueTask,propose} from './handoff'
const t=Date.parse('2026-12-31T10:00:00+08:00')
const reload=(s:State)=>parseBackup(backupJSON(s))
const snapshot=()=>{const s=initial();s.profile.mode='xp';s.profile.xpToNext=120;return s}
function chain(s:State,id:number,at:number,toId?:number){
 const hand=propose(s,id,at,plan(s,at).steps)!
 const next=toId?hand.options.find(i=>i.id===toId)!:hand.next!
 return reload(continueTask(s,id,next,at)!)
}
function undo(s:State,index=0){
 const r=undoCompletion(s,s.history![index]!)
 if('error' in r)throw Error(r.error)
 return reload(r.state)
}
test('late undo, including a modified timer on the same next job',()=>{
 const s=snapshot(), a=chain(s,758,t)
 a.instances.find(i=>i.id===764)!.endsAt=t+444444
 a.profile.name='新昵称'
 const result=undo(a)
 expect(result.instances).toEqual(s.instances)
 expect(result.profile).toEqual({...s.profile,name:'新昵称'})
 expect(result.history).toEqual([])
 expect(undoCompletion(result,a.history![0]!)).toHaveProperty('error')
})
test('other worker later finishes and levels up, undo earlier then later replays exact XP',()=>{
 const s=snapshot(),a=chain(s,758,t),b=chain(a,761,t+10000)
 expect(b.profile.playerLevel).toBe(53)
 const result=undo(b,1)
 expect(result.profile).toEqual({...s.profile,xpToNext:53})
 expect(result.history![0]!.undo!.xpToNext).toBe(120)
 expect(result.instances.find(i=>i.id===761)?.level).toBe(13)
 const end=undo(result)
 expect(end.profile).toEqual(s.profile)
 expect(end.instances).toEqual(s.instances)
})
test('do not overwrite new explicit XP input, unrelated level, or strategy',()=>{
 const a=chain(snapshot(),758,t)
 a.profile.xpToNext=349;a.profile.mode='offline'
 a.instances.find(i=>i.id===91)!.level=1
 const result=undo(a)
 expect(result.profile).toEqual(a.profile)
 expect(result.instances.find(i=>i.id===91)?.level).toBe(1)
})
test('dependent history must be undone newest first',()=>{
 const s=snapshot(),first=chain(s,758,t)
 const second=chain(first,764,t+9000)
 expect(undoCompletion(second,second.history![1]!)).toMatchObject({dependency:0})
 expect(undo(second)).toEqual(first)
 expect(undo(undo(second)).instances).toEqual(s.instances)
})
test('repeating the same item only restores one original instance',()=>{
 const s=snapshot(),a=chain(s,758,t,758)
 expect(a.instances.find(i=>i.id===758)?.level).toBe(16)
 expect(undo(a).instances).toEqual(s.instances)
})
test('independently occupied worker is not overwritten',()=>{
 const s=snapshot(),a=finish(s,758,t)
 const i=a.instances.find(i=>i.id===764)!
 i.inProgress=true;i.worker=1;i.startedAt=t+100
 expect(undoCompletion(a,a.history![0]!)).toHaveProperty('error')
 expect(i.inProgress).toBeTrue()
})
test('legacy undo marks time unknown, protects current XP and recovers same-action successor',()=>{
 const a=chain(snapshot(),758,t)
 delete a.history![0]!.undo
 const restored=undo(reload(a))
 expect(restored.instances.find(i=>i.id===758)).toMatchObject({level:15,inProgress:true,endsAt:null,worker:1})
 expect(restored.instances.find(i=>i.id===764)!.inProgress).toBeFalse()
 expect(restored.profile).toEqual(a.profile)
})
