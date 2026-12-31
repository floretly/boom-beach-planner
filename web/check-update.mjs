import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'

const url=new URL('./dist/海岛升级助手.html',import.meta.url).href
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
  const p=await browser.newPage({offline:true,viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
  p.setDefaultTimeout(5500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  const now=Date.parse('2026-12-31T10:36:00+08:00')
  await p.clock.setFixedTime(new Date(now))
  const settings=p.getByRole('button',{name:'设置',exact:true})
  const dialog=p.getByRole('dialog')
  const button=name=>dialog.getByRole('button',{name,exact:true})
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('island-xp:planner:v5')).state)
  const notice=p.locator('.updateNotice')
  const open=async()=>{
    await settings.click()
    await dialog.locator('.updateMenu').filter({hasText:'当前 v1.0.3'}).click()
    await dialog.getByText('应用更新',{exact:true}).waitFor()
    await dialog.getByText(/当前版本 v1.0.3/).waitFor()
  }
  const close=async()=>{await button('关闭').click();await dialog.waitFor({state:'hidden'})}
  const layout=async()=>{
    for(const width of [320,1280,390]){
      await p.setViewportSize({width,height:width<600?740:900})
      const overflow=await p.evaluate(()=>Array.from(document.querySelectorAll(
        'html,body,dialog,.updateBody,.updateBody *,.updateNotice,.updateNotice *'))
        .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)
        .map(el=>[el.className||el.tagName,el.clientWidth,el.scrollWidth]))
      assert.deepEqual(overflow,[],'update UI overflow at '+width+'px')
    }
  }

  await p.goto(url)
  await settings.click()
  await dialog.waitFor()
  assert.equal(await dialog.getByText('检查更新').count(),0)
  assert.equal(await notice.count(),0)
  await close()
  const original=await saved()

  // Synchronous snapshot, native events, user actions recorded independently.
  await p.addInitScript(()=>{
    const state={current:'1.0.3',phase:'idle',latest:'',notes:'',bytes:0,progress:0,
      automatic:true,canInstall:false,message:'',lastCheck:0}
    window.calls=[]
    window.pushUpdate=(patch,emit=true)=>{
      Object.assign(state,patch)
      if(emit)window.dispatchEvent(new Event('island-update'))
    }
    window.IslandUpdates={
      snapshot:()=>JSON.stringify(state),
      check(){window.calls.push('check');window.pushUpdate({phase:'checking',message:''})},
      auto(value){window.calls.push(['auto',value]);window.pushUpdate({automatic:value})},
      download(){window.calls.push('download');window.pushUpdate({phase:'downloading',message:'',progress:0})},
      install(){window.calls.push('install')},
      browser(){window.calls.push('browser')},
      permission(){window.calls.push('permission')}
    }
  })
  const push=patch=>p.evaluate(v=>window.pushUpdate(v),patch)
  const calls=()=>p.evaluate(()=>window.calls)
  await p.reload()
  await open()
  await dialog.getByText('正在检查更新').waitFor()
  assert.deepEqual(await calls(),['check'])
  await push({phase:'error',message:'网络不可用，请稍后再试。'})
  await dialog.getByText('检查更新失败').waitFor()
  await dialog.getByText('网络不可用，请稍后再试。').waitFor()
  await button('重新检查').click()
  await push({phase:'current',lastCheck:now})
  await dialog.getByText('已是最新版本').waitFor()
  const auto=dialog.getByRole('checkbox',{name:'自动检查更新'})
  assert.equal(await auto.isChecked(),true)
  await auto.click()
  assert.equal(await auto.isChecked(),false)
  await button('GitHub 发布页').click()
  assert.deepEqual(await calls(),['check','check',['auto',false],'browser'])
  await close()

  const offer={phase:'available',latest:'v1.0.4',lastCheck:now,bytes:1234567,
    notes:'升级规划改进\n<img src="https://invalid/" onerror="alert(1)">'+('x'.repeat(320))}
  await push(offer)
  await notice.getByText('发现新版本 v1.0.4').waitFor()
  assert.equal(await dialog.count(),0)
  await layout()
  await notice.getByRole('button',{name:'24 小时后再提醒'}).click()
  await notice.waitFor({state:'hidden'})
  await p.reload()
  await settings.waitFor()
  await push(offer)
  await settings.click()
  await dialog.getByText(/新版 v1.0.4/).waitFor()
  await close()
  assert.equal(await notice.count(),0,'same version must remain snoozed on reload')
  await push({latest:'1.0.5'})
  await notice.getByText('发现新版本 v1.0.5').waitFor()
  await push({latest:'1.0.4'})
  await notice.waitFor({state:'hidden'})
  await p.clock.setFixedTime(new Date(now+86400000))
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await notice.getByText('发现新版本 v1.0.4').click()
  assert.equal(await dialog.locator('.releaseNotes p').textContent(),offer.notes)
  assert.equal(await dialog.locator('.releaseNotes img').count(),0)
  await layout()

  await push({phase:'error',message:'检查失败，已保留上次版本。'})
  await button('重新检查').waitFor()
  await dialog.getByText('发现新版本 v1.0.4').waitFor()
  assert.equal(await button('下载更新').count(),0)
  await button('重新检查').click()
  await push({phase:'available',notes:'建筑和研究所的升级规划更清晰。\n优化了资源显示。',message:''})
  await button('下载更新').waitFor()
  if(process.env.UPDATE_PREVIEW)await p.screenshot({path:'dist/update-preview.png',animations:'disabled'})
  assert.deepEqual(await calls(),['check'])
  await button('下载更新').click()
  await push({progress:42})
  await dialog.getByText('42%').waitFor()
  await push({progress:105})
  await dialog.getByText('100%').waitFor()
  await close()
  await open()
  assert.deepEqual(await calls(),['check','download'],'reopening while downloading cannot restart a check')
  await push({phase:'available',message:'下载中断，请重试。'})
  await dialog.getByText('下载中断，请重试。').waitFor()
  await button('下载更新').click()
  await push({phase:'ready',canInstall:false})
  assert.equal(await button('确认安装').count(),0)
  await layout()
  await button('允许安装此来源').click()
  await p.evaluate(()=>{
    window.pushUpdate({canInstall:true},false)
    window.dispatchEvent(new Event('focus'))
  })
  await button('确认安装').waitFor()
  await close()
  await open()
  assert.deepEqual(await calls(),['check','download','download','permission'])
  await button('确认安装').click()
  assert.deepEqual(await calls(),['check','download','download','permission','install'])
  await push({message:'无法启动安装程序。'})
  await dialog.getByText('无法启动安装程序。').waitFor()
  await close()
  assert.deepEqual(await saved(),original,'app updates changed planner save')
  assert.deepEqual(errors,[])
  console.log('Update UI passed offline: browser, bridge, retry, snooze, download, permission, install, storage, 320/390/1280px')
}finally{
  await browser.close()
}
