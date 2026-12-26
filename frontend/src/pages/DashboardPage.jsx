import DashboardFinance from '../components/DashboardFinance'
import {useEffect,useState} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {Users,Wallet,Clock,ClipboardList,CalendarDays,CalendarRange,CalendarClock,Gem,ArrowRight,CarFront,House,UserRound,CircleDollarSign} from 'lucide-react'
import SummaryCard from '../components/SummaryCard'
import {PageHeading,Panel} from '../components/ui'
import {getDashboard} from '../services/api'

const money=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(value||0))

const productIcons=[CalendarDays,CalendarRange,CalendarClock,Gem,CarFront,House,UserRound]
const tones=['green','blue','purple','gold','blue','green','purple']
const moduleLinks=[
 ['Customers','/customers','customers'],['Loan accounts','/loans','loans'],['Loan Approval','/loan-approvals','loanApproval'],
 ['Collections','/collections','collections'],['Gold loans','/gold-loans','goldLoans'],
 ['Due payments','/dues','dues'],['Transactions','/transactions','transactions'],
 ['Expenses','/expenses','expenses'],['Reports','/reports','admin']
]

export default function DashboardPage({user}){
 const [summary,setSummary]=useState({customers:0,loans:0,principal:0,activeLoans:0,pendingLoans:0,approvedPendingLoans:0,rejectedLoans:0,products:[]})
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const navigate=useNavigate()
 const canOpen=moduleKey=>moduleKey==='admin'?user?.role==='ADMIN':user?.role==='ADMIN'||user?.modules?.includes(moduleKey)

 useEffect(()=>{
  const controller=new AbortController()
  getDashboard(controller.signal).then(setSummary).catch(err=>{
   if(!controller.signal.aborted)setError(err.response?.data?.message||'Could not load the dashboard summary.')
  }).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return ()=>controller.abort()
 },[])

 const productTotals=(summary?.products||[]).map((row,index)=>({
  product:row.product,
  index,
  amount:Number(row.principal||0),
  count:Number(row.loanCount||0)
 }))
 const largestProductTotal=Math.max(0,...productTotals.map(item=>item.amount))

 return <>
  <PageHeading eyebrow="Overview" title="Finance dashboard" description="Summary totals from your connected finance database."/>
  {error&&<p className="notice" role="alert">{error}</p>}
  <div className="section-title"><h2>Financial overview</h2><span>{loading?'Loading summary…':`${summary.customers} customers · ${summary.loans} loans`}</span></div>
  <div className="metric-grid">
   <SummaryCard title="Customers" amount={loading?'—':summary.customers.toLocaleString('en-IN')} detail="Saved customer records" icon={Users} tone="blue" onClick={canOpen('customers')?()=>navigate('/customers'):undefined}/>
   <SummaryCard title="Recorded principal" amount={loading?'—':money(summary.principal)} detail="All recorded amounts, not disbursed balance" icon={Wallet} tone="green" onClick={canOpen('loans')?()=>navigate('/loans'):undefined}/>
   <SummaryCard title="Active loans" amount={loading?'—':summary.activeLoans.toLocaleString('en-IN')} detail="Loans with Active status" icon={Clock} tone="gold" onClick={canOpen('loans')?()=>navigate('/loans?status=Active'):undefined}/>
   <SummaryCard title="Pending review" amount={loading?'—':summary.pendingLoans.toLocaleString('en-IN')} detail="Awaiting review or approval" icon={ClipboardList} tone="purple" onClick={canOpen('loanApproval')?()=>navigate('/loan-approvals'):canOpen('loans')?()=>navigate('/loans?status=Pending'):undefined}/>
   <SummaryCard title="Approved loans" amount={loading?'—':summary.approvedPendingLoans==null?'—':Number(summary.approvedPendingLoans).toLocaleString('en-IN')} detail="Approved, awaiting disbursement" icon={ClipboardList} tone="green" onClick={canOpen('loanApproval')?()=>navigate('/loan-approvals'):undefined}/>
   <SummaryCard title="Rejected loans" amount={loading?'—':summary.rejectedLoans==null?'—':Number(summary.rejectedLoans).toLocaleString('en-IN')} detail="Final rejection recorded" icon={ClipboardList} tone="red" onClick={canOpen('loanApproval')?()=>navigate('/loan-approvals'):undefined}/>
  </div>
  <div className="section-title"><h2>Loan portfolio</h2><span>Saved principal by product</span></div>
  <div className="metric-grid product-grid">{productTotals.length?productTotals.map(({product,index,amount,count})=>{const Icon=productIcons[index]||CircleDollarSign;return <SummaryCard key={product} title={product} amount={loading?'—':money(amount)} detail={`${count} saved accounts`} icon={Icon} tone={tones[index]||'blue'} onClick={
  String(product).trim().toLowerCase()==='gold loan'
    ? (canOpen('goldLoans')?()=>navigate('/gold-loans'):undefined)
    : (canOpen('loans')?()=>navigate('/loans?type='+encodeURIComponent(product)):undefined)
}/>}) : <p className="empty">No loan records found.</p>}</div>
  {user?.role === "ADMIN" && <DashboardFinance/>}
   <div className="dashboard-lower">
   <Panel title="Principal by loan type" subtitle="Calculated from saved loan records"><div className="bars">{productTotals.length?productTotals.map(({product,index,amount})=><div key={product}><div className="bar-label"><span>{product}</span><strong>{loading?'—':money(amount)}</strong></div><div className="bar-track"><div className={'bar-fill '+(tones[index]||'blue')} style={{width:largestProductTotal?100*amount/largestProductTotal+'%':'0%'}}/></div></div>):<p className="empty">No loan records found.</p>}</div></Panel>
   <Panel title="Available modules" subtitle="Open a module assigned to your account"><div className="module-access-links">{moduleLinks.filter(([, ,key])=>canOpen(key)).map(([label,path])=><Link key={path} className="text-link" to={path}>{label}<ArrowRight size={14}/></Link>)}</div></Panel>
  </div>
 </>
}
