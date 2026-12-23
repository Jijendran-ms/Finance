import {useCallback, useEffect, useRef, useState} from 'react'
import {CheckCircle2, XCircle, Clock, AlertCircle, RefreshCw, FileSearch, ShieldCheck} from 'lucide-react'
import {PageHeading, Panel, Button, Badge, DataTable, Field} from '../components/ui'
import SummaryCard from '../components/SummaryCard'
import SearchBar from '../components/SearchBar'
import {getLoanApprovals, decideLoanApproval, getLoanTermCompletionOptions, completeLoanTerms} from '../services/api'
import '../styles/loan-approval.css'

const statuses = [
 ['PENDING','Pending',Clock,'gold'],
 ['APPROVED','Approved',CheckCircle2,'green'],
 ['REJECTED','Rejected',XCircle,'red'],
 ['REVIEW_REQUIRED','Review required',AlertCircle,'purple']
]
const label = value => statuses.find(([code])=>code===value)?.[1] || value || '—'
const words = value => value ? String(value).replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase()) : '—'
const currency = value => value == null ? '—' : new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value))
const dateTime = value => {
 if(!value) return '—'
 const date = new Date(value)
 return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(date)
}

function CompleteTermsForm({loan,disabled,onComplete}){
 const [show,setShow]=useState(false)
 const [products,setProducts]=useState([])
 const [loading,setLoading]=useState(false)
 const [error,setError]=useState('')
 const [productId,setProductId]=useState('')
 const [tenure,setTenure]=useState(loan.loan_tenure==null?'':String(loan.loan_tenure))
 const [notes,setNotes]=useState('')
 const [confirmed,setConfirmed]=useState(false)
 const product=products.find(p=>String(p.id)===productId)
 async function open(){
  setShow(true);setLoading(true);setError('');setProducts([]);setProductId('');setConfirmed(false)
  try{
   const data=await getLoanTermCompletionOptions(loan.id)
   if(!Array.isArray(data.products))throw new Error('Unexpected response')
   setProducts(data.products)
  }catch(e){setError(e.response?.data?.message||'Could not load matching products.')}
  finally{setLoading(false)}
 }
 function submit(e){
  e.preventDefault()
  if(disabled||!product||!confirmed||!notes.trim()||!Number.isInteger(Number(tenure))||Number(tenure)<Number(product.min_tenure)||Number(tenure)>Number(product.max_tenure))return
  onComplete(loan,{loan_product_id:product.id,loan_tenure:Number(tenure),terms_version:product.terms_version,verification_notes:notes.trim(),confirmed_original_terms:confirmed})
 }
 if(!show)return <div className="approval-submit-row"><p>Missing saved terms must be verified before a final decision.</p><Button disabled={disabled} onClick={open}>Complete Loan Terms</Button></div>
 return <form className="approval-decision-form" onSubmit={submit}>
  <h3>Complete missing loan terms</h3>
  <p className="notice">Compare the original agreed terms against a matching active product. Do not use today's rates if they differ. The original loan ID, customer, product name and principal are unchanged.</p>
  {loading&&<p>Loading compatible products…</p>}
  {error&&<p role="alert" className="notice">{error} <Button variant="secondary" disabled={disabled||loading} onClick={open}>Retry</Button></p>}
  {!loading&&!error&&!products.length&&<p className="notice">No matching active product is compatible with this original application. Leave it under review until the original terms can be verified.</p>}
  <Field label="Matching product"><select value={productId} required disabled={disabled||loading||!products.length} onChange={e=>{setProductId(e.target.value);setConfirmed(false)}}><option value="">Select product</option>{products.map(p=><option key={p.id} value={String(p.id)}>{p.product_code} · {p.product_name}</option>)}</select></Field>
  {product&&<div className="approval-detail-grid">
   {[
    ['Original principal',currency(loan.principal_amount)],['Interest',product.interest_rate+'% / '+words(product.interest_period)],
    ['Interest method',words(product.interest_method)],['Repayment',words(product.repayment_frequency)],
    ['Allowed amount',currency(product.min_amount)+' – '+currency(product.max_amount)],
    ['Allowed tenure',product.min_tenure+' – '+product.max_tenure+' '+words(product.tenure_unit)],
    ['Processing fee',product.processing_fee_type==='FIXED'?currency(product.processing_fee):product.processing_fee+'%']
   ].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}
  </div>}
  <Field label={'Original tenure'+(product?' ('+words(product.tenure_unit)+')':'')}><input type="number" step="1" min={product?.min_tenure||1} max={product?.max_tenure} required value={tenure} disabled={disabled||!product||loan.loan_tenure!=null} onChange={e=>{setTenure(e.target.value);setConfirmed(false)}}/></Field>
  <Field label="Verification notes (required)"><textarea rows={3} required maxLength={500} value={notes} disabled={disabled||!product} onChange={e=>setNotes(e.target.value)} placeholder="Record the supporting original application or agreement reference."/></Field>
  <label className="approval-submit-row" style={{justifyContent:'flex-start'}}><input type="checkbox" required checked={confirmed} disabled={disabled||!product} onChange={e=>setConfirmed(e.target.checked)}/> I verified that the selected product terms and tenure match the original agreed loan terms.</label>
  <div className="approval-submit-row"><Button variant="secondary" disabled={disabled} onClick={()=>setShow(false)}>Cancel</Button><Button type="submit" disabled={disabled||loading||!product||!confirmed||!notes.trim()||!tenure}>Save verified terms</Button></div>
 </form>
}

