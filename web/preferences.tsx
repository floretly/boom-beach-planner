import React, { useRef, useState } from 'react'
import { ArrowCounterClockwise, CaretRight, DownloadSimple, SlidersHorizontal, UploadSimple, UserCircle } from '@phosphor-icons/react'
import { getDef, Modal, modeCopy, modes, pad, research, type Sheet, type UI } from './shared'
import { backupJSON, initial, parseBackup } from './storage'
import { UpdateMenu } from './updates'
import { ReminderLink } from './reminders'
declare global {
  interface Window { IslandBackup?: { exportJson(name:string, json:string): void } }
}
import type { State } from './engine'

function Actions({ui, submit='保存', back=false}:{ui:UI; submit?:string; back?:boolean}) {
  return <div className="actions">
    <button type="button" className="secondary" onClick={()=>ui.open(back ? {type:'settings'} : null)}>取消</button>
    <button className="primary" type="submit">{submit}</button>
  </div>
}

function Profile({ui, xpOnly}:{ui:UI;xpOnly:boolean}) {
  const {profile:p,instances} = ui.state
  const hq = instances.find(i=>i.buildingKey==='headquarters')
  const armory = instances.find(i=>i.buildingKey==='armory')
  const busy = instances.filter(i=>i.inProgress && !research(i.buildingKey)).length
  const [error,setError] = useState('')
  function save(e:React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const xpToNext = data.get('xp') ? Number(data.get('xp')) || null : null
    const profile = {...p, xpToNext}
    if (xpOnly) return ui.change({...ui.state,profile},xpToNext ? '已更新升级预测' : '已清除剩余经验')
    profile.name = String(data.get('player')).trim()
    if (!profile.name) return setError('请输入玩家昵称。')
    profile.playerLevel = Number(data.get('level'))
    profile.builders = Number(data.get('builders'))
    if (!hq?.inProgress) profile.hqLevel = Number(data.get('headquarters'))
    const items = instances.map(i=>i.inProgress && (i.worker??0)>profile.builders ? {...i,worker:null} : i)
    for (const key of ['headquarters','armory']) {
      const index = items.findIndex(i=>i.buildingKey===key)
      const item = items[index]
      if (item?.inProgress) continue
      const level = data.get(key) ? Number(data.get(key)) : null
      if (item) items[index] = {...item,level}
      else if (level!==null) items.push({id:Math.max(0,...items.map(i=>i.id))+1, buildingKey:key, level, inProgress:false, endsAt:null, remainingMinutes:null})
    }
    ui.change({...ui.state, profile, instances:items},'玩家档案已更新')
  }
  return <Modal title={xpOnly ? '升级还差多少经验' : '编辑玩家档案'} onClose={()=>ui.open(null)}>
    <form className="form" onSubmit={save}>
      {!xpOnly && <>
        <label className="field">玩家昵称<input name="player" defaultValue={p.name} maxLength={100} required/></label>
        <div className="pair">
          <label className="field">玩家等级<input name="level" type="number" inputMode="numeric" defaultValue={p.playerLevel} min={1} max={99} required/></label>
          <label className="field">建筑工人数<select name="builders" defaultValue={p.builders}>
            {[1,2,3,4].map(n=><option key={n} value={n} disabled={busy>n}>{n} 名</option>)}
          </select></label>
        </div>
        <div className="pair">
          <label className="field">司令部等级<input name="headquarters" type="number" inputMode="numeric" min={1} max={getDef('headquarters').levels.length} disabled={hq?.inProgress} defaultValue={p.hqLevel} required/></label>
          <label className="field">研究所等级<input name="armory" type="number" inputMode="numeric" min={0} max={getDef('armory').levels.length} disabled={armory?.inProgress} defaultValue={armory?.level??''} placeholder="未录入"/></label>
        </div>
        {(hq?.inProgress || armory?.inProgress) && <div className="note">正在升级的建筑暂时无法修改等级。</div>}
      </>}
      <label className="field">{xpOnly ? `升到 ${p.playerLevel+1} 级还差的经验` : '距下一级经验（选填）'}
        <input type="number" name="xp" inputMode="numeric" min={1} max={100000} defaultValue={p.xpToNext || ''} placeholder="填写经验差值"/>
      </label>
      <div className="note">填入后，按建筑和研究的完工时间合并计算升级时间。留空即可关闭预测。</div>
      {error && <div role="alert" className="error">{error}</div>}
      <Actions ui={ui}/>
    </form>
  </Modal>
}

