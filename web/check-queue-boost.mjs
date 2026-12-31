import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
const at=hm=>Date.parse('2026-12-31T'+hm+':00+08:00')
const browser=await chromium.launch({channel:'chrome',headless:true})
const item=(s,id)=>s.instances.find(i=>i.id===id)
const variants=[320,390,768,1280]

async function fixture(name,run){
  const ctx=await browser.newContext({offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',
    viewport:{width:1280,height:960}})
  try{
    const page=await ctx.newPage()
    page.setDefaultTimeout(4500)
    const issues=[]
    page.on('pageerror',e=>issues.push(e.message))
    page.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url())})
    const find=sel=>page.locator(sel)
    const button=t=>page.getByRole('button',{name:t,exact:true})
    const modal=t=>page.getByRole('dialog').getByRole('button',{name:t,exact:true})
    const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
    const queue=async()=>{
      await button('升级队列').click()
      await find('.extended .entry').first().waitFor()
    }
    const advice=()=>find('.ticketAdvice:visible').evaluateAll(nodes=>nodes.map(node=>[
      Number(node.dataset.id),Number(node.dataset.to),Number(node.dataset.tickets)
    ]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]))
    const fit=async widths=>{
      for(const width of widths){
        await page.setViewportSize({width,height:width<600?844:960})
        const overflow=await page.evaluate(()=>{
          const areas='html,body,.queueBoostSetup,.ticketAdvice,.ticketFilter,.useTickets,.extended,.extended .entry,.boostBar'
          return Array.from(document.querySelectorAll(areas))
            .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)
            .map(el=>[el.className||el.tagName,el.clientWidth,el.scrollWidth])
        })
        assert.deepEqual(overflow,[],name+' horizontal overflow at '+width+'px')
      }
    }
    await page.clock.setFixedTime(new Date(at('10:36')))
    await page.goto(url)
    await find('.xpEdit').waitFor()
    const initial=await save()
    assert.equal(initial.wallet,undefined)
    await run({page,find,button,modal,save,queue,advice,fit,initial})
    assert.deepEqual(issues,[])
    console.log('PASS',name)
  }finally{await ctx.close()}
}

