import images from './building-images.json'

// Entries mark the start of each available appearance. Where a version is
// missing, keep an illustration of the same building, never another defense.
const sets=new Map(Object.entries(images).map(([key,files])=>{
 const stages=Object.entries(files).map(([first,image])=>({first:Number(first),image}))
 stages.sort((a,b)=>b.first-a.first)
 return [key,stages] as const
}))

export function buildingImage(key:string,level?:number|null):string|undefined{
 const stages=sets.get(key)
 if(!stages)return
 return (stages.find(s=>s.first<=(level??0))??stages[stages.length-1])?.image
}
