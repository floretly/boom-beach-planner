import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
const at=hm=>Date.parse('2026-12-31T'+hm+':00+08:00')
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await browser.newPage({offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',
    viewport:{width:390,height:844}})
  p.setDefaultTimeout(5500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const find=s=>p.locator(s)
  const modal=name=>p.getByRole('dialog').getByRole('button',{name,exact:true})
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
  const worker=n=>find('.running:not(.lab)').filter({has:find('.station').filter({hasText:'建筑工人 '+n})})
  const hint=n=>worker(n).locator('.cardTicket')
  const use=n=>hint(n).locator('.useTickets:enabled')
  const layout=async()=>{
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:width<600?844:960})
      const errors=await p.evaluate(()=>{
        const areas='html,body,.slots,.activity,.activityBody,.cardTicket,.cardTicket *, .quickActions'
        return Array.from(document.querySelectorAll(areas))
          .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)
          .map(el=>[el.className||el.tagName,el.clientWidth,el.scrollWidth])
      })
      assert.deepEqual(errors,[],'worker card overflow at '+width+'px')
      assert.equal(await find('.running:not(.lab) .cardTicket:visible').count(),2)
      assert.equal(await find('.running.lab .cardTicket').count(),0)
    }
  }
  const keep=async()=>{
    for(const n of [1,2]){
      assert.match(await hint(n).innerText(),/暂不用券/)
      assert.equal(await use(n).count(),0)
    }
  }
  const checkAmounts=async()=>{
    for(const [n,amount] of [[1,4],[2,12]]){
      assert.match(await hint(n).innerText(),new RegExp('\\b'+amount+'\\s*张'))
      assert.equal(await use(n).count(),1)
    }
  }
  await p.clock.setFixedTime(new Date(at('10:36')))
  await p.goto(url)
  await hint(1).waitFor()
  const initial=await saved()
  assert.equal(initial.wallet,undefined)
  await keep()
  for(const n of [1,2])assert.match(await hint(n).innerText(),/100\s*张试算/)
  await layout()
  await hint(1).getByRole('button',{name:'填库存',exact:true}).click()
  assert.equal(await find('dialog [name=tickets]').inputValue(),'100')
  assert.deepEqual(await saved(),initial)
  await modal('保存库存与截止时间').click()
  await keep()
  assert.equal((await saved()).wallet.tickets,100)
  assert.deepEqual((await saved()).instances,initial.instances)
  console.log('PASS Home trial and saved 48-hour plan leave timers untouched')

  await find('.boostEntry').click()
  await find('dialog [name=tickets]').fill('16')
  await find('dialog input[aria-label="截止时间"]').fill('2026-12-31T12:53')
  await modal('保存库存与截止时间').click()
  const before=await saved()
  assert.equal(before.wallet.tickets,16)
  assert.equal(before.wallet.until,at('12:53'))
  await checkAmounts()
  await layout()
  assert.match(await worker(1).locator('.finishTime').innerText(),/13:53/)
  assert.match(await worker(2).locator('.finishTime').innerText(),/15:39/)
  await p.setViewportSize({width:390,height:844})
  await use(1).click()
  const after=await saved()
  assert.equal(after.wallet.tickets,12)
  assert.equal(after.wallet.history.length,1)
  assert.equal(after.wallet.history[0].id,758)
  assert.equal(after.wallet.history[0].tickets,4)
  assert.deepEqual(after.instances,before.instances.map(i=>i.id===758?{...i,endsAt:at('12:53')}:i))
  assert.deepEqual(after.history,before.history)
  assert.equal(await find('dialog[open]').count(),0)
  assert.equal(await use(1).count(),0)
  assert.match(await hint(1).innerText(),/已记录\s*4\s*张/)
  assert.match(await worker(1).locator('.finishTime').innerText(),/12:53/)
  assert.equal(await use(2).count(),1)
  assert.match(await hint(2).innerText(),/12\s*张/)
  await layout()
  await find('.toast button').click()
  assert.deepEqual(await saved(),before)
  await checkAmounts()
  console.log('PASS Independent mobile card actions, fast undo and responsive layout')

  await use(2).click()
  await p.reload()
  await hint(1).waitFor()
  assert.equal((await saved()).wallet.tickets,4)
  assert.equal(await use(2).count(),0)
  assert.equal(await use(1).count(),1)
  assert.match(await worker(2).locator('.finishTime').innerText(),/12:39/)
  await hint(2).locator('.cardReceipt').click()
  await modal('撤销').click()
  await modal('确认撤销').click()
  assert.deepEqual(await saved(),before)
  await checkAmounts()
  assert.deepEqual(errors,[])
  console.log('PASS Second worker, persisted recalculation and history undo')
}finally{await browser.close()}
