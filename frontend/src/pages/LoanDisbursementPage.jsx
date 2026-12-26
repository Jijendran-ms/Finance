import {useCallback, useEffect, useRef, useState} from 'react'
import {AlertCircle, Banknote, CheckCircle2, Clock, FileSearch, HandCoins, RefreshCw} from 'lucide-react'
import {PageHeading, Panel, Button, DataTable, Field} from '../components/ui'
import SummaryCard from '../components/SummaryCard'
import SearchBar from '../components/SearchBar'
import {getLoanDisbursements, recordLoanDisbursement} from '../services/api'
import DisbursementExportActions from '../components/DisbursementExportActions'
import '../styles/loan-disbursement.css'

const statuses = [
 ['READY','Ready for disbursement','amber'],
 ['DISBURSED','Disbursed','green'],
 ['REVIEW_REQUIRED','Review required','red']
]
const modes = [
 ['CASH','Cash'], ['BANK_TRANSFER','Bank transfer'], ['UPI','UPI'], ['CHEQUE','Cheque']
]
const words = value => value ? String(value).replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase()) : '—'
const modeLabel = value => modes.find(([code])=>code===value)?.[1] || '—'
const paise = value => {
 const match=String(value??'').match(/^(\d+)(?:\.(\d{1,2}))?$/)
 return match?BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')):null
}
const grouped = new Intl.NumberFormat('en-IN',{maximumFractionDigits:0})
const displayPaise = value => value===null?'—':'₹'+grouped.format(value/100n)+'.'+String(value%100n).padStart(2,'0')
const currency = value => displayPaise(paise(value))
function total(rows,key){
 let sum=0n
 for(const row of rows){
  const value=paise(row[key])
  if(value===null)return '—'
  sum+=value
 }
 return displayPaise(sum)
}
function dateLabel(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '—'
 const date=new Date(value+'T00:00:00Z')
 if(Number.isNaN(date.getTime()))return '—'
 return new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'UTC'}).format(date)
}
function dateTime(value){
 if(!value)return '—'
 const date=new Date(value)
 return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(date)
}
function isReady(loan){
 return loan.disbursement_status==='READY' && loan.can_disburse===true && loan.loan_status==='PENDING' &&
  loan.approval_status==='APPROVED' && loan.customer_status==='ACTIVE' &&
  typeof loan.quote_version==='string' && /^[a-f0-9]{64}$/.test(loan.quote_version) &&
  paise(loan.approved_amount)!==null && paise(loan.processing_fee_amount)!==null &&
  paise(loan.net_disbursement_amount)>0n &&
  typeof loan.approval_date==='string' && typeof loan.server_date==='string'
}
function Status({value}){
 const entry=statuses.find(([code])=>code===value)
 return <span className={'badge '+(entry?.[2]||'amber')}>{entry?.[1]||'Unknown'}</span>
}
function DetailGrid({entries}){
 return <div className="disbursement-detail-grid">
  {entries.map(([key,value])=><div key={key}><span>{key}</span><strong>{value??'—'}</strong></div>)}
 </div>
}
function PaymentDetails({loan,disabled,saving,canEdit,onClose,onRecord}){
 const [date,setDate]=useState('')
 const [mode,setMode]=useState('')
 const [reference,setReference]=useState('')
 const [remarks,setRemarks]=useState('')
 const [confirmed,setConfirmed]=useState(false)
 const t=loan.loan_terms
 const recorded=loan.disbursement_status==='DISBURSED'
 const ready=isReady(loan)
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=loan.approval_date&&date<=loan.server_date
 const validMode=modes.some(([code])=>code===mode)
 const validReference=mode==='CASH'||Boolean(reference.trim())
 const canSubmit=ready&&!disabled&&confirmed&&validDate&&validMode&&validReference&&
  [...reference.trim()].length<=120&&[...remarks.trim()].length<=500
 function submit(e){
  e.preventDefault()
  if(!canSubmit)return
  onRecord(loan,{
   disbursement_date:date,payment_mode:mode,transaction_reference:reference.trim()||null,
   remarks:remarks.trim()||null,confirmed_external_payment:true,quote_version:loan.quote_version
  })
 }
 const rate=t?.interest_rate==null?'—':Number(t.interest_rate)+'% / '+words(t.interest_period)
 const feeRule=t?.processing_fee==null?'—':t.processing_fee_type==='FIXED'?currency(t.processing_fee):Number(t.processing_fee)+'%'
 return <Panel title={(recorded?'Disbursement record ':ready?'Record disbursement ':'Review ')+loan.record_code}
  subtitle={recorded?'Recorded payment history':ready?'Verify the saved loan terms and completed external payment':'This loan is not eligible for disbursement'}
  action={<Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>}>
  <div className="disbursement-review">
   <div className="disbursement-status"><Status value={loan.disbursement_status}/><span>Loan lifecycle: {words(loan.loan_status)}</span></div>
   <DetailGrid entries={[
    ['Customer',loan.customer_name],['Customer ID',loan.customer_code],['Customer status',words(loan.customer_status)],
    ['Loan product',loan.product],['Product code',t?.product_code],['Loan category',loan.code_module==='GOLD'?'Gold loan':'Loan'],
    ['Tenure',loan.loan_tenure?loan.loan_tenure+' '+words(loan.loan_tenure_unit):'—'],['Interest rate',rate],
    ['Interest method',words(t?.interest_method)],['Repayment frequency',words(t?.repayment_frequency)],
    ['Processing fee rule',feeRule],['Approved by',loan.decided_by_name],['Approval date',dateLabel(loan.approval_date)]
   ]}/>
   <div className="disbursement-amounts">
    <div><span>Approved principal</span><strong>{currency(loan.approved_amount)}</strong></div>
    <div><span>Processing fee deducted</span><strong>{currency(loan.processing_fee_amount)}</strong></div>
    <div className="disbursement-net"><span>{recorded?'Net amount recorded':'Net disbursement amount'}</span><strong>{currency(loan.net_disbursement_amount)}</strong></div>
   </div>
   {recorded?<div className="disbursement-history">
    <h3><CheckCircle2 size={18}/> Recorded payment</h3>
    <DetailGrid entries={[
     ['Payment date',dateLabel(loan.disbursement_date)],['Payment mode',modeLabel(loan.payment_mode)],
     ['Transaction reference',loan.transaction_reference||'—'],['Recorded by',loan.disbursed_by_name],
     ['Recorded at',dateTime(loan.recorded_at)],['Record ID',loan.disbursement_id]
    ]}/>
    <div className="disbursement-remarks"><span>Remarks</span><p>{loan.disbursement_remarks||'No remarks recorded.'}</p></div>
   </div>:!ready?<p className="disbursement-alert" role="status"><AlertCircle size={18}/> {loan.review_reason||'The saved loan or payment eligibility requires separate review. Refresh after resolving the issue.'}</p>:!canEdit?<p className="disbursement-table-note">You have view access. Edit access is required to record a disbursement.</p>:
    <form className="disbursement-form" onSubmit={submit}>
     <div className="disbursement-form-head">
      <h3>Payment details</h3>
      <p>Record only a payment already completed outside this application. This form does not transfer money. The principal, fee and net amount cannot be edited here.</p>
     </div>
     <div className="disbursement-form-grid">
      <Field label="Actual payment date"><input type="date" min={loan.approval_date} max={loan.server_date} required value={date} disabled={disabled} onChange={e=>{setDate(e.target.value);setConfirmed(false)}}/></Field>
      <Field label="Payment mode"><select value={mode} required disabled={disabled} onChange={e=>{setMode(e.target.value);setReference('');setConfirmed(false)}}><option value="">Select payment mode</option>{modes.map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></Field>
      <Field label={mode&&mode!=='CASH'?'Transaction reference (required)':'Transaction reference (optional)'}><input value={reference} maxLength={120} required={Boolean(mode&&mode!=='CASH')} disabled={disabled||!mode} onChange={e=>{setReference(e.target.value);setConfirmed(false)}} placeholder="Bank/UPI reference, cleared cheque no. or cash receipt"/></Field>
      <Field label="Remarks (optional)"><textarea rows={2} value={remarks} maxLength={500} disabled={disabled} onChange={e=>setRemarks(e.target.value)} placeholder="Payment verification notes"/></Field>
     </div>
     <label className="disbursement-confirm"><input type="checkbox" required checked={confirmed} disabled={disabled||!validDate||!validMode||!validReference} onChange={e=>setConfirmed(e.target.checked)}/><span>I confirm the net amount of <strong>{currency(loan.net_disbursement_amount)}</strong> was already paid to this customer using the payment details above. Recording it will activate the loan.</span></label>
     <div className="disbursement-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={!canSubmit}><HandCoins size={16}/>{saving?'Recording…':'Record completed payment'}</Button></div>
    </form>}
  </div>
 </Panel>
}

export default function LoanDisbursementPage({user}){
 const canEdit=user?.role==='ADMIN'||user?.permissions?.loanDisbursements?.includes('edit')
 const canExport=user?.role==='ADMIN'||user?.permissions?.loanDisbursements?.includes('share')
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
 const generation=useRef(0)
 const reviewRef=useRef(null)
 const load=useCallback(async (signal, initial=false)=>{
  const version=++generation.current

  if(!initial){
   setLoading(true)
   setLoadError('')
  }
  try{
   const data=await getLoanDisbursements(signal)
   if(signal?.aborted||version!==generation.current)return
   if(!Array.isArray(data))throw new Error('Unexpected response')
   setLoans(data)
  }catch(error){
   if(!signal?.aborted&&version===generation.current){
    setLoans([]);setSelectedId(null)
    setLoadError(error.response?.data?.message||'Could not load disbursements. Verify the backend and sign-in.')
   }
  }finally{
   if(!signal?.aborted&&version===generation.current)setLoading(false)
  }
 },[])
 useEffect(()=>{
  const controller=new AbortController()
  Promise.resolve().then(()=>{
   if(!controller.signal.aborted){
    return load(controller.signal,true)
   }
  })
  return ()=>controller.abort()
 },[load])
 useEffect(()=>{if(selectedId!==null)reviewRef.current?.scrollIntoView({block:'start'})},[selectedId])
 async function refresh(){
  if(busy.current||loading)return
  setSelectedId(null);setActionError('')
  await load()
 }
 function open(loan){
  if(busy.current||loading||loadError)return
  setSelectedId(loan.id);setActionError('');setNotice('')
 }
 async function record(loan,body){
  if(busy.current||loading||loadError||!isReady(loan)||body.confirmed_external_payment!==true)return
  if(!window.confirm('Record '+currency(loan.net_disbursement_amount)+' already paid for '+loan.record_code+'? This records the completed payment and activates the loan. Do not pay again.'))return
  busy.current=true;setSaving(true);setActionError('');setNotice('')
  try{
   const result=await recordLoanDisbursement(loan.id,body)
   if(result?.disbursement_status!=='DISBURSED'||result?.loan_status!=='ACTIVE'||Number(result?.loan_id)!==Number(loan.id))
    throw new Error('Unexpected payment response')
   setNotice('Payment recorded for '+loan.record_code+'. Loan status: Active.')
  }catch(error){
   setActionError((error.response?.data?.message||'Could not confirm payment recording.')+' Review the refreshed record and reconcile the payment before retrying. Do not pay again.')
  }finally{
   setSelectedId(null)
   await load()
   busy.current=false;setSaving(false)
  }
 }
 const unavailable=loading||Boolean(loadError)
 const disabled=unavailable||saving
 const selected=loans.find(row=>row.id===selectedId)
 const ready=loans.filter(isReady)
 const recorded=loans.filter(row=>row.disbursement_status==='DISBURSED')
 const review=loans.filter(row=>row.disbursement_status==='REVIEW_REQUIRED')
 const needle=query.trim().toLowerCase()
 const filtered=loans.filter(row=>(status==='ALL'||row.disbursement_status===status)&&
  (!needle||[row.record_code,row.customer_name,row.customer_code,row.product,row.loan_terms?.product_code,row.transaction_reference].join(' ').toLowerCase().includes(needle)))
 const columns=[
  {key:'record_code',label:'Loan ID'},
  {key:'customer_name',label:'Customer',render:r=><div className="disbursement-customer"><strong>{r.customer_name}</strong><small>{r.customer_code}</small></div>},
  {key:'product',label:'Product'},
  {key:'approved_amount',label:'Approved amount',render:r=>currency(r.approved_amount)},
  {key:'processing_fee_amount',label:'Processing fee',render:r=>currency(r.processing_fee_amount)},
  {key:'net_disbursement_amount',label:'Net amount',render:r=>currency(r.net_disbursement_amount)},
  {key:'disbursement_status',label:'Status',render:r=><div className="disbursement-cell"><Status value={r.disbursement_status}/>{r.review_reason&&<small>{r.review_reason}</small>}</div>},
  {key:'action',label:'Action',render:r=><Button variant={isReady(r)?'primary':'secondary'} disabled={disabled} onClick={()=>open(r)}>{isReady(r)?<HandCoins size={15}/>:<FileSearch size={15}/>} {isReady(r)?'Disburse':r.disbursement_status==='DISBURSED'?'View':'Review'}</Button>}
 ]
 return <>
  <PageHeading title="Loan Disbursement" description="Record completed payments for approved loans and activate their accounts."
   action={
    <div className="disbursement-heading-actions">
     <Button variant="secondary" disabled={loading||saving} onClick={refresh}>
      <RefreshCw size={16}/> Refresh
     </Button>
     {canExport&&(
      <DisbursementExportActions
       loans={filtered}
       filters={{status,query}}
       disabled={disabled}
      />
     )}
    </div>
   }/>
  <div className="metric-grid disbursement-overview">
   <SummaryCard title="Ready for disbursement" amount={unavailable?'—':ready.length.toLocaleString('en-IN')} detail="Eligible approved loans" icon={Clock} tone="gold" onClick={disabled?undefined:()=>setStatus('READY')}/>
   <SummaryCard title="Ready principal" amount={unavailable?'—':total(ready,'approved_amount')} detail={unavailable?'Net payable: —':'Net payable: '+total(ready,'net_disbursement_amount')} icon={Banknote} tone="blue" onClick={disabled?undefined:()=>setStatus('READY')}/>
   <SummaryCard title="Disbursed" amount={unavailable?'—':recorded.length.toLocaleString('en-IN')} detail={unavailable?'Net recorded: —':'Net recorded: '+total(recorded,'net_disbursement_amount')} icon={CheckCircle2} tone="green" onClick={disabled?undefined:()=>setStatus('DISBURSED')}/>
   <SummaryCard title="Review required" amount={unavailable?'—':review.length.toLocaleString('en-IN')} detail="Not eligible for disbursement" icon={AlertCircle} tone="purple" onClick={disabled?undefined:()=>setStatus('REVIEW_REQUIRED')}/>
  </div>
  {loadError&&<p role="alert" className="disbursement-alert"><AlertCircle size={18}/> {loadError}</p>}
  {actionError&&<p role="alert" className="disbursement-alert"><AlertCircle size={18}/> {actionError}</p>}
  {notice&&<p role="status" className="disbursement-success"><CheckCircle2 size={18}/> {notice}</p>}
  {selected&&!loadError&&<div ref={reviewRef} className="disbursement-anchor"><PaymentDetails key={selected.id+':'+selected.disbursement_status+':'+selected.quote_version} loan={selected} disabled={disabled} saving={saving} canEdit={canEdit} onClose={()=>setSelectedId(null)} onRecord={record}/></div>}
  <Panel title="Approved loan applications" subtitle={loading?'Loading loan applications…':loadError?'Unable to load applications':filtered.length+' matching applications'}>
   <div className="filters">
    <SearchBar value={query} onChange={setQuery} placeholder="Search loan, customer, product or reference"/>
    <select value={status} disabled={saving} aria-label="Disbursement status" onChange={e=>setStatus(e.target.value)}><option value="ALL">All statuses</option>{statuses.map(([code,name])=><option key={code} value={code}>{name}</option>)}</select>
   </div>
   {loading?<p className="empty" role="status">Loading disbursements…</p>:loadError?<p className="empty">Refresh to try again.</p>:<DataTable columns={columns} rows={filtered} empty="No matching approved loans."/>}
   {!unavailable&&<p className="disbursement-table-note">Net amounts for unrecorded loans are previews calculated from saved approved terms, not payments already made.</p>}
  </Panel>
 </>
}