// Daily clock values are Beijing minutes, irrespective of the device time zone.
function hhmm(minutes:number) {
  return pad(Math.floor(minutes/60))+':'+pad(minutes%60)
}

function minutes(value:string) {
  return Number(value.slice(0,2))*60 + Number(value.slice(3,5))
}

function Strategy({ui}:{ui:UI}) {
  const p = ui.state.profile
  const [mode,setMode] = useState(p.mode)
  const [sleep,setSleep] = useState(hhmm(p.sleepTime??1380))
  const [wake,setWake] = useState(hhmm(p.wakeTime??540))
  const same = mode==='sleep' && sleep!=='' && sleep===wake
  return <Modal title="规划策略" onClose={()=>ui.open(null)}>
    <form className="form" onSubmit={e=>{
      e.preventDefault()
      if (same || (mode==='sleep' && (!sleep || !wake))) return
      const values = new FormData(e.currentTarget)
      const profile = {
        ...p, mode, queueSteps:Number(values.get('steps')), offlineHours:Number(values.get('hours')??p.offlineHours),
        sleepTime:mode==='sleep' ? minutes(sleep) : p.sleepTime??1380,
        wakeTime:mode==='sleep' ? minutes(wake) : p.wakeTime??540,
      }
      ui.change({...ui.state,profile},'已按新策略重新规划')
    }}>
      <label className="field">推荐模式<select value={mode} onChange={e=>setMode(e.target.value as typeof mode)}>
        {Object.entries(modes).map(([value,name])=><option key={value} value={value}>{name}</option>)}
      </select></label>
      <div className="note">{modeCopy[mode]}</div>
      {mode==='sleep' && <>
        <div className="pair">
          <label className="field">睡觉时间<input type="time" lang="zh-CN" name="sleepTime" required step={60} value={sleep} onChange={e=>setSleep(e.target.value)} aria-invalid={same}/></label>
          <label className="field">起床时间<input type="time" lang="zh-CN" name="wakeTime" required step={60} value={wake} onChange={e=>setWake(e.target.value)} aria-invalid={same}/></label>
        </div>
        {same ? <div className="error" role="alert">睡觉和起床时间不能相同。</div> :
          sleep && wake && <div className="note">每天 {sleep} 至{sleep>wake ? '次日' : ''} {wake} 休息</div>}
      </>}
      {mode==='offline' && <label className="field">离线时长（小时）<input type="number" name="hours" inputMode="decimal" min={0.5} max={72} step="any" defaultValue={p.offlineHours} required/></label>}
      <label className="field">每条队列的推荐数量（3–30 项）<input type="number" name="steps" inputMode="numeric" min={3} max={30} defaultValue={p.queueSteps} required/></label>
      <Actions ui={ui} submit="应用策略"/>
    </form>
  </Modal>
}