function ApprovalDetails({loan, disabled, saving, onClose, onDecision,onComplete}){
 const [remarks,setRemarks]=useState('')
 const [choice,setChoice]=useState('')
 const t=loan.loan_terms
 const canAct=!disabled && (loan.can_approve || loan.can_reject)
 const available=choice==='APPROVED'?loan.can_approve:choice==='REJECTED'?loan.can_reject:false
 const details=[
  ['Customer',loan.customer_name],['Customer ID',loan.customer_code],
  ['Customer status',words(loan.customer_status)],['Loan category',loan.code_module==='GOLD'?'Gold loan':'Loan'],
  ['Loan product',loan.product],['Product code',t?.product_code],
  ['Loan amount',currency(loan.principal_amount)],['Tenure',loan.loan_tenure?loan.loan_tenure+' '+words(loan.loan_tenure_unit):'—'],
  ['Interest rate',t?.interest_rate==null?'—':t.interest_rate+'% / '+words(t.interest_period)],
  ['Interest method',words(t?.interest_method)],['Repayment frequency',words(t?.repayment_frequency)],
  ['Processing fee',t?.processing_fee==null?'—':t.processing_fee_type==='FIXED'?currency(t.processing_fee):t.processing_fee+'%'],
  ['Application created',dateTime(loan.created_at)],['Loan lifecycle status',words(loan.loan_status)]
 ]
 function submit(e){
  e.preventDefault()
  if(!canAct || !available || (choice==='REJECTED'&&!remarks.trim()))return
  onDecision(loan,choice,remarks.trim())
 }
 return <Panel title={'Review '+loan.record_code} subtitle="Saved loan application and product terms" action={<Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>}>
  <div className="approval-review">
   <div className="approval-review-status"><Badge>{label(loan.approval_status)}</Badge></div>
   <div className="approval-detail-grid">
    {details.map(([name,value])=><div key={name}><span>{name}</span><strong>{value??'—'}</strong></div>)}
   </div>
   <div className="approval-note"><span>Application notes</span><p>{loan.notes||'No notes provided.'}</p></div>
   {loan.terms_completion_id&&<div className="approval-note"><span>Terms verified by {loan.completed_by_name} · {dateTime(loan.completed_at)}</span><p>{loan.verification_notes}</p></div>}
   {loan.decision?<div className="approval-decision-record">
    <h3><ShieldCheck size={18}/> Recorded decision</h3>
    <div className="approval-detail-grid">
     <div><span>Decision</span><strong>{label(loan.decision)}</strong></div>
     <div><span>Reviewed by</span><strong>{loan.decided_by_name||'—'}</strong></div>
     <div><span>Decision time</span><strong>{dateTime(loan.decided_at)}</strong></div>
    </div>
    <div className="approval-note"><span>Remarks</span><p>{loan.decision_remarks||'No remarks recorded.'}</p></div>
   </div>:loan.approval_status==='REVIEW_REQUIRED'?(loan.can_complete_terms?<CompleteTermsForm loan={loan} disabled={disabled} onComplete={onComplete}/>:<p className="notice" role="status">This application is not eligible for automatic missing-terms completion. Leave it under separate review; approval and rejection are disabled.</p>):<>
    {loan.customer_status!=='ACTIVE'&&<p className="notice">The customer is inactive. You may reject this application, but cannot approve it.</p>}
    <form className="approval-decision-form" onSubmit={submit}>
     <Field label="Final decision"><select required value={choice} disabled={!canAct} onChange={e=>setChoice(e.target.value)}><option value="">Select decision</option><option value="APPROVED" disabled={!loan.can_approve}>Approve loan</option><option value="REJECTED" disabled={!loan.can_reject}>Reject loan</option></select></Field>
     <Field label={choice==='REJECTED'?'Rejection reason (required)':'Remarks (optional)'}><textarea value={remarks} onChange={e=>setRemarks(e.target.value)} maxLength={500} required={choice==='REJECTED'} disabled={!canAct} rows={3} placeholder={choice==='REJECTED'?'Enter rejection reason':'Enter review notes'}/></Field>
     <div className="approval-submit-row">
      <p>Final decisions cannot be changed. Approval does not disburse any money.</p>
      <Button type="submit" className={choice==='REJECTED'?'approval-reject-button':''} disabled={!canAct||!available||(choice==='REJECTED'&&!remarks.trim())}>{disabled?'Please wait…':choice==='REJECTED'?'Reject loan':choice==='APPROVED'?'Approve loan':'Record decision'}</Button>
     </div>
    </form>
   </>}
  </div>
 </Panel>
}

