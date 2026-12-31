import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await browser.newPage({offline:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',
    viewport:{width:390,height:844}})
  p.setDefaultTimeout(5500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const find=s=>p.locator(s)
  const button=name=>p.getByRole('button',{name,exact:true})
  const close=()=>find('dialog .modalTop button').click()
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
  const cost=(where,key,to)=>find(where+' .resourceCost[data-key="'+key+'"][data-to="'+to+'"]')
  const boom=(where,to)=>cost(where,'boomcannon',to)
  const amount=async (loc,expected)=>{
    await loc.waitFor({state:'visible'})
    const text=(await loc.innerText()).replace(/\s/g,'')
    for(const part of expected)assert.ok(text.includes(part),part+' missing in '+text)
    return text
  }
  const short8=['木材','95万','石材','85万','钢材','37万']
  const layout=async()=>{
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:width<600?844:960})
      const issues=await p.evaluate(()=>{
        const selector='html,body,.slots,.activity,.activityBody,.entry,dialog,.modalInside,.form,.taskSummary,.resourceCost,.resourceCost *'
        return Array.from(document.querySelectorAll(selector)).filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)
          .map(el=>[el.tagName,el.className,el.clientWidth,el.scrollWidth])
      })
      assert.deepEqual(issues,[],'overflow at '+width+' px')
    }
    await p.setViewportSize({width:390,height:844})
  }

  await p.clock.setFixedTime(new Date('2026-12-31T10:36:00+08:00'))
  await p.goto(url)
  await find('.running').first().waitFor()
  const initial=await saved()
  assert.equal(initial.wallet,undefined)
  await amount(boom('.running',13),['226万','227万'])
  const research=await amount(cost('.running.lab','r_cryoneer',3),['金币','760万'])
  assert.doesNotMatch(research,/木材|石材|钢材/)
  await layout()
  await find('.running.lab .activityBody').click()
  await amount(cost('dialog','r_cryoneer',3),['金币','760万'])
  await close()
  console.log('PASS Worker and lab costs use different resource types')

  await button('升级队列').click()
  await amount(boom('.entry',7),['85万','76万','33万'])
  await amount(boom('.entry',8),short8)
  await amount(boom('.entry',9),['135万','111万','70万'])
  await layout()
  await boom('.entry',8).click()
  await amount(boom('dialog',8),short8)
  assert.match(await boom('dialog',8).getAttribute('aria-label'),/木材95万，石材85万，钢材37万/)
  assert.match(await find('dialog .xp').innerText(),/54/)
  await layout()
  await close()
  await button('预览 100 张').click()
  await amount(boom('.entry',8),short8)
  assert.match(await find('.queueStats').innerText(),/\+761/)
  assert.match(await find('.queueBudget').innerText(),/99\s*张/)
  await button('退出试算').click()
  assert.deepEqual(await saved(),initial)
  console.log('PASS 7 to 8, adjacent levels, exact detail and unchanged 48-hour projection')

  await button('等级管理').click()
  const edit=()=>find('.rosterItem').filter({hasText:'巨型加农炮 #4'}).click()
  await edit()
  const current=find('dialog input[type=number]').first()
  assert.equal(await current.inputValue(),'6')
  await amount(boom('dialog',7),['85万','76万','33万'])
  await current.fill('7')
  await amount(boom('dialog',8),short8)
  await current.fill('23')
  assert.equal(await find('dialog .resourceCost').count(),0)
  await current.fill('')
  assert.equal(await find('dialog .resourceCost').count(),0)
  await close()
  assert.deepEqual(await saved(),initial)
  console.log('PASS Editing updates only the preview, with no invented costs for max or unknown levels')

  // Exercise a real handoff and start form inside this isolated browser profile.
  await edit()
  await current.fill('7')
  await button('保存修改').click()
  await button('升级概览').click()
  await button('升级下一个').first().click()
  await button('换一个').click()
  const choices=find('dialog select')
  const building=await choices.locator('option').evaluateAll(options=>
    options.find(o=>o.textContent.includes('巨型加农炮 #4')).value)
  await choices.selectOption(building)
  await amount(boom('dialog',8),short8)
  await layout()
  await button('只确认完成').click()
  await button('等级管理').click()
  await edit()
  await button('记录开始').click()
  await amount(boom('dialog',8),short8)
  await button('确认已开始').click()
  await button('升级概览').click()
  await amount(boom('.running',8),short8)
  const after=await saved()
  assert.equal(after.wallet,undefined)
  assert.deepEqual(Object.keys(after).sort(),[...Object.keys(initial),'history'].sort())
  assert.equal(after.history.length,1)
  assert.equal(after.instances.find(x=>x.id===Number(building)).level,7)
  assert.equal(after.instances.find(x=>x.id===Number(building)).inProgress,true)
  assert.deepEqual(errors,[])
  console.log('PASS Alternate choice, start and running cards across device sizes')
}finally{await browser.close()}
