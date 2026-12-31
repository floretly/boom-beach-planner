import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const mapping=JSON.parse(readFileSync(new URL('./building-images.json',import.meta.url),'utf8'))
const files=[...new Set(Object.values(mapping).flatMap(group=>Object.values(group)))]
const browser=await chromium.launch({channel:'chrome',headless:true})
try {
 const p=await browser.newPage({offline:true,viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
 p.setDefaultTimeout(7500)
 const issues=[]
 p.on('pageerror',error=>issues.push(error.message))
 p.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url())})
 await p.clock.setFixedTime(new Date('2026-12-31T10:36:00+08:00'))
 await p.goto(new URL('./dist/海岛升级助手.html',import.meta.url).href)
 const click=name=>p.getByRole('button',{name,exact:true}).click()
 const art=(loc,file)=>loc.locator('.buildingArt[data-image="'+file+'"]').first().waitFor()
 const worker=p.locator('.running').filter({has:p.getByRole('button',{name:'加农炮 #4，调整时间或完成',exact:true})})
 assert.equal(await worker.locator('.subjectInfo > b').innerText(),'加农炮')
 await art(worker,'basic_cannon_lvl16.webp')
 await art(p.locator('.running').filter({hasText:'巨型加农炮'}).first(),'boom_cannon_lvl13.webp')
 assert.equal(await p.locator('.running.lab .buildingArt').count(),0)
 // Validate every embedded asset by decoding the same CSS background as the UI.
 const invalid=await p.evaluate(async names=>{
   const node=document.createElement('span')
   node.className='sprite buildingArt'
   document.body.append(node)
   const failures=[]
   for(const name of names){
     node.dataset.image=name
     const url=getComputedStyle(node).backgroundImage.slice(5,-2)
     const image=new Image()
     image.src=url
     try{
       await image.decode()
       if(!url.startsWith('data:image/')||!image.naturalWidth||!image.naturalHeight)failures.push(name)
     }catch{failures.push(name)}
   }
   node.remove()
   return failures
 },files)
 assert.deepEqual(invalid,[])
 await click('升级队列')
 const row=p.locator('.entry').filter({has:p.locator('[data-key=boomcannon][data-to="8"]')}).first()
 await art(row,'boom_cannon_lvl8.webp')
 await row.click()
 const dialog=p.locator('dialog')
 await art(dialog,'boom_cannon_lvl8.webp')
 await dialog.locator('.modalTop button').click()
 await click('等级管理')
 const search=p.getByRole('searchbox')
 const results=p.locator('.rosterItem .rosterName strong')
 const cannons=Array.from({length:6},(_,i)=>'加农炮 #'+(i+1))
 const large=Array.from({length:4},(_,i)=>'巨型加农炮 #'+(i+1))
 for(const [q,want] of [
   ['加农炮',cannons],['小加农炮',cannons],['巨型加农炮',large],
   ['加农炮 #4',['加农炮 #4']],['小加农炮#4',['加农炮 #4']],['巨型加农炮＃4',['巨型加农炮 #4']],
   ['农炮',[...cannons,...large]]
 ]){
   await search.fill(q)
   assert.deepEqual((await results.allTextContents()).sort(),[...want].sort(),q)
 }
 for(const [oldName,name] of [['小动物发射器','小怪发射器'],['原型部队工坊','原型部队工厂'],['铁矿','铁矿厂']]){
   await search.fill(oldName)
   const labels=await results.allTextContents()
   assert.ok(labels.length>0&&labels.every(l=>l.split(' #')[0]===name),oldName)
   await search.fill(name)
   assert.deepEqual(await results.allTextContents(),labels)
 }
 await search.clear()
 const editable=p.locator('.rosterItem').filter({hasText:'巨型加农炮 #4'}).first()
 await art(editable,'boom_cannon_lvl6.webp')
 await editable.click()
 await dialog.locator('input[type=number]').first().fill('7')
 await art(dialog,'boom_cannon_lvl7.webp')
 await dialog.locator('.modalTop button').click()
 await art(editable,'boom_cannon_lvl6.webp')
 for(const width of [320,390,768,1280]){
   await p.setViewportSize({width,height:844})
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 }
 assert.deepEqual(issues,[])
 console.log('PASS offline images, worker targets, queue, editing and 4 widths:',files.length)
} finally {await browser.close()}
