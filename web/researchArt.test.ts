import {test,expect} from 'bun:test'
import {readFileSync} from 'node:fs'
import {RESEARCH} from './catalog'
import images from './research-images.json'

test('研究项目都有独立的离线图，新增条目时同步检查配图',()=>{
 expect(Object.keys(images).sort()).toEqual(RESEARCH.map(c=>c.key).sort())
 const files=Object.values(images)
 expect(new Set(files).size).toBe(RESEARCH.length)
 for(const file of files){
   const bytes=readFileSync(new URL('./research/'+file,import.meta.url))
   expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a')
 }
})

test('图鉴条目对应震爆弹、烟雾弹和三种不同地雷',()=>{
 // Beachapedia lists "smoke" under Stun and "smokescreen" under Smoke.
 expect(images.r_shockbomb).toBe('icon_ability_smoke.png')
 expect(images.r_smoke).toBe('icon_ability_smokescreen.png')
 expect(images.r_mine).toBe('mine_personel_big.png')
 expect(images.r_boommine).toBe('mine_tank_big.png')
 expect(images.r_shockmine).toBe('mine_shock_big.png')
})
