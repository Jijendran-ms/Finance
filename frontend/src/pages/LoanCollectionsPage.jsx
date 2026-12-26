import ModuleExportActions from '../components/ModuleExportActions'
import {loadCollectionReport} from '../utils/collectionExportConfig'
import {useEffect,useRef,useState} from 'react'
import {useSearchParams,useNavigate} from 'react-router-dom'
import {AlertCircle,CheckCircle2,ChevronLeft,ChevronRight,ClipboardList,HandCoins,RefreshCw,Wallet} from 'lucide-react'
import {PageHeading,Panel,Button,DataTable,Field} from '../components/ui'
import SummaryCard from '../components/SummaryCard'
import SearchBar from '../components/SearchBar'
import {currency,dateLabel} from '../services/repaymentUi'
import {getLoanCollections,getLoanCollectionDetail,getLoanCollectionReceipts,recordLoanCollection} from '../services/api'
import {PAYMENT_MODES,POLICY_LABELS,COLLECTION_LABELS,previewSplit,validLedger,createRequestKey,validReceipt} from '../services/collectionUi'
import '../styles/loan-collections.css'

const SIZE=25,ROWS=50
const errText=(err,fallback)=>typeof err?.response?.data?.message==='string'?err.response.data.message:fallback
function Status({value,partial=false}){
  const tone=['PAID','FULLY_PAID'].includes(value)?'green':['OVERDUE','REVIEW_REQUIRED'].includes(value)?'red':'amber'
  return <span className={'badge '+tone}>{partial?'Partial · ':''}{COLLECTION_LABELS[value]||'Unknown'}</span>
}
function Notice({children,success=false}){
  return <div className={'collection-message '+(success?'success':'warning')} role={success?'status':'alert'}>{success?<CheckCircle2 size={18}/>:<AlertCircle size={18}/>}<span>{children}</span></div>
}
function Pager({offset,size,total,onChange,disabled=false}){
  return <div className="collection-pager"><span>{total?offset+1+'–'+Math.min(offset+size,total)+' of '+total:'0 records'}</span><div>
    <Button variant="secondary" disabled={disabled||offset===0} onClick={()=>onChange(Math.max(0,offset-size))}><ChevronLeft size={15}/> Previous</Button>
    <Button variant="secondary" disabled={disabled||offset+size>=total} onClick={()=>onChange(offset+size)}>Next <ChevronRight size={15}/></Button>
  </div></div>
}
function History({loanId,version,saving}){
  const [offset,setOffset]=useState(0),[data,setData]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    getLoanCollectionReceipts(loanId,SIZE,offset,controller.signal).then(res=>{
      if(!Array.isArray(res?.items)||!Number.isSafeInteger(res.total)||res.total<0)throw new Error('Invalid receipt list')
      if(!controller.signal.aborted){setData(res);setError('')}
    }).catch(e=>{if(!controller.signal.aborted){setData(null);setError(errText(e,'Could not load receipt history.'))}})
    return ()=>controller.abort()
  },[loanId,offset,version,retry])
  const columns=[
    {key:'receipt_no',label:'Receipt ID'},{key:'installment_no',label:'Installment'},
    {key:'receipt_date',label:'Receipt date',render:r=>dateLabel(r.receipt_date)},
    {key:'amount_received',label:'Amount received',render:r=>currency(r.amount_received)},
    {key:'principal_received',label:'Principal',render:r=>currency(r.principal_received)},
    {key:'interest_received',label:'Interest',render:r=>currency(r.interest_received)},
    {key:'payment_mode',label:'Mode',render:r=>PAYMENT_MODES.find(([key])=>key===r.payment_mode)?.[1]||r.payment_mode},
    {key:'transaction_reference',label:'Reference',render:r=>r.transaction_reference||'—'},
    {key:'received_by_name',label:'Recorded by'},{key:'remarks',label:'Remarks',render:r=>r.remarks||'—'}
  ]
  return <section className="collection-section">
    <div className="collection-section-title"><h3>Receipt history</h3>{data&&<span>{data.total} receipts</span>}</div>
    {error?<><Notice>{error}</Notice><Button variant="secondary" disabled={saving} onClick={()=>{setError('');setRetry(v=>v+1)}}>Retry history</Button></>:
      !data?<p className="empty" role="status">Loading receipts…</p>:<>
        <DataTable columns={columns} rows={data.items.map(r=>({...r,id:r.receipt_id}))} empty="No payment receipts have been recorded."/>
        <Pager offset={offset} size={SIZE} total={data.total} disabled={saving} onChange={n=>{setData(null);setOffset(n)}}/>
      </>}
  </section>
}
function Installments({ledger,saving}){
  const [offset,setOffset]=useState(0)
  const columns=[
    {key:'installment_no',label:'No.'},{key:'due_date',label:'Due date',render:r=>dateLabel(r.due_date)},
    {key:'principal_due',label:'Principal due',render:r=>currency(r.principal_due)},
    {key:'interest_due',label:'Interest due',render:r=>currency(r.interest_due)},
    {key:'total_due',label:'Total due',render:r=>currency(r.total_due)},
    {key:'amount_paid',label:'Received',render:r=>currency(r.amount_paid)},
    {key:'outstanding',label:'Outstanding',render:r=><strong>{currency(r.outstanding)}</strong>},
    {key:'status',label:'Status',render:r=><Status value={r.status} partial={r.is_partial}/>}
  ]
  return <section className="collection-section">
    <div className="collection-section-title"><h3>Installment payments</h3><span>{ledger.installments.length} installments</span></div>
    <DataTable columns={columns} rows={ledger.installments.slice(offset,offset+ROWS).map(r=>({...r,id:r.installment_id}))}/>
    {ledger.installments.length>ROWS&&<Pager offset={offset} size={ROWS} total={ledger.installments.length} disabled={saving} onChange={setOffset}/>}
  </section>
}
function PaymentForm({ledger,saving,onRecord}){
  const next=ledger.next_installment,early=next.due_date>ledger.server_date
  const [amount,setAmount]=useState(next.outstanding),[mode,setMode]=useState('CASH'),[reference,setReference]=useState(''),
    [remarks,setRemarks]=useState(''),[confirmed,setConfirmed]=useState(false),[earlyConfirmed,setEarlyConfirmed]=useState(false)
  const split=previewSplit(ledger,amount)
  const referenceValid=mode==='CASH'||/^[A-Za-z0-9._:/-]{1,120}$/.test(reference.trim())
  const valid=Boolean(split)&&referenceValid&&[...remarks].length<=500&&confirmed&&(!early||earlyConfirmed)&&!saving
  function resetConfirm(){setConfirmed(false)}
  function submit(e){
    e.preventDefault();if(!valid)return
    const payload={quote_hash:ledger.quote_hash,installment_id:next.installment_id,amount:split.amount,payment_mode:mode,
      transaction_reference:mode==='CASH'?null:reference.trim(),remarks,confirmed_payment:true,confirmed_early:early&&earlyConfirmed}
    onRecord(payload)
  }
  return <form className="collection-form" onSubmit={submit}>
    <div className="collection-section-title"><h3>Record payment · Installment {next.installment_no}</h3><span>Due {dateLabel(next.due_date)}</span></div>
    <div className="collection-subgrid">
      <div><span>Installment outstanding</span><strong>{currency(next.outstanding)}</strong></div>
      <div><span>Actual receipt date (IST)</span><strong>{dateLabel(ledger.server_date)}</strong></div>
      <div><span>Allocation policy</span><strong>{POLICY_LABELS[ledger.allocation_policy]}</strong></div>
    </div>
    {early&&<Notice>This receipt is before the installment due date. Record only an authorized early payment. The saved schedule, interest and due dates will not change.</Notice>}
    <div className="collection-form-grid">
      <Field label="Amount actually received (₹)"><input required inputMode="decimal" value={amount} disabled={saving} readOnly={ledger.allocation_policy==='FULL_INSTALLMENT'} onChange={e=>{setAmount(e.target.value);resetConfirm()}}/></Field>
      <Field label="Payment mode"><select value={mode} disabled={saving} onChange={e=>{setMode(e.target.value);setReference('');resetConfirm()}}>{PAYMENT_MODES.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
      {mode!=='CASH'&&<Field label="Cleared payment reference (required)"><input required maxLength={120} value={reference} disabled={saving} onChange={e=>{setReference(e.target.value);resetConfirm()}} placeholder="Bank / UPI / cleared cheque reference"/></Field>}
      <Field label="Remarks (optional)"><input maxLength={500} value={remarks} disabled={saving} onChange={e=>{setRemarks(e.target.value);resetConfirm()}} placeholder="Payment notes"/></Field>
    </div>
    {split?<div className="collection-subgrid">
      <div><span>Principal allocation</span><strong>{currency(split.principal_received)}</strong></div>
      <div><span>Interest allocation</span><strong>{currency(split.interest_received)}</strong></div>
      <div><span>Receipt amount</span><strong>{currency(split.amount)}</strong></div>
    </div>:<Notice>Enter an eligible amount no greater than the outstanding installment.</Notice>}
    {early&&<label className="collection-check"><input type="checkbox" checked={earlyConfirmed} disabled={saving} onChange={e=>{setEarlyConfirmed(e.target.checked);resetConfirm()}}/><span>I have verified that this early payment is permitted under the original agreed terms.</span></label>}
    <label className="collection-check"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/><span>I confirm this exact amount was actually received and cleared, and has not already been recorded.</span></label>
    <p className="collection-note">Recording creates a permanent receipt, not a bank transfer. No fees, penalties, interest adjustments, refunds or automatic loan closure are applied.</p>
    <div className="collection-form-actions"><Button type="submit" disabled={!valid}><HandCoins size={16}/> {saving?'Recording…':'Record receipt'}</Button></div>
  </form>
}

function Account({
    loan,onClose,onChange,setBusy,requestedInstallmentId=null
}){
  const [version,setVersion]=useState(0),[data,setData]=useState(null),[error,setError]=useState(''),
    [receipt,setReceipt]=useState(null),[actionError,setActionError]=useState(''),[uncertain,setUncertain]=useState(null),[saving,setSaving]=useState(false)
  const locked=useRef(false),mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  function refresh(){setData(null);setError('');setVersion(v=>v+1)}
  useEffect(()=>{
    const controller=new AbortController()
    getLoanCollectionDetail(loan.loan_id,controller.signal).then(result=>{
      if(!validLedger(result,loan.loan_id))throw new Error('Invalid collection ledger')
      if(!controller.signal.aborted){setData(result);setError('')}
    }).catch(e=>{if(!controller.signal.aborted){setData(null);setError(errText(e,'Unable to load a verified installment ledger.'))}})
    return ()=>controller.abort()
  },[loan.loan_id,version])
  async function send(body,retry=false){
    if(locked.current||(!retry&&!data?.can_record))return
    if(!retry&&!window.confirm('Record '+currency(body.amount)+' received for '+loan.record_code+'? Verify the money has actually been received.'))return
    locked.current=true;setSaving(true);setBusy(true);setActionError('');setReceipt(null)
    try{
      const res=await recordLoanCollection(loan.loan_id,body)
      if(!validReceipt(res?.receipt,loan.loan_id,body))throw new Error('Unverified receipt response')
      if(mounted.current){setReceipt(res.receipt);setUncertain(null)}
    }catch(e){
      if(mounted.current){
        const status=e?.response?.status
        const uncertainResult=!status||status>=500
        setUncertain(uncertainResult?body:null)
        setActionError(errText(e,'Could not confirm that the receipt was saved.')+' Review the refreshed receipt history before recording another payment.')
      }
    }finally{
      locked.current=false;setBusy(false)
      if(mounted.current){setSaving(false);refresh();onChange()}
    }
  }
  function record(payload){
    try{send({...payload,request_key:createRequestKey()})}
    catch{setActionError('Secure payment request key unavailable. No receipt was submitted.')}
  }
  const requestedInstallment =
    data?.installments?.find(
      item => String(item.installment_id) ===
              String(requestedInstallmentId)
    )

  const requestedMatchesNext =
    !requestedInstallmentId ||
    (
      requestedInstallment &&
      String(data?.next_installment?.installment_id) ===
      String(requestedInstallmentId)
    )

  return <Panel title={'Collections · '+loan.record_code} subtitle={loan.customer_name+' · '+loan.customer_code+' · '+loan.product}
    action={<div className="collection-button-row"><Button variant="secondary" disabled={saving} onClick={refresh}><RefreshCw size={15}/> Refresh</Button>
      <Button variant="secondary" disabled={saving||Boolean(uncertain)} onClick={onClose}>Close</Button></div>}>
    <div className="collection-account">
      {receipt&&<Notice success>Receipt {receipt.receipt_no} recorded: {currency(receipt.amount_received)}. Check the updated installment and receipt history.</Notice>}
      {actionError&&<Notice>{actionError}</Notice>}
      {uncertain&&<div className="collection-retry"><p>Do not submit a second payment for this receipt. Retry the identical request to recover its original receipt ID, if already saved.</p>
        <Button disabled={saving} onClick={()=>send(uncertain,true)}>Retry same receipt request</Button>
        <Button variant="secondary" disabled={saving||!data} onClick={()=>{if(window.confirm('Have you checked receipt history and reconciled this payment? Only continue after confirming whether it was recorded.'))setUncertain(null)}}>I have reconciled receipt history</Button></div>}
      {error?<Notice>{error}</Notice>:!data?<p className="empty" role="status">Loading loan collection details…</p>:<>
        <div className="collection-account-metrics">
          {[['Total scheduled',data.total_payable],['Received',data.total_received],['Outstanding',data.outstanding],['Overdue',data.overdue],
            ['Principal outstanding',data.outstanding_principal],['Interest outstanding',data.outstanding_interest],['Due today',data.due_today]].map(([label,value])=><div key={label}><span>{label}</span><strong>{currency(value)}</strong></div>)}
          <div><span>Collection status</span><Status value={data.status}/></div>
        </div>
        {requestedInstallmentId && (
          <Notice>
            {!requestedInstallment
              ? 'The selected installment was not found.'
              : requestedInstallment.status === 'PAID'
                ? 'The selected installment is already fully paid.'
                : !requestedMatchesNext
                  ? 'Installment ' +
                    requestedInstallment.installment_no +
                    ' was selected. Earlier outstanding installments must be cleared first.'
                  : 'Selected installment: ' +
                    requestedInstallment.installment_no}
          </Notice>
        )}
        {data.can_record&&!uncertain&&requestedMatchesNext?<PaymentForm key={data.quote_hash} ledger={data} saving={saving} onRecord={record}/>:<Notice>{uncertain?'Resolve the previous receipt attempt before recording another payment.':data.review_reason||'No eligible installment.'}</Notice>}
        <Installments key={version} ledger={data} saving={saving}/>
        <History key={loan.loan_id+':'+version} loanId={loan.loan_id} version={version} saving={saving}/>
      </>}
    </div>
  </Panel>
}
function LoanCollectionsList(){
  const [offset,setOffset]=useState(0),[version,setVersion]=useState(0),[data,setData]=useState(null),[error,setError]=useState(''),
    [query,setQuery]=useState(''),[filter,setFilter]=useState('ALL'),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false)
  const anchor=useRef(null)
  useEffect(()=>{
    const controller=new AbortController()
    getLoanCollections(SIZE,offset,controller.signal).then(result=>{
      if(!Array.isArray(result?.items)||!Number.isSafeInteger(result.total)||result.total<0)throw new Error('Invalid collections list')
      if(!controller.signal.aborted){setData(result);setError('')}
    }).catch(e=>{if(!controller.signal.aborted){setData(null);setError(errText(e,'Unable to load collections. Verify that the backend is running.'))}})
    return ()=>controller.abort()
  },[offset,version])
  useEffect(()=>{if(selected)anchor.current?.scrollIntoView({block:'start'})},[selected])
  function refresh(){setData(null);setError('');setVersion(v=>v+1)}
  const items=data?.items||[],shown=items.filter(r=>(filter==='ALL'||r.status===filter)&&[r.record_code,r.customer_name,r.customer_code,r.product].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const count=status=>data?items.filter(r=>r.status===status).length:'—'
  const columns=[
    {key:'record_code',label:'Loan ID'},{key:'customer_name',label:'Customer',render:r=><div className="collection-customer"><strong>{r.customer_name}</strong><small>{r.customer_code}</small></div>},
    {key:'product',label:'Loan product'},
    {key:'total_payable',label:'Total scheduled',render:r=>currency(r.total_payable)},
    {key:'total_received',label:'Received',render:r=>currency(r.total_received)},
    {key:'outstanding',label:'Outstanding',render:r=><strong>{currency(r.outstanding)}</strong>},
    {key:'status',label:'Collection status',render:r=><Status value={r.status}/>},
    {key:'action',label:'Action',render:r=><Button variant="secondary" disabled={busy||Boolean(selected)} onClick={()=>setSelected(r)}><Wallet size={15}/> Open</Button>}
  ]
  return <>
    <PageHeading title="Loan Collections" description="Record actual installment payments and reconcile receipt history against saved schedules."
      action={
        <div className="module-heading-actions">
          <Button
            variant="secondary"
            disabled={busy||Boolean(selected)}
            onClick={refresh}>
            <RefreshCw size={16}/> Refresh
          </Button>

          <ModuleExportActions
            disabled={!data||Boolean(error)||busy||Boolean(selected)}
            loadReport={()=>loadCollectionReport(query,filter)}
          />
        </div>
      }/>
    <div className="metric-grid">
      <SummaryCard title="Scheduled loans" amount={data?.total??'—'} detail="All saved repayment schedules" icon={ClipboardList} tone="navy"/>
      <SummaryCard title="Outstanding" amount={count('OUTSTANDING')} detail="On this page" icon={Wallet} tone="gold" onClick={busy?undefined:()=>setFilter('OUTSTANDING')}/>
      <SummaryCard title="Fully paid" amount={count('FULLY_PAID')} detail="On this page" icon={CheckCircle2} tone="green" onClick={busy?undefined:()=>setFilter('FULLY_PAID')}/>
      <SummaryCard title="Review required" amount={count('REVIEW_REQUIRED')} detail="On this page" icon={AlertCircle} tone="purple" onClick={busy?undefined:()=>setFilter('REVIEW_REQUIRED')}/>
    </div>
    {data?.policy&&<div className="collection-policy"><span><strong>Payment policy:</strong> {data.policy.valid?POLICY_LABELS[data.policy.allocation]:'Configuration requires review'}</span><span><strong>Early receipts:</strong> {data.policy.allow_early?'Allowed with confirmation':'Disabled'}</span></div>}
    {selected&&<div className="collection-anchor" ref={anchor}><Account key={selected.loan_id} loan={selected} setBusy={setBusy} onClose={()=>{setSelected(null);refresh()}} onChange={refresh}/></div>}
    {error&&<Notice>{error}</Notice>}
    <Panel title="Loan collections" subtitle={data?shown.length+' matching loans on this page':'Recorded repayment schedules'}>
      <div className="filters"><SearchBar value={query} onChange={setQuery} placeholder="Search this page by loan, customer or product"/>
        <select aria-label="Collection status" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="ALL">All statuses</option><option value="OUTSTANDING">Outstanding</option><option value="FULLY_PAID">Fully paid</option><option value="REVIEW_REQUIRED">Review required</option>
        </select></div>
      {data?<><DataTable rows={shown.map(r=>({...r,id:r.loan_id}))} columns={columns} empty="No matching loans with saved repayment schedules."/>
        <Pager offset={offset} size={SIZE} total={data.total} disabled={busy||Boolean(selected)} onChange={n=>{setData(null);setOffset(n)}}/></>:
        <p className="empty" role="status">{error?'Refresh to retry.':'Loading loan collections…'}</p>}
      <p className="collection-list-note">Only loans with a saved repayment schedule appear here. Search and status-card counts apply to the current page.</p>
    </Panel>
  </>
}


// Phase 8.1 - Direct navigation from Due Payments.

function DirectCollection({
  loanId, installmentId, onClose
}) {
  const [loan,setLoan] = useState(null)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    getLoanCollectionDetail(
      Number(loanId),
      controller.signal
    ).then(result => {
      if (!validLedger(result,Number(loanId))) {
        throw new Error('Invalid collection ledger')
      }

      if (!controller.signal.aborted) {
        setLoan(result)
        setError('')
      }
    }).catch(err => {
      if (!controller.signal.aborted) {
        setLoan(null)
        setError(errText(
          err,
          'Unable to open the selected loan.'
        ))
      }
    })

    return () => controller.abort()
  }, [loanId,retry])

  return <>
    <PageHeading
      title="Loan Collections"
      description="Selected loan from Due Payments."
    />

    {error ? <>
      <Notice>{error}</Notice>

      <div className="collection-button-row">
        <Button
          variant="secondary"
          onClick={() => {
            setError('')
            setRetry(v => v + 1)
          }}
        >
          Retry
        </Button>

        <Button
          variant="secondary"
          onClick={onClose}
        >
          Back to Collections
        </Button>
      </div>
    </> : !loan ? (
      <p className="empty" role="status">
        Loading selected loan...
      </p>
    ) : (
      <Account
        key={loan.loan_id}
        loan={loan}
        requestedInstallmentId={installmentId}
        setBusy={() => {}}
        onClose={onClose}
        onChange={() => {}}
      />
    )}
  </>
}

export default function LoanCollectionsPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()

  const loanId = params.get('loanId')
  const installmentId = params.get('installmentId')

  if (!params.has('loanId') &&
      !params.has('installmentId')) {
    return <LoanCollectionsList/>
  }

  const validLoanId =
    /^[1-9][0-9]{0,9}$/.test(loanId || '') &&
    Number(loanId) <= 4294967295

  const validInstallmentId =
    !params.has('installmentId') ||
    (
      /^[1-9][0-9]{0,19}$/.test(installmentId || '') &&
      BigInt(installmentId) <= 18446744073709551615n
    )

  const onClose = () => {
    navigate('/collections',{replace:true})
  }

  if (!validLoanId || !validInstallmentId) {
    return <>
      <Notice>Invalid loan or installment ID.</Notice>
      <Button onClick={onClose}>
        Back to Collections
      </Button>
    </>
  }

  return <DirectCollection
    key={loanId + ':' + installmentId}
    loanId={loanId}
    installmentId={installmentId}
    onClose={onClose}
  />
}
