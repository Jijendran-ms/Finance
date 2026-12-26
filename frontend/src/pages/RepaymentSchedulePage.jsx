import ModuleExportActions from '../components/ModuleExportActions'
import {loadRepaymentReport} from '../utils/moduleExportConfig'
import {useCallback,useEffect,useRef,useState} from 'react'
import {AlertCircle,CalendarClock,CheckCircle2,ChevronLeft,ChevronRight,ClipboardList,FileSearch,RefreshCw} from 'lucide-react'
import {PageHeading,Panel,Button,DataTable,Field} from '../components/ui'
import SummaryCard from '../components/SummaryCard'
import SearchBar from '../components/SearchBar'
import {getLoanRepaymentSchedules,previewLoanRepaymentSchedule,getSavedLoanRepaymentSchedule,generateLoanRepaymentSchedule} from '../services/api'
import {REPAYMENT_POLICIES,REPAYMENT_STATUSES,words,currency,dateLabel,policyLabel,filterRepaymentPage,validSchedule,canGenerateSchedule} from '../services/repaymentUi'
import '../styles/repayment-schedule.css'

const PAGE_SIZE=50
const ROW_PAGE=50
const apiError=(error,fallback)=>typeof error?.response?.data?.message==='string'?error.response.data.message:fallback
const amount=(value)=>currency(value)
function Status({value}){
  const status=REPAYMENT_STATUSES.find(([key])=>key===value)
  return <span className={'badge '+(status?.[2]||'amber')}>{status?.[1]||'Unknown'}</span>
}
function Notice({children,success=false}){
  return <div className={'repayment-message '+(success?'success':'warning')} role={success?'status':'alert'}>{success?<CheckCircle2 size={18}/>:<AlertCircle size={18}/>}<span>{children}</span></div>
}
function Details({entries}){
  return <div className="repayment-detail-grid">{entries.map(([label,value])=><div key={label}><span>{label}</span><strong>{value??'—'}</strong></div>)}</div>
}
function Pager({offset,limit,total,onChange,disabled=false,label='Loan list'}){
  const end=Math.min(total,offset+limit)
  return <div className="repayment-pager" aria-label={label+' pagination'}>
    <span>{total===0?'0 records':end<offset+1?'No records on this page':(offset+1)+'–'+end+' of '+total.toLocaleString('en-IN')}</span>
    <div><Button variant="secondary" disabled={disabled||offset===0} onClick={()=>onChange(Math.max(0,offset-limit))}><ChevronLeft size={15}/> Previous</Button>
    <Button variant="secondary" disabled={disabled||end>=total} onClick={()=>onChange(offset+limit)}>Next <ChevronRight size={15}/></Button></div>
  </div>
}
function Installments({data}){
  const [offset,setOffset]=useState(0)
  const rows=data.installments.slice(offset,offset+ROW_PAGE).map(r=>({...r,id:r.installment_no}))
  const columns=[
    {key:'installment_no',label:'No.'},{key:'due_date',label:'Due date',render:r=>dateLabel(r.due_date)},
    {key:'opening_principal',label:'Opening principal',render:r=>amount(r.opening_principal)},
    {key:'principal_due',label:'Principal due',render:r=>amount(r.principal_due)},
    {key:'interest_due',label:'Interest due',render:r=>amount(r.interest_due)},
    {key:'total_due',label:'Total due',render:r=><strong>{amount(r.total_due)}</strong>},
    {key:'closing_principal',label:'Closing principal',render:r=>amount(r.closing_principal)}
  ]
  return <section className="repayment-installments">
    <div className="repayment-installments-heading"><h3>Installment schedule</h3><span>{data.installment_count} installments</span></div>
    <DataTable rows={rows} columns={columns}/>
    {data.installment_count>ROW_PAGE&&<Pager offset={offset} limit={ROW_PAGE} total={data.installment_count} onChange={setOffset} label="Installment list"/>}
    <div className="repayment-installment-total">
      <div><span>Principal total</span><strong>{amount(data.principal_amount)}</strong></div>
      <div><span>Interest total</span><strong>{amount(data.total_interest)}</strong></div>
      <div><span>Total repayment</span><strong>{amount(data.total_payable)}</strong></div>
      <div><span>Final scheduled principal</span><strong>{amount(data.installments.at(-1).closing_principal)}</strong></div>
    </div>
    <p className="repayment-note">Balances are projected from this schedule. Actual payments and outstanding dues will be recorded in the Collections module.</p>
  </section>
}

