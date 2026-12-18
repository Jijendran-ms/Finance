import { ArrowUpRight } from 'lucide-react'
export default function SummaryCard({title,amount,detail,icon:Icon,tone='navy',onClick}) {
  const className='metric-card '+tone
  const content=<><div className="metric-top"><div className="metric-icon"><Icon size={20}/></div>{onClick&&<ArrowUpRight size={17} className="metric-arrow"/>}</div><p>{title}</p><strong>{amount}</strong><span>{detail}</span></>
  return onClick?<button type="button" className={className} onClick={onClick}>{content}</button>:<article className={className}>{content}</article>
}