function Settings({ui}:{ui:UI}) {
  const input = useRef<HTMLInputElement>(null)
  const [error,setError] = useState('')
  const p = ui.state.profile
  function exportFile() {
    try {
      const data = backupJSON(ui.state)
      const filename = '海岛升级备份-'+Date.now()+'.json'
      if (window.IslandBackup) {
        window.IslandBackup.exportJson(filename, data)
        setError('')
        return
      }
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([data],{type:'application/json'}))
      link.href = url
      link.download = filename
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),30000)
      setError('')
    } catch { setError('无法生成备份，请检查档案和等级数据。') }
  }
  async function importFile(e:React.ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (!file) return
    if (file.size > 1024*1024) return setError('请选择不超过 1 MB 的 JSON 备份文件。')
    try {
      const state = parseBackup(await file.text())
      if (input.current) ui.open({type:'restore',state,reset:false})
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法读取备份文件。')
    }
  }
  return <Modal title="设置" onClose={()=>ui.open(null)}>
    <form className="form" onSubmit={e=>e.preventDefault()}>
      <button className="menuRow" type="button" onClick={()=>ui.open({type:'profile'})}>
        <UserCircle/><span>玩家档案<small>{p.name} · Lv.{p.playerLevel} · {p.builders} 名工人</small></span><CaretRight/>
      </button>
      <button className="menuRow" type="button" onClick={()=>ui.open({type:'strategy'})}>
        <SlidersHorizontal/><span>规划策略<small>{modes[p.mode]} · {p.mode==='sleep' ?
          hhmm(p.sleepTime??1380)+'–'+hhmm(p.wakeTime??540)+' 休息' : `每条队列 ${p.queueSteps} 项`}</small></span><CaretRight/>
      </button>
      <ReminderLink ui={ui} menu/>
      {ui.updates&&<UpdateMenu ui={ui}/>}
      <button className="menuRow" type="button" onClick={exportFile}>
        <DownloadSimple/><span>导出备份<small>下载包含档案、等级与计时的 JSON 文件</small></span><CaretRight/>
      </button>
      <input ref={input} type="file" hidden accept=".json,application/json" onChange={importFile}/>
      <button className="menuRow" type="button" onClick={()=>input.current?.click()}>
        <UploadSimple/><span>导入备份<small>选择 JSON 文件，确认后恢复进度</small></span><CaretRight/>
      </button>
      {error && <div role="alert" className="error">{error}</div>}
      <button className="menuRow danger" type="button" onClick={()=>ui.open({type:'restore',state:initial(),reset:true})}>
        <ArrowCounterClockwise/><span>重置预览<small>恢复 2026/12/31 的初始存档</small></span><CaretRight/>
      </button>
      <div className="note">请在游戏里核对进度，再点「标记完成」。{!ui.reminders&&'关闭后没有系统提醒，重开仍会保留待确认项目。'}{window.IslandBackup?'进度仅保存在本机应用内。可导入网页版的 JSON 备份，卸载或换机前请先导出备份。':'进度只保存在此浏览器，换设备前请先导出备份。'}</div>
    </form>
  </Modal>
}

function Restore({ui,state,reset}:{ui:UI;state:State;reset:boolean}) {
  const verb = reset ? '重置' : '导入'
  return <Modal title={reset ? '重置预览？' : '导入这份备份？'} onClose={()=>ui.open(null)}>
    <form className="form" onSubmit={e=>{
      e.preventDefault()
      ui.change(state,reset ? '已恢复初始存档' : '已导入备份')
    }}>
      <div>{reset && '2026/12/31 · '}{state.profile.name} · Lv.{state.profile.playerLevel}<br/>
        {state.instances.length} 条记录，{state.instances.filter(i=>i.inProgress).length} 项进行中，{state.overrides.length} 条修正。</div>
      <div className="note">确认后将覆盖本机当前进度。已到预计时间的项目会保留为待确认。要保留当前数据，请先取消并导出备份。</div>
      <Actions ui={ui} submit={'确认'+verb} back/>
    </form>
  </Modal>
}

export function Preferences({ui,sheet}:{ui:UI;sheet:Sheet}) {
  switch (sheet.type) {
    case 'xp':
    case 'profile': return <Profile key={sheet.type} ui={ui} xpOnly={sheet.type==='xp'}/>
    case 'strategy': return <Strategy ui={ui}/>
    case 'settings': return <Settings ui={ui}/>
    case 'restore': return <Restore ui={ui} state={sheet.state} reset={sheet.reset}/>
    default: return null
  }
}
