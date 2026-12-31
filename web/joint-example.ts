import {initial} from './storage'
import {forecastSteps,HOUR} from './boost'
import {optimize} from './joint'
import {emptyWallet} from './boostWallet'
const state=initial()
const fmt=(t:number)=>new Date(t+8*HOUR).toISOString().slice(5,16).replace('T',' ')
const now=Date.parse('2026-12-31T10:36:00+08:00')
const f=forecastSteps(state,now)
const {base,best,old}=optimize(state,f,now,now+48*HOUR,{...emptyWallet(),tickets:100})
const jobs=best.jobs.map(j=>({lane:j.step.kind==='research'?'研究所':'工人 '+j.step.worker,
 active:j.step.inProgress, label:j.step.label, key:j.step.key, from:j.step.from, to:j.step.to, xp:j.step.xp,
 begin:j.step.inProgress?'进行中':fmt(j.start),before:fmt(j.before),finish:fmt(j.finish),ready:fmt(j.ready),tickets:j.tickets}))
console.table(jobs)
await Bun.write('../joint-example.json', JSON.stringify({jobs,old:old.xp,base:base.xp,best:best.xp,tickets:best.tickets}))