export default function LoanApprovalPage({user}){
 const canEdit=user?.role==='ADMIN'||user?.permissions?.loanApproval?.includes('edit')
 const [loans,setLoans]=useState([])
 const [loading,setLoading]=useState(true)
 const [loadError,setLoadError]=useState('')
 const [actionError,setActionError]=useState('')
 const [notice,setNotice]=useState('')
 const [query,setQuery]=useState('')
 const [status,setStatus]=useState('ALL')
 const [selectedId,setSelectedId]=useState(null)
 const [saving,setSaving]=useState(false)
 const busy=useRef(false)
 const reviewRef=useRef(null)
 useEffect(()=>{if(selectedId!==null)reviewRef.current?.scrollIntoView({block:"start"})},[selectedId])

 const load=useCallback(signal=>Promise.resolve().then(()=>getLoanApprovals(signal)).then(data=>{
  if(signal?.aborted)return
  if(!Array.isArray(data))throw new Error('Unexpected response')
  setLoans(data);setLoadError('')
 }).catch(error=>{
  if(!signal?.aborted)setLoadError(error.response?.data?.message||'Unable to load loan approvals. Verify the backend and sign-in.')
 }).finally(()=>{
  if(!signal?.aborted)setLoading(false)
 }),[])
 useEffect(()=>{
  const controller=new AbortController()
  load(controller.signal)
  return ()=>controller.abort()
 },[load])
 const refresh=async()=>{
  if(busy.current||loading)return
  setLoading(true);setLoadError('');setActionError('')
  await load()
 }

 const selected=loans.find(loan=>loan.id===selectedId)
 const filtered=loans.filter(loan=>{
  const needle=query.trim().toLowerCase()
  const searchable=[loan.record_code,loan.customer_name,loan.customer_code,loan.product,loan.loan_terms?.product_code].join(' ').toLowerCase()
  return (status==='ALL'||loan.approval_status===status)&&(!needle||searchable.includes(needle))
 })
 const count=code=>loans.filter(loan=>loan.approval_status===code).length
 function open(loan){setSelectedId(loan.id);setActionError('');setNotice('')}
 async function complete(loan,body){
  if(!canEdit||busy.current||loading||loadError||!loan.can_complete_terms)return
  if(!window.confirm('Save verified original terms for '+loan.record_code+'? The completion will be recorded and cannot be edited here.'))return
  busy.current=true;setSaving(true);setActionError('');setNotice('')
  try{
   const result=await completeLoanTerms(loan.id,body)
   setNotice(result.message)
   setLoans(current=>current.map(row=>row.id===loan.id?{...row,can_complete_terms:false}:row))
  }catch(e){setActionError(e.response?.data?.message||'Could not confirm completion. Refresh before retrying.')}
  finally{await load();busy.current=false;setSaving(false)}
 }
 async function decide(loan,decision,remarks){
  if(!canEdit||busy.current||loading||loadError||loan.decision)return
  if(decision==='APPROVED'&&!loan.can_approve)return
  if(decision==='REJECTED'&&(!loan.can_reject||!remarks))return
  if(!window.confirm('Record final '+decision.toLowerCase()+' decision for '+loan.record_code+'? This cannot be undone.'))return
  busy.current=true;setSaving(true);setActionError('');setNotice('')
  try {
   const result=await decideLoanApproval(loan.id,{decision,remarks,terms_version:loan.loan_terms.terms_version})
   setNotice(result.message)
   // Disable further action immediately, even if refreshing the server record fails.
   setLoans(current=>current.map(row=>row.id===loan.id?{...row,decision:result.approval_status,decision_remarks:remarks,approval_status:result.approval_status,can_approve:false,can_reject:false}:row))
  }catch(error){
   setActionError(error.response?.data?.message||'Decision could not be confirmed. Check the refreshed list before retrying.')
  }finally{
   await load()
   busy.current=false;setSaving(false)
  }
 }
 const columns=[
  {key:'record_code',label:'Loan ID'},
  {key:'customer_name',label:'Customer',render:r=><div className="approval-customer-cell"><strong>{r.customer_name}</strong><small>{r.customer_code}</small></div>},
  {key:'product',label:'Product'},
  {key:'principal_amount',label:'Loan amount',render:r=>currency(r.principal_amount)},
  {key:'loan_tenure',label:'Tenure',render:r=>r.loan_tenure?r.loan_tenure+' '+words(r.loan_tenure_unit):'—'},
  {key:'approval_status',label:'Approval status',render:r=><Badge>{label(r.approval_status)}</Badge>},
  {key:'decided_by_name',label:'Reviewed by',render:r=>r.decided_by_name||'—'},
  {key:'action',label:'Action',render:r=><Button variant="secondary" disabled={saving||loading||Boolean(loadError)} onClick={()=>open(r)}><FileSearch size={15}/>{r.decision?'View':'Review'}</Button>}
 ]

 return <>
  <PageHeading title="Loan Approval" description="Review loan applications, verify saved terms and record a final approval decision." action={<Button variant="secondary" disabled={loading||saving} onClick={refresh}><RefreshCw size={16}/> Refresh</Button>}/>
  <div className="metric-grid approval-overview">
   {statuses.map(([code,name,Icon,tone])=><SummaryCard key={code} title={name} amount={loading||loadError?'—':count(code).toLocaleString('en-IN')} detail="Applications" icon={Icon} tone={tone} onClick={loading||saving||loadError?undefined:()=>setStatus(code)}/>)}
  </div>
  {loadError&&<p className="notice" role="alert">{loadError}</p>}
  {actionError&&<p className="notice" role="alert">{actionError}</p>}
  {notice&&<p className="notice" role="status">{notice}</p>}
  {selected&&<div ref={reviewRef} className="approval-review-anchor"><ApprovalDetails key={selected.id+':'+selected.approval_status} loan={selected} disabled={!canEdit||saving||loading||Boolean(loadError)} saving={saving} onClose={()=>setSelectedId(null)} onDecision={decide} onComplete={complete}/></div>}
  <Panel title="Loan applications" subtitle={loading?'Loading applications…':filtered.length+' matching applications'}>
   <div className="filters">
    <SearchBar value={query} onChange={setQuery} placeholder="Search loan, customer or product"/>
    <select aria-label="Approval status" value={status} onChange={e=>setStatus(e.target.value)}><option value="ALL">All statuses</option>{statuses.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select>
   </div>
   {loading?<p className="empty">Loading loan applications…</p>:<DataTable rows={filtered} columns={columns} empty="No matching loan applications."/>}
  </Panel>
 </>
}
