import {test,expect} from 'bun:test'
import {BUILDINGS,RESEARCH} from './catalog'
import {costOf,showAmount} from './resources'

test('巨型加农炮的材料按目标等级查找，连续升级互不覆盖',()=>{
 const costs=[7,8,9].map(to=>costOf('boomcannon',to).map(x=>x.amount))
 expect(costs).toEqual([[850000,760000,330000],[950000,850000,370000],[1350000,1110000,700000]])
 expect(costOf('boomcannon',8).map(x=>x.material)).toEqual(['wood','stone','iron'])
 expect(costOf('r_cryoneer',3)).toEqual([{material:'gold',amount:7600000}])
})

test('逐项核对花费，未解锁、未知和满级不显示虚构的零值',()=>{
 for(const d of BUILDINGS)for(const [i,row] of d.levels.entries()){
   expect(costOf(d.key,i+1).map(c=>c.amount)).toEqual(row.slice(3).filter(n=>n>0))
 }
 for(const d of RESEARCH)for(const [i,row] of d.levels.entries()){
   expect(costOf(d.key,i+1)).toEqual(row[3]?[{material:'gold',amount:row[3]}]:[])
 }
 for(const d of [...BUILDINGS,...RESEARCH])expect(costOf(d.key,d.levels.length+1)).toEqual([])
 expect(costOf('unknown',10)).toEqual([])
 expect(costOf('boomcannon',0)).toEqual([])
})

test('资源满一万按万显示，不舍入或补零，不满一万保留原数',()=>{
 expect(showAmount(10000)).toBe('1万')
 expect(showAmount(950000)).toBe('95万')
 expect(showAmount(850000)).toBe('85万')
 expect(showAmount(370000)).toBe('37万')
 expect(showAmount(19500)).toBe('1.95万')
 expect(showAmount(2970001)).toBe('297.0001万')
 expect(showAmount(9500)).toBe('9,500')
})
