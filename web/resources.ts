import {BUILDING_MAP,RESEARCH_MAP} from './catalog'

export type Material='wood'|'stone'|'iron'|'gold'
export type Cost={material:Material;amount:number}
export const resourceName:Record<Material,string>={wood:'木材',stone:'石材',iron:'钢材',gold:'金币'}

// Read the destination level of this row. A queued upgrade can be several
// levels ahead of the currently saved building.
export function costOf(key:string,to:number):Cost[]{
 if(!Number.isInteger(to)||to<1)return []
 const building=BUILDING_MAP.get(key)?.levels[to-1]
 if(building){
   const [,,,wood,stone,iron]=building
   const rows:Cost[]=[{material:'wood',amount:wood},{material:'stone',amount:stone},{material:'iron',amount:iron}]
   return rows.filter(row=>row.amount>0)
 }
 const research=RESEARCH_MAP.get(key)?.levels[to-1]
 return research&&research[3]>0?[{material:'gold',amount:research[3]}]:[]
}

const numbers=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0})
export function showAmount(amount:number,full=false):string{
 if(!full&&amount>=10000&&amount%100===0)return amount/10000+'万'
 return numbers.format(amount)
}

