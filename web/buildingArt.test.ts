import {test,expect} from 'bun:test'
import {existsSync} from 'node:fs'
import {BUILDINGS,RESEARCH} from './catalog'
import {buildingImage} from './buildingArt'
import images from './building-images.json'

test('每类建筑都有独立配图，所有可选等级都能显示，研究项目不使用建筑图',()=>{
 expect(Object.keys(images).sort()).toEqual(BUILDINGS.map(x=>x.key).sort())
 const owners=new Map<string,string>()
 for(const {key,levels} of BUILDINGS){
   for(let level=0;level<=levels.length;level++){
     const image=buildingImage(key,level)!
     expect(image).toBeTruthy()
     expect(owners.get(image)??key).toBe(key)
     owners.set(image,key)
   }
   expect(buildingImage(key,null)).toEqual(buildingImage(key,1))
 }
 for(const file of owners.keys())expect(existsSync(new URL('./buildings/'+file,import.meta.url))).toBe(true)
 for(const item of RESEARCH)expect(buildingImage(item.key,1)).toBeUndefined()
 expect(buildingImage('unknown',1)).toBeUndefined()
})

test('小加农炮、巨型加农炮与狙击塔按图鉴等级切换',()=>{
 expect(buildingImage('boomcannon',7)).toBe('boom_cannon_lvl7.webp')
 expect(buildingImage('boomcannon',8)).toBe('boom_cannon_lvl8.webp')
 expect(buildingImage('boomcannon',14)).toBe(buildingImage('boomcannon',13))
 expect(buildingImage('cannon',15)).not.toBe(buildingImage('cannon',16))
 expect(buildingImage('cannon',2)).toBe(buildingImage('cannon',3))
 expect(buildingImage('cannon',18)).toBe(buildingImage('cannon',16))
 expect(buildingImage('sniper',14)).not.toBe(buildingImage('sniper',15))
})
