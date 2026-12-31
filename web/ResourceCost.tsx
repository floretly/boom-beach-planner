import {costOf,resourceName,showAmount,type Material} from './resources'

const art:Record<Material,React.ReactNode>={
 wood:<><path d="M2 9 13 3q7-1 9 7l-1 4-11 7-6-3z" fill="#A55C26"/><path d="m3 9 10-6q4-1 7 3L9 13Z" fill="#E8A04B"/><path d="m10 15 10-6m-8 9 8-5" stroke="#784220" strokeWidth="1.5"/><ellipse cx="6.7" cy="14.7" rx="5" ry="6.5" transform="rotate(-32 6.7 14.7)" fill="#FFD58D" stroke="#A75C27" strokeWidth="1.5"/><path d="M8 18c-3 0-6-6-2-6 2 0 3 4 1 3" fill="none" stroke="#B36D32" strokeWidth="1.4"/></>,
 stone:<><path d="m1 15 4-9 10-3 7 6 1 9-9 3-10-1Z" fill="#78899C"/><path d="m1 15 4-9 10-3 3 5-9 4-4 6Z" fill="#B6C6D2"/><path d="m9 12 9-4-3 9-10 1Z" fill="#91A3B7"/><path d="m15 17 7-8 1 9-9 3Z" fill="#53647A"/></>,
 iron:<><path fill="#344A64" d="m1 13 12-8 8 1 2 6-12 8-9-1Z"/><path fill="#91ADD0" d="m2 12 11-8 7 1-11 8Z"/><path fill="#5879A0" d="m9 13 11-8 2 6-11 8Z"/><path d="m2 12 7 1 2 6-10-1Z" fill="#46617F"/><path d="m8 12 11-7" stroke="#D8EAFF" strokeWidth="2"/></>,
 gold:<><circle cx="12" cy="12.5" r="10" fill="#C37A05"/><circle cx="12" cy="11" r="9" fill="#FFD044" stroke="#E8A112" strokeWidth="1.4"/><circle cx="12" cy="11" r="6" fill="#F5AC1B" stroke="#FFF0A5" strokeWidth="1.4"/><path fill="#FFEA86" d="m12 6 3 5-3 5-3-5Z"/></>
}

export function ResourceCost({item,full=false}:{item:{key:string;to:number;from?:number|null;inProgress?:boolean};full?:boolean}){
 const {key,to,from,inProgress}=item
 if(from===null)return null
 const costs=costOf(key,to)
 if(!costs.length)return null
 const caption=inProgress?'本次开工花费':'升级所需资源'
 return <span className={'resourceCost'+(full?' costDetail':'')} data-key={key} data-to={to}
   aria-label={caption+'，'+costs.map(r=>resourceName[r.material]+showAmount(r.amount,true)).join('，')}>
    {full&&<span className="costCaption">{caption}</span>}
    {costs.map(({material,amount})=><span key={material} className={'costPart '+material} data-amount={amount}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{art[material]}</svg>
      <span>{resourceName[material]}</span> <b>{showAmount(amount,full)}</b>
    </span>)}
 </span>
}

