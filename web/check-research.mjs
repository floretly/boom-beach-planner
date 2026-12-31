import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const images=JSON.parse(readFileSync(new URL('./research-images.json',import.meta.url),'utf8'))
const labels={
 r_rifleman:'步兵',r_heavy:'重机枪手',r_zooka:'火箭炮手',r_warrior:'土著勇士',r_tank:'坦克',
 r_medic:'医师',r_grenadier:'投弹兵',r_scorcher:'烈焰战车',r_laserranger:'激光突击兵',
 r_cryoneer:'极冻先锋',r_bombardier:'迫击炮手',r_mech:'机甲',r_rocketchoppa:'火箭直升机',
 r_artillery:'火炮',r_flare:'引导弹',r_medkit:'医药包',r_shockbomb:'震爆弹',
 r_barrage:'多管火箭炮',r_smoke:'烟雾弹',r_critters:'机器小怪',
 r_mine:'地雷',r_boommine:'高爆地雷',r_shockmine:'震爆地雷'
}
assert.deepEqual(Object.keys(images).sort(),Object.keys(labels).sort())
assert.equal(new Set(Object.values(images)).size,23)
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const p=await browser.newPage({offline:true,viewport:{width:320,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
 p.setDefaultTimeout(7500)
 const issues=[]
 p.on('pageerror',e=>issues.push(e.message))
 p.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url())})
 await p.clock.setFixedTime(new Date('2026-12-31T10:36:00+08:00'))
 await p.goto(new URL('./dist/海岛升级助手.html',import.meta.url).href)
 const dialog=p.locator('dialog')
 const close=()=>dialog.locator('.modalTop button').click()
 async function section(name){
   await p.getByRole('button',{name,exact:true}).click()
   await p.locator('.segmented').getByRole('button',{name:'研究所',exact:true}).click()
 }
 async function layout(){
   const overflow=await p.evaluate(()=>[...document.querySelectorAll(
     'html,body,.running,.subject,.entry,.itemName,.rosterItem,dialog,.taskSummary,.researchArt'
   )].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.clientWidth,n.scrollWidth]))
   assert.deepEqual(overflow,[])
 }
 async function check(container,key){
   const art=container.locator('.sprite.researchArt')
   await art.waitFor({state:'visible'})
   assert.equal(await art.getAttribute('data-image'),images[key],labels[key])
   assert.equal(await container.locator('.buildingArt').count(),0)
 }
 const lab=p.locator('.running.lab')
 await check(lab,'r_cryoneer')
 await layout()
 await lab.locator('.activityBody').click()
 await check(dialog,'r_cryoneer')
 await layout()
 await close()

 await section('升级队列')
 const queue=p.locator('.entry')
 await queue.first().waitFor()
 const keys=await queue.locator('.resourceCost').evaluateAll(nodes=>nodes.map(n=>n.dataset.key))
 assert.equal(keys.length,await queue.count())
 for(const [index,key] of keys.entries()){
   assert.ok(Object.hasOwn(labels,key),key)
   await check(queue.nth(index),key)
 }
 await layout()
 for(const key of ['r_mine','r_boommine','r_medkit']){
   const row=queue.filter({has:p.locator('[data-key="'+key+'"]')}).first()
   await row.click()
   await check(dialog,key)
   await layout()
   await close()
 }

 await section('等级管理')
 const rows=p.locator('.rosterItem')
 await rows.first().waitFor()
 assert.equal(await rows.count(),23)
 const rowFor=key=>rows.filter({has:p.getByText(labels[key],{exact:true})})
 for(const key of Object.keys(labels))await check(rowFor(key),key)
 const search=p.getByRole('searchbox')
 for(const [term,key] of Object.entries({
   冰妹:'r_cryoneer',冷冻兵:'r_cryoneer',野人:'r_warrior',祖卡:'r_zooka',
   烧焦者:'r_scorcher',激光兵:'r_laserranger',掷弹兵:'r_grenadier',炸弹兵:'r_bombardier',
   医疗包:'r_medkit',巨型地雷:'r_boommine',导弹齐射:'r_barrage',小动物:'r_critters'
 })){
   await search.fill(term)
   await check(rowFor(key),key)
   assert.equal(await rows.count(),1)
   assert.equal(await rows.locator('strong').innerText(),labels[key])
 }
 for(const term of ['战舰技能','战舰能力']){
   await search.fill(term)
   assert.equal(await rows.count(),7)
 }
 await search.clear()
 assert.equal(await rowFor('r_rocketchoppa').locator('.itemLevel').innerText(),'Lv.0')
 assert.equal(await rowFor('r_shockmine').locator('.itemLevel').innerText(),'—')
 // Decode the backgrounds actually used by the roster, including off-screen rows.
 const decoded=await rows.locator('.researchArt').evaluateAll(async nodes=>{
   const urls=new Set()
   for(const node of nodes){
     const src=getComputedStyle(node).backgroundImage.match(/url\(["']?(data:image\/[^"')]+)["']?\)/)?.[1]
     if(!src)throw new Error('No embedded illustration for '+node.dataset.image)
     const img=new Image()
     img.src=src
     await img.decode()
     if(!img.naturalWidth||!img.naturalHeight)throw new Error('Empty illustration for '+node.dataset.image)
     urls.add(src)
   }
   return urls.size
 })
 assert.equal(decoded,23)
 for(const key of ['r_rifleman','r_rocketchoppa','r_critters','r_shockmine']){
   await rowFor(key).click()
   await check(dialog,key)
   await layout()
   await close()
 }
 for(const width of [320,390,768,1280]){
   await p.setViewportSize({width,height:844})
   await layout()
 }
 assert.deepEqual(issues,[])
 console.log('PASS 23 offline research images, lab, queue, roster, locked and unknown levels, details and 4 widths')
}finally{await browser.close()}
