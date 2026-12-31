import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',headless:true})
try{
 const p=await b.newPage({viewport:{width:432,height:1450},offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',deviceScaleFactor:2})
 p.setDefaultTimeout(4200)
 const time=t=>p.clock.setFixedTime(new Date('2026-12-31T'+t+':00+08:00'))
 const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
 const by=t=>p.getByRole('button',{name:t,exact:true})
 const get=q=>p.locator(q)
 const shot=async(name,sel='main .slots')=>{
   await p.mouse.move(0,0)
   await p.waitForTimeout(310)
   await get(sel).screenshot({path:'../'+name+'.png'})
 }
 await time('11:25')
 await p.goto(url)
 await shot('card-draft')
 await by('升级队列').click()
 await by('建筑').click()
 assert.match(await get('.extended .entry').last().innerText(),/1月2日 21:53/)
 await by('作息优先').click()
 await get('dialog [name=steps]').fill('30')
 await by('应用策略').click()
 assert.match(await get('.extended .entry').last().innerText(),/1月7日 19:53/)
 console.log('10 and 30 items confirmed')
 await by('升级概览').click()
 await time('10:36')
 await p.reload()
 await by('填库存').first().click()
 await by('保存库存与截止时间').click()
 for(const [index,t] of [[0,'13:53'],[1,'15:39']]){
   await time(t)
   await p.reload()
   await by('升级下一个').nth(index).click()
   await by('完成并开始计时').click()
 }
 await p.reload()
 console.log('Cards',await get('.running .cardTicket').allInnerTexts())
 await shot('card-combo')
 await p.setViewportSize({width:1280,height:970})
 await shot('card-wide')
 await p.setViewportSize({width:320,height:1450})
 await shot('card-narrow')
}finally{await b.close()}
