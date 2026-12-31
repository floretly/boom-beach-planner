import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'chrome',headless:true})
try{
const p=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',isMobile:true,hasTouch:true,offline:true})
p.setDefaultTimeout(2600)
await p.clock.setFixedTime(new Date('2026-12-31T13:53:26+08:00'))
await p.goto(new URL('./dist/海岛升级助手.html',import.meta.url).href)
const shot=async name=>{await p.waitForTimeout(320);await p.screenshot({path:'../'+name+'.png'})}
const by=label=>p.getByRole('button',{name:label,exact:true})
await shot('waiting')
await by('升级下一个').first().click()
await shot('next')
await by('换一个').click()
const select=p.locator('dialog select')
const choice=await select.locator('option').evaluateAll(nodes=>nodes.find(n=>n.textContent.includes('巨型加农炮 #4')).value)
await select.selectOption(choice)
await by('完成并开始计时').click()
const data=async()=>await p.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
const s=await data()
assert.equal(s.instances.find(i=>i.id===+choice).worker,1)
assert.equal(s.instances.find(i=>i.id===+choice).inProgress,true)
assert.equal(s.history[0].id,758)
await by('撤销').click()
await by('升级下一个').first().click()
await by('完成并开始计时').click()
await p.reload()
assert.equal((await data()).instances.find(i=>i.id===599).inProgress,true)
await by('完成记录').click()
await shot('log')
console.log('handoff, alternate, undo, reload, history OK')
}finally{await b.close()}