function ScheduleReview({loan,onClose,onGenerate,saving,canEdit}){
  const stored=loan.repayment_status==='GENERATED'
  const reducing=loan.interest_method==='REDUCING_BALANCE'
  const eligiblePreview=loan.can_preview===true
  const [policy,setPolicy]=useState('')
  const [attempt,setAttempt]=useState(0)
  const [state,setState]=useState({data:null,loading:false,error:''})
  const [confirmed,setConfirmed]=useState(false)
  const canLoad=stored||(eligiblePreview&&(!reducing||Boolean(policy)))
  const {data,loading,error}=state
  useEffect(()=>{
    if(!canLoad)return
    const controller=new AbortController()
    const load=stored?getSavedLoanRepaymentSchedule(loan.id,controller.signal):
      previewLoanRepaymentSchedule(loan.id,reducing?policy:undefined,controller.signal)
    load.then(result=>{
      if(controller.signal.aborted)return
      if(!validSchedule(result,loan.id)||(stored&&result.schedule_id==null))
        throw new Error('Invalid repayment response')
      setState({data:result,loading:false,error:''})
    }).catch(err=>{
      if(!controller.signal.aborted)setState({data:null,loading:false,error:apiError(err,'Unable to load a valid repayment schedule. Refresh the loan list or retry the preview.')})
    })
    return ()=>controller.abort()
  },[loan.id,stored,reducing,policy,attempt,canLoad])
  // A policy change invalidates prior results and confirmations synchronously.
  function selectPolicy(value){
    setPolicy(value);setConfirmed(false);setState({data:null,loading:Boolean(value),error:''})
  }
  function retry(){
    setState({data:null,loading:true,error:''});setConfirmed(false);setAttempt(value=>value+1)
  }
  const pending=canLoad&&!data&&!error
  const isLoading=loading||pending
  const t=data?.terms_snapshot
  const context=data?.loan||loan
  const allowed=!stored&&!saving&&!isLoading&&eligiblePreview&&!reducing&&canGenerateSchedule(data,loan.id,confirmed)
  function submit(e){
    e.preventDefault()
    if(allowed)onGenerate(loan,data.schedule_hash)
  }
  return <Panel title={(stored?'Saved schedule ':eligiblePreview?'Repayment preview ':'Review required ')+loan.record_code}
    subtitle={stored?'Recorded repayment terms and installment dates':eligiblePreview?'Check the original loan terms before saving':'This loan requires review'}
    action={<Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>}>
    <div className="repayment-review">
      <div className="repayment-review-status"><Status value={loan.repayment_status}/><span>Loan status: {words(loan.loan_status)}</span></div>
      <Details entries={[
        ['Customer',context.customer_name],['Customer ID',context.customer_code],['Loan product',context.product],
        ['Loan category',context.code_module==='GOLD'?'Gold loan':'Loan'],
        ['Disbursement date',dateLabel(data?.disbursement_date||context.disbursement_date)],
        ['Tenure',context.loan_tenure?context.loan_tenure+' '+words(context.loan_tenure_unit):'—'],
        ['Approved principal',amount(context.recorded_approved_amount)],
        ['Net disbursement',amount(context.recorded_net_disbursement_amount)],
        ['Processing fee',amount(context.recorded_processing_fee_amount)],
        ['Interest rate',t?.interest_rate!=null?t.interest_rate+'% / '+words(t.interest_period):loan.interest_rate!=null?loan.interest_rate+'% / '+words(loan.interest_period):'—'],
        ['Interest method',words(data?.interest_method||loan.interest_method)],
        ['Repayment frequency',words(data?.repayment_frequency||loan.repayment_frequency)]
      ]}/>
      {!stored&&!eligiblePreview&&<Notice>{loan.review_reason||'The original terms require separate verification.'}</Notice>}
      {!stored&&eligiblePreview&&reducing&&<div className="repayment-policy">
        <Notice>Select a reducing-balance calculation for preview only. Saving is disabled until the original repayment policy is confirmed.</Notice>
        <Field label="Reducing-balance preview method"><select disabled={saving} value={policy} onChange={e=>selectPolicy(e.target.value)}>
          <option value="">Choose calculation method</option>{REPAYMENT_POLICIES.map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select></Field>
      </div>}
      {isLoading&&<p className="empty" role="status">Loading repayment schedule…</p>}
      {error&&<div><Notice>{error}</Notice><Button variant="secondary" className="repayment-retry" disabled={saving} onClick={retry}><RefreshCw size={15}/> Retry</Button></div>}
      {data&&!isLoading&&<>
        <div className="repayment-summary">
          <div><span>Principal</span><strong>{amount(data.principal_amount)}</strong></div>
          <div><span>Total interest</span><strong>{amount(data.total_interest)}</strong></div>
          <div className="repayment-total"><span>Total repayment</span><strong>{amount(data.total_payable)}</strong></div>
          <div><span>Installments</span><strong>{data.installment_count}</strong></div>
        </div>
        <Details entries={[
          ['First due date',dateLabel(data.first_due_date)],['Maturity date',dateLabel(data.maturity_date)],
          ['Calculation policy',policyLabel(data.calculation_policy)],
          ['Product code',t?.product_code],
          ...(stored?[['Schedule ID',data.schedule_id],['Generated by',data.generated_by_name],['Generated at',data.generated_at]]:[])
        ]}/>
        <Installments key={data.schedule_hash} data={data}/>
        {stored?<div className="repayment-saved-label"><CheckCircle2 size={18}/> Saved schedule · read-only</div>:!canEdit?<Notice>You have view access. Edit access is required to generate a schedule.</Notice>:
          data.can_generate!==true||reducing?<Notice>{data.review_reason||'This schedule is available for preview only.'}</Notice>:
          <form className="repayment-confirm" onSubmit={submit}>
            <h3>Confirm repayment schedule</h3>
            <label className="repayment-check"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/>
              <span>I have verified the original agreed loan terms, repayment dates and all installment amounts.</span></label>
            <p className="repayment-note">Saving creates one permanent schedule and its installments. It does not record a payment or change the loan principal.</p>
            <div className="repayment-confirm-actions">
              <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={!allowed}><ClipboardList size={16}/> {saving?'Saving…':'Generate schedule'}</Button>
            </div>
          </form>}
      </>}
    </div>
  </Panel>
}

export default function RepaymentSchedulePage({user}){
  const canEdit=user?.role==='ADMIN'||user?.permissions?.repaymentSchedules?.includes('edit')
  const [list,setList]=useState({items:[],total:0})
  const [offset,setOffset]=useState(0)
  const [version,setVersion]=useState(0)
  const [loading,setLoading]=useState(true)
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [actionError,setActionError]=useState('')
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState('ALL')
  const [selected,setSelected]=useState(null)
  const [saving,setSaving]=useState(false)
  const locked=useRef(false)
  const mounted=useRef(true)
  const reviewAnchor=useRef(null)
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
  const fetchList=useCallback(async(signal)=>{
    try{
      const data=await getLoanRepaymentSchedules(PAGE_SIZE,offset,signal)
      if(!Array.isArray(data?.items)||!Number.isSafeInteger(data.total)||data.total<0||
         data.items.some(row=>row==null||row.id==null))throw new Error('Invalid list response')
      if(signal.aborted)return
      setList({items:data.items,total:data.total})
      if(offset>0&&data.items.length===0){
        const next=Math.max(0,Math.floor(Math.max(0,data.total-1)/PAGE_SIZE)*PAGE_SIZE)
        if(next<offset){setOffset(next);return}
      }
      setLoading(false)
    }catch(err){
      if(signal.aborted)return
      setList({items:[],total:0});setError(apiError(err,'Could not load repayment schedules. Verify that the backend is running and sign in again.'));setLoading(false)
    }
  },[offset])
  useEffect(()=>{
    const controller=new AbortController()
    Promise.resolve().then(()=>{
      if(!controller.signal.aborted){
        return fetchList(controller.signal)
      }
    })
    return()=>controller.abort()
  },[fetchList,version])
  useEffect(()=>{if(selected)reviewAnchor.current?.scrollIntoView({block:'start'})},[selected])
  function refresh(){
    if(locked.current)return
    setSelected(null);setError('');setLoading(true);setVersion(v=>v+1)
  }
  function move(next){
    if(locked.current||loading||next===offset)return
    setSelected(null);setError('');setLoading(true);setOffset(next)
  }
  function open(loan){
    if(locked.current||loading||error)return
    setNotice('');setActionError('');setSelected(loan)
  }
  async function generate(loan,hash){
    if(locked.current||loading||error||selected?.id!==loan.id||loan.interest_method!=='FLAT'||
       loan.can_preview!==true||loan.repayment_status==='GENERATED'||!/^[a-f0-9]{64}$/.test(hash))return
    if(!window.confirm('Save the verified repayment schedule for '+loan.record_code+'? Only one schedule can be generated for this loan.'))return
    locked.current=true;setSaving(true);setNotice('');setActionError('')
    try{
      const result=await generateLoanRepaymentSchedule(loan.id,hash)
      if(result?.repayment_status!=='GENERATED'||String(result.loan_id)!==String(loan.id)||result.schedule_hash!==hash||result.schedule_id==null)
        throw new Error('Unexpected generation response')
      if(mounted.current)setNotice('Repayment schedule generated for '+loan.record_code+'. Select View to review the saved installments.')
    }catch(err){
      if(mounted.current)setActionError(apiError(err,'Could not confirm the schedule was saved.')+' The loan list will refresh. Check whether the schedule exists before retrying.')
    }finally{
      locked.current=false
      if(mounted.current){setSelected(null);setSaving(false);refresh()}
    }
  }
  const unavailable=loading||Boolean(error)
  const disabled=unavailable||saving
  const items=list.items
  const counts={ready:items.filter(r=>r.repayment_status==='READY_FOR_PREVIEW').length,
    generated:items.filter(r=>r.repayment_status==='GENERATED').length,
    review:items.filter(r=>r.repayment_status==='REVIEW_REQUIRED').length}
  const filtered=filterRepaymentPage(items,query,status)
  const showCount=n=>unavailable?'—':n.toLocaleString('en-IN')
  const columns=[
    {key:'record_code',label:'Loan ID'},
    {key:'customer_name',label:'Customer',render:r=><div className="repayment-customer"><strong>{r.customer_name}</strong><small>{r.customer_code}</small></div>},
    {key:'product',label:'Product'},
    {key:'principal_amount',label:'Principal',render:r=>amount(r.recorded_approved_amount)},
    {key:'disbursement_date',label:'Disbursed on',render:r=>dateLabel(r.disbursement_date)},
    {key:'repayment_frequency',label:'Frequency',render:r=>words(r.repayment_frequency)},
    {key:'total_payable',label:'Total repayment',render:r=>amount(r.total_payable)},
    {key:'repayment_status',label:'Schedule status',render:r=><Status value={r.repayment_status}/>},
    {key:'action',label:'Action',render:r=><Button variant={r.repayment_status==='READY_FOR_PREVIEW'?'primary':'secondary'} disabled={disabled} onClick={()=>open(r)}><FileSearch size={15}/> {r.repayment_status==='GENERATED'?'View':r.can_preview?'Preview':'Review'}</Button>}
  ]
  return <>
    <PageHeading title="Repayment Schedule" description="Preview and generate installment schedules from the original disbursed loan terms."
      action={
        <div className="module-heading-actions">
          <Button variant="secondary" disabled={loading||saving} onClick={refresh}>
            <RefreshCw size={16}/> Refresh
          </Button>
          {(user?.role==='ADMIN'||user?.permissions?.repaymentSchedules?.includes('share'))&&
            <ModuleExportActions
              disabled={disabled}
              loadReport={()=>loadRepaymentReport(query,status)}
            />
          }
        </div>
      }/>
    <div className="metric-grid repayment-overview">
      <SummaryCard title="Disbursed loans" amount={showCount(list.total)} detail="All recorded disbursements" icon={ClipboardList} tone="navy" onClick={disabled?undefined:()=>setStatus('ALL')}/>
      <SummaryCard title="Ready for preview" amount={showCount(counts.ready)} detail="On this page" icon={CalendarClock} tone="gold" onClick={disabled?undefined:()=>setStatus('READY_FOR_PREVIEW')}/>
      <SummaryCard title="Generated" amount={showCount(counts.generated)} detail="On this page" icon={CheckCircle2} tone="green" onClick={disabled?undefined:()=>setStatus('GENERATED')}/>
      <SummaryCard title="Review required" amount={showCount(counts.review)} detail="On this page" icon={AlertCircle} tone="purple" onClick={disabled?undefined:()=>setStatus('REVIEW_REQUIRED')}/>
    </div>
    {error&&<Notice>{error}</Notice>}
    {actionError&&<Notice>{actionError}</Notice>}
    {notice&&<Notice success>{notice}</Notice>}
    {selected&&!error&&<div className="repayment-anchor" ref={reviewAnchor}><ScheduleReview key={selected.id+':'+selected.repayment_status} loan={selected} saving={saving} canEdit={canEdit} onClose={()=>{if(!locked.current)setSelected(null)}} onGenerate={generate}/></div>}
    <Panel title="Disbursed loan accounts" subtitle={loading?'Loading loan accounts…':error?'Unable to load loan accounts':filtered.length+' matching records on this page'}>
      <div className="filters">
        <SearchBar value={query} onChange={setQuery} placeholder="Search this page by loan, customer or product"/>
        <select value={status} aria-label="Schedule status" disabled={disabled} onChange={e=>setStatus(e.target.value)}>
          <option value="ALL">All statuses</option>{REPAYMENT_STATUSES.map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
      </div>
      {loading?<p className="empty" role="status">Loading disbursed loans…</p>:error?<p className="empty">Refresh to try again.</p>:<>
        <DataTable columns={columns} rows={filtered} empty="No matching recorded disbursements on this page."/>
        <Pager offset={offset} limit={PAGE_SIZE} total={list.total} onChange={move} disabled={disabled}/>
      </>}
      {!unavailable&&<p className="repayment-table-note">Totals appear after schedule generation. Search, filter and status-card counts apply to the current page.</p>}
    </Panel>
  </>
}
