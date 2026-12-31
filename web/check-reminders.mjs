import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
const at=hm=>Date.parse('2026-12-31T'+hm+':00+08:00')
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const p=await browser.newPage({offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',
   viewport:{width:390,height:844}})
 p.setDefaultTimeout(5500)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 const modal=name=>p.getByRole('dialog').getByRole('button',{name,exact:true}).click()
 const stored=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
 const live=()=>p.evaluate(()=>window.plan)
 const cannon=async()=>(await live()).jobs.find(j=>j.label==='加农炮 #4')
 const tap=async job=>p.evaluate(job=>{
   window.target=JSON.stringify(job)
   window.dispatchEvent(new Event('island-reminders'))
 },job)
 await p.clock.setFixedTime(new Date(at('10:36')))
 await p.goto(url)
 await p.locator('.running').first().waitFor()
 assert.equal(await p.locator('.reminderLink').count(),0)
 await p.addInitScript(()=>{
   const s={enabled:false,allowed:false,asked:false,exact:false,quiet:true}
   window.actions=[]
   window.IslandReminders={
     status:()=>JSON.stringify(s),
     sync:raw=>{window.plan=JSON.parse(raw)},
     action:a=>{
       window.actions.push(a)
       if(a==='enable'){s.enabled=true;s.asked=true}
       if(a==='disable')s.enabled=false
       if(a==='settings')s.allowed=true
       if(a==='exact')s.exact=true
       if(a==='quietOff'||a==='quietOn')s.quiet=a==='quietOn'
       window.dispatchEvent(new Event('island-reminders'))
     },
     consume:()=>{const x=window.target;window.target='';return x||''}
   }
 })
 await p.reload()
 await p.locator('.reminderLink').click()
 const seed=await live()
 assert.equal(seed.sleep,1380)
 assert.equal(seed.wake,540)
 assert.equal(seed.jobs.length,3)
 assert.equal(seed.jobs.filter(j=>j.lab).length,1)
 assert.equal((await cannon()).end,at('13:53'))
 await modal('开启提醒')
 await modal('系统通知设置')
 await p.getByRole('checkbox',{name:'休息时段免打扰'}).uncheck()
 await modal('去授权')
 await modal('发送测试通知')
 await modal('关闭提醒')
 assert.deepEqual(await p.evaluate(()=>window.actions),['enable','settings','quietOff','exact','test','disable'])
 await modal('开启提醒')
 for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:780})
   assert.ok(await p.evaluate(()=>document.querySelector('dialog').scrollWidth<=innerWidth && document.documentElement.scrollWidth<=innerWidth))
 }
 await modal('关闭')
 await click('设置')
 await modal('完工提醒')
 await modal('关闭')
 await p.locator('.boostEntry').click()
 await p.locator('dialog [name=tickets]').fill('16')
 await p.locator('dialog input[aria-label="截止时间"]').fill('2026-12-31T12:53')
 await modal('保存库存与截止时间')
 assert.deepEqual(await live(),seed,'planned tickets must not move the alarm')
 await p.locator('.running').filter({has:p.locator('[aria-label="加农炮 #4，调整时间或完成"]')})
   .locator('.useTickets:enabled').click()
 assert.equal((await cannon()).end,at('12:53'))
 await p.locator('.toast button').click()
 assert.deepEqual(await live(),seed)
 const old=await cannon()
 await tap(old)
 assert.equal(await p.locator('dialog').count(),0,'ignore early tap')
 await click('加农炮 #4，调整时间或完成')
 await p.getByRole('spinbutton',{name:'小时'}).fill('0')
 await p.getByRole('spinbutton',{name:'分钟'}).fill('1')
 await modal('保存时间')
 const job=await cannon()
 assert.equal(job.end,at('10:37'))
 await p.clock.setFixedTime(new Date(at('14:00')))
 await tap(old)
 assert.equal(await p.locator('dialog').count(),0,'ignore superseded tap')
 const before=await stored()
 await click('升级队列')
 await tap(job)
 await p.getByRole('heading',{name:'确认升级进度'}).waitFor()
 assert.deepEqual(await stored(),before)
 await modal('完成并开始计时')
 const after=await live()
 assert.equal(after.jobs.length,3)
 assert.ok(!after.jobs.some(j=>j.id===job.id&&j.to===job.to))
 await p.locator('.toast button').click()
 assert.equal((await cannon()).end,job.end)
 await click('加农炮 #4，调整时间或完成')
 await modal('取消本次升级')
 await modal('确认取消')
 assert.equal(await cannon(),undefined)
 const lab=seed.jobs.find(j=>j.lab)
 await p.clock.setFixedTime(new Date(lab.end+1000))
 await p.addInitScript(job=>{window.target=JSON.stringify(job)},lab)
 await p.reload()
 await p.getByRole('heading',{name:'确认研究进度'}).waitFor()
 assert.equal((await stored()).instances.find(i=>i.id===lab.id).inProgress,true)
 assert.deepEqual(errors,[])
 console.log('PASS reminder permissions, layout, actual vs expected times, boost, undo, calibration, cancel, handoff and cold launch')
}finally{await browser.close()}