try{
  await fixture('Preview, setup, per-level ticket allocation, filtering and responsive layout',
    async({find,modal,save,queue,advice,fit,initial})=>{
      await queue()
      await find('.queueBoostSetup').waitFor()
      assert.equal(await find('.ticketAdvice .useTickets:enabled').count(),0)
      assert.deepEqual(await save(),initial)
      await fit([320,1280])
      await find('.trialSwitch').click()
      await find('.ticketAdvice').first().waitFor()
      const trial=await advice()
      assert.ok(trial.length>0)
      assert.equal(await find('.ticketAdvice .useTickets:enabled').count(),0)
      assert.deepEqual(await save(),initial)
      await find('.trialSwitch').click()
      await find('.queueBoostSetup').click()
      assert.equal(await find('dialog [name=tickets]').inputValue(),'100')
      const [base,xp]=(await find('.boostTotal .nums').innerText()).match(/\d+/g).map(Number)
      assert.ok(base>=554&&xp>748)
      const tickets=Number((await find('.boostGain span').innerText()).match(/\d+/)[0])
      const expected=await find('dialog .boostJob').evaluateAll(nodes=>nodes.map(el=>[
        el.querySelector('.boostWhat strong').firstChild.textContent.trim(),
        Number(el.querySelector('.boostWhat small').innerText.split('→').at(-1)),
        parseInt(el.querySelector('.boostCost b').innerText),
      ]).sort())
      await modal('保存库存与截止时间').click()
      await find('.ticketAdvice').first().waitFor()
      const w=await save()
      assert.equal(w.wallet.tickets,100)
      assert.equal(w.wallet.history.length,0)
      assert.deepEqual(w.instances,initial.instances)
      const rows=await advice()
      assert.deepEqual(rows,trial)
      assert.equal(rows.reduce((n,r)=>n+r[2],0),tickets)
      assert.ok(tickets>0&&tickets<=100)
      assert.equal(new Set(rows.map(([id,to])=>id+'-'+to)).size,rows.length)
      assert.equal(await find('.queueStats>div').nth(2).locator('b').innerText(),'+'+xp)
      const actual=await find('.ticketAdvice').evaluateAll(nodes=>nodes.map(el=>[
        el.previousElementSibling.querySelector('.itemName strong').innerText,
        Number(el.dataset.to),Number(el.dataset.tickets)
      ]).sort())
      assert.deepEqual(actual,expected)
      for(const [id,to,t] of rows){
        const inst=item(initial,id)
        assert.ok(inst&&!inst.buildingKey.startsWith('r_')&&to>inst.level&&t>0)
        const selector='.ticketAdvice[data-id="'+id+'"][data-to="'+to+'"] .useTickets:enabled'
        assert.equal(await find(selector).count(),Number(inst.inProgress&&inst.level+1===to))
      }
      const all=await find('.extended .entry:visible').count()
      assert.ok(all>rows.length)
      await fit(variants)
      await find('.ticketFilter').click()
      assert.equal(await find('.extended .entry:visible').count(),rows.length)
      assert.deepEqual(await advice(),rows)
      await fit([390,1280])
      assert.deepEqual(await save(),w)
    })

  await fixture('Single-click use, automatic rescheduling, persistence and independent undo',
    async({page,find,button,modal,save,queue,advice,fit,initial})=>{
      assert.equal(item(initial,758).endsAt,at('13:53'))
      assert.equal(item(initial,761).endsAt,at('15:39'))
      await find('.boostEntry').click()
      await find('dialog [name=tickets]').fill('100')
      // Exactly 4 + 12 tickets get both active projects across the deadline.
      // The untouched reserve keeps the new joint planner from instant-finishing additional tasks.
      await find('dialog [name=reserve]').fill('84')
      await find('dialog input[aria-label="截止时间"]').fill('2026-12-31T12:53')
      await modal('保存库存与截止时间').click()
      await queue()
      const before=await save()
      assert.equal(before.wallet.until,at('12:53'))
      const first=find('.ticketAdvice[data-id="758"][data-to="16"][data-tickets="4"]')
      await first.waitFor()
      assert.ok((await advice()).some(([id,,n])=>id===761&&n===12))
      const nextFirstWorker=()=>find('.extended .entry').filter({has:find('.where').filter({hasText:'建筑工人 1'})}).nth(1)
      const nextBefore=await nextFirstWorker().textContent()
      assert.match(await nextFirstWorker().locator('.starts').textContent(),/12:53/)
      await fit([1280,320,390])
      await first.locator('.useTickets').click()
      await first.waitFor({state:'detached'})
      assert.equal(await find('dialog[open]').count(),0)
      const after=await save()
      assert.equal(after.wallet.tickets,96)
      assert.equal(after.wallet.reserve,84)
      assert.equal(after.wallet.history.length,1)
      assert.equal(after.wallet.history[0].tickets,4)
      assert.deepEqual(item(after,758),{...item(initial,758),endsAt:at('12:53')})
      assert.equal(item(after,758).inProgress,true)
      assert.deepEqual(after.instances.filter(i=>i.id!==758),initial.instances.filter(i=>i.id!==758))
      assert.deepEqual(after.history,initial.history)
      const nextAfter=await nextFirstWorker().textContent()
      assert.ok(nextAfter.length>0)
      assert.match(await nextFirstWorker().locator('.starts').textContent(),/12:53/)
      const remaining=await advice()
      assert.ok(!remaining.some(([id])=>id===758))
      assert.equal(remaining.reduce((n,r)=>n+r[2],0),12)
      assert.ok(remaining.some(([id,,n])=>id===761&&n===12))
      assert.match(await find('.queueUsed .appliedBoost').innerText(),/已记录 4 张/)
      await page.reload()
      await queue()
      assert.deepEqual(await save(),after)
      assert.deepEqual(await advice(),remaining)
      assert.equal(await nextFirstWorker().textContent(),nextAfter)
      await button('加速记录').click()
      await modal('撤销').click()
      await modal('确认撤销').click()
      await first.waitFor()
      assert.deepEqual(await save(),before)
      assert.equal(await nextFirstWorker().textContent(),nextBefore)
    })
  await fixture('Immediate finish keeps level and XP pending, receipt is reversible',async({find,save,queue,modal,initial})=>{
    await queue()
    await find('.queueBoostSetup').click()
    await find('dialog [name=tickets]').fill('100')
    await find('dialog [name=reserve]').fill('86')
    await find('dialog input[aria-label="截止时间"]').fill('2026-12-31T10:37')
    await modal('保存库存与截止时间').click()
    const row=find('.ticketAdvice[data-id="758"]')
    assert.equal(await row.getAttribute('data-tickets'),'14')
    await row.locator('.useTickets').click()
    const updated=await save()
    assert.equal(updated.wallet.tickets,86)
    assert.equal(item(updated,758).endsAt,at('10:36'))
    assert.equal(item(updated,758).inProgress,true)
    assert.equal(item(updated,758).level,item(initial,758).level)
    assert.deepEqual(updated.history,initial.history)
    assert.deepEqual(updated.profile,initial.profile)
    assert.match(await find('.pendingNotice').innerText(),/待确认/)
    await find('.toast button').click()
    assert.equal((await save()).wallet.tickets,100)
    assert.deepEqual((await save()).instances,initial.instances)
  })
  await fixture('Explicit diamond quotes have their own review and expire on reload',async({find,save,queue,modal,page})=>{
    await queue()
    await find('.queueBoostSetup').click()
    await find('dialog [name=tickets]').fill('0')
    await find('dialog [name=useDiamonds]').check()
    await find('dialog [name=diamonds]').fill('50')
    await find('dialog [name=diamondLimit]').fill('45')
    await find('dialog [name=price765]').fill('41')
    await modal('24 小时').click()
    await modal('保存库存与截止时间').click()
    const row=find('.ticketAdvice[data-id="765"][data-diamonds="41"]')
    await row.waitFor()
    assert.equal(await row.locator('.useTickets').count(),0)
    await row.getByRole('button',{name:'核价并记录'}).click()
    assert.equal(await find('[name=usedDiamonds]').inputValue(),'41')
    await modal('取消').click()
    assert.equal((await save()).wallet.diamonds,50)
    await page.reload()
    await queue()
    assert.equal(await find('.ticketAdvice').count(),0)
    assert.equal((await save()).wallet.diamonds,50)
  })
}finally{await browser.close()}
