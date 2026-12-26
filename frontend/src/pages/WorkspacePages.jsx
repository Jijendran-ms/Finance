import {useCallback,useEffect,useId,useState} from 'react'
import {Link,useSearchParams,useParams} from 'react-router-dom'
import {Plus,Info,Database,ArrowRight,Trash2,Undo2,UserRoundPlus,Eye,EyeOff,Download,ArrowLeft} from 'lucide-react'
import {PageHeading,Button,Panel,DataTable,Field,Badge} from '../components/ui'
import SearchBar from '../components/SearchBar'
import {checkDatabase,createCustomer,editCustomer,deleteCustomer,createLoan,createGoldLoan,editLoan,deleteLoan,getCustomer,getCustomers,getCustomersForLoans,getAvailableLoanProducts,getLoans,getUsers,createUser,editUser,deleteUser,getTrash,restoreTrashItem,permanentlyDeleteTrashItem,emptyTrash} from '../services/api'

const money=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(value||0))

function useQuery(){
 const [params,setParams]=useSearchParams()
 const update=(key,value)=>setParams(old=>{const next=new URLSearchParams(old);if(value)next.set(key,value);else next.delete(key);return next},{replace:true})
 return [params,update]
}
function filterRows(rows,query){const q=query.trim().toLowerCase();return rows.filter(row=>Object.values(row).some(v=>String(v).toLowerCase().includes(q)))}
function formatDate(value){if(!value)return '—';const dateOnly=typeof value==='string'?value.match(/^(\d{4})-(\d{2})-(\d{2})/):null;if(dateOnly)return `${dateOnly[3]}-${dateOnly[2]}-${dateOnly[1]}`;const date=new Date(value);return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(date).replaceAll('/','-')}
function dateFilterValue(value){if(!value)return '';if(typeof value==='string'){const match=value.match(/^(\d{4}-\d{2}-\d{2})/);if(match)return match[1]}const date=new Date(value);return Number.isNaN(date.getTime())?'':date.toISOString().slice(0,10)}
function parseDisplayDate(value){const isoMatch=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);const match=value.match(/^(\d{2})-(\d{2})-(\d{4})$/);const iso=isoMatch?value:match?`${match[3]}-${match[2]}-${match[1]}`:'';if(!iso)return '';const date=new Date(`${iso}T00:00:00.000Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===iso?iso:''}
function todayForDateField(){const date=new Date();return `${String(date.getDate()).padStart(2,'0')}-${String(date.getMonth()+1).padStart(2,'0')}-${date.getFullYear()}`}
function exportLoans(rows){
 const columns=[['Loan ID','id'],['Customer','customer'],['Product','type'],['Principal (INR)','principal'],['Status','status']]
 const escape=value=>`"${String(value??'').replaceAll('"','""')}"`
 const csv=[columns.map(([label])=>escape(label)).join(','),...rows.map(row=>columns.map(([,key])=>escape(row[key])).join(','))].join('\r\n')
 const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}))
 const link=document.createElement('a');link.href=url;link.download='loan-accounts.csv';link.click();URL.revokeObjectURL(url)
}
function exportCustomers(rows){
 const columns=[['Customer ID','id'],['Name','name'],['Contact','mobile'],['Location / Branch','area'],['Onboarding date','onboarded'],['Status','status']]
 const escape=value=>`"${String(value??'').replaceAll('"','""')}"`
 const csv=[columns.map(([label])=>escape(label)).join(','),...rows.map(row=>columns.map(([,key])=>escape(row[key])).join(','))].join('\r\n')
 const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}))
 const link=document.createElement('a');link.href=url;link.download='customers.csv';link.click();URL.revokeObjectURL(url)
}
function PasswordField({label,name,autoComplete='new-password'}){
 const [visible,setVisible]=useState(false)
 const id=useId()
 return <div className="field"><label htmlFor={id}>{label}</label><div className="password-input"><input id={id} name={name} type={visible?'text':'password'} required minLength="8" maxLength="256" autoComplete={autoComplete}/><button type="button" className="password-toggle" aria-label={visible?'Hide password':'Show password'} aria-pressed={visible} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></div>
}
const MODULE_OPTIONS=[
 ['dashboard','Dashboard'],['customers','Customers'],['loans','Loan accounts'],['loanApproval','Loan Approval'],['loanDisbursements','Loan Disbursement'],['repaymentSchedules','Repayment Schedule'],['loanProducts','Loan Product Master'],
 ['collections','Collections'],['goldLoans','Gold loans'],['dues','Due payments'],
 ['transactions','Transactions'],['expenses','Expenses'],['reports','Reports'],['trash','Trash bin']
]
const MODULE_ACTIONS=[['view','View'],['edit','Edit'],['share','Export'],['delete','Delete']]
const moduleLabel=key=>MODULE_OPTIONS.find(([moduleKey])=>moduleKey===key)?.[1]||key
function ModuleAccessField({initialModules=['dashboard'],initialPermissions}){
 const [permissions,setPermissions]=useState(()=>initialPermissions||Object.fromEntries(initialModules.map(key=>[key,['view']])))
 function toggle(moduleKey,action,checked){
  setPermissions(current=>{
   const selected=new Set(current[moduleKey]||[])
   if(action==='view'&&!checked)return {...current,[moduleKey]:[]}
   if(checked){selected.add('view');selected.add(action)}else selected.delete(action)
   return {...current,[moduleKey]:[...selected]}
  })
 }
 return <fieldset className="module-access-field"><legend>Module access</legend><p>Select what this account can do in each module. Edit, Export and Delete require View access. Admin accounts always have full access.</p><div className="module-permission-table"><div className="module-permission-row module-permission-header"><strong>Module</strong>{MODULE_ACTIONS.map(([key,label])=><strong key={key}>{label}</strong>)}</div>{MODULE_OPTIONS.map(([moduleKey,label])=><div className="module-permission-row" key={moduleKey}><strong>{label}</strong>{MODULE_ACTIONS.map(([action,label])=><label key={action} aria-label={`${label} ${moduleLabel(moduleKey)}`}><input type="checkbox" name="modulePermissions" value={`${moduleKey}:${action}`} checked={(permissions[moduleKey]||[]).includes(action)} onChange={event=>toggle(moduleKey,action,event.target.checked)}/></label>)}</div>)}</div></fieldset>
}
function moduleAccessFromForm(form){
 const permissions={}
 for(const value of form.getAll('modulePermissions')){const [moduleKey,action]=String(value).split(':');(permissions[moduleKey]||=[]).push(action)}
 return {permissions,modules:Object.entries(permissions).filter(([,actions])=>actions.includes('view')).map(([moduleKey])=>moduleKey)}
}
function CustomerForm({onClose,onCreated}){
 const [error,setError]=useState('')
 const [saving,setSaving]=useState(false)
 async function submit(e){
  e.preventDefault();setError('');setSaving(true)
  const form=new FormData(e.currentTarget)
  const [day,month,year]=String(form.get('onboarding_date')).split('-')
  try{await createCustomer({full_name:form.get('full_name'),mobile_number:form.get('mobile_number'),city:form.get('city'),address:form.get('address'),onboarding_date:`${year}-${month}-${day}`,status:form.get('status')});await onCreated()}
  catch(err){setError(err.response?.data?.message||'Could not save customer. Check the connection and try again.')}
  finally{setSaving(false)}
 }
 return <Panel title="New customer" subtitle="Enter customer details to save them to the connected database." action={<Button variant="secondary" onClick={onClose}>Close</Button>}>
 <form className="form-grid" onSubmit={submit}>
 <Field label="Customer name"><input name="full_name" required maxLength="150" placeholder="Customer name"/></Field><Field label="Mobile number"><input name="mobile_number" required inputMode="numeric" pattern="[0-9]{10}" maxLength="10" placeholder="10-digit mobile number"/></Field><Field label="Branch"><input name="city" maxLength="100" placeholder="Branch or city"/></Field><Field label="Onboarding date"><input name="onboarding_date" required type="text" inputMode="numeric" pattern="[0-9]{2}-[0-9]{2}-[0-9]{4}" defaultValue={todayForDateField()} placeholder="DD-MM-YYYY" title="Enter date as DD-MM-YYYY"/></Field><Field label="Address"><textarea name="address" maxLength="500" placeholder="Address"/></Field><Field label="Status"><select name="status" defaultValue="ACTIVE"><option value="ACTIVE">Active</option><option value="INACTIVE">In-active</option></select></Field>
 <div className="form-actions"><Button type="submit" disabled={saving}>{saving?'Saving…':'Save customer'}</Button><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button></div>{error&&<p role="alert" className="notice">{error}</p>}
 </form></Panel>
}
function CustomerEditForm({customer,onClose,onSaved}){
 const [saving,setSaving]=useState(false),[error,setError]=useState('')
 async function submit(e){e.preventDefault();setError('');setSaving(true);const form=new FormData(e.currentTarget);try{await editCustomer(customer.id,{full_name:form.get('full_name'),mobile_number:form.get('mobile_number'),city:form.get('city'),address:form.get('address'),onboarding_date:form.get('onboarding_date'),status:form.get('status')});await onSaved()}catch(err){setError(err.response?.data?.message||'Could not update customer.')}finally{setSaving(false)}}
 return <Panel title="Edit customer" subtitle={`Update details for ${customer.customer_code}.`}><form className="form-grid" onSubmit={submit}><Field label="Customer name"><input name="full_name" required maxLength="150" defaultValue={customer.full_name}/></Field><Field label="Mobile number"><input name="mobile_number" required inputMode="numeric" pattern="[0-9]{10}" maxLength="10" defaultValue={customer.mobile_number}/></Field><Field label="Branch"><input name="city" maxLength="100" defaultValue={customer.city||customer.district||''}/></Field><Field label="Onboarding date"><input name="onboarding_date" required type="date" defaultValue={dateFilterValue(customer.onboarding_date||customer.created_at)}/></Field><Field label="Address"><textarea name="address" maxLength="255" defaultValue={customer.address||''}/></Field><Field label="Status"><select name="status" defaultValue={customer.status}><option value="ACTIVE">Active</option><option value="INACTIVE">In-active</option></select></Field>{error&&<p role="alert" className="notice">{error}</p>}<div className="form-actions"><Button type="submit" disabled={saving}>{saving?'Saving…':'Save changes'}</Button><Button variant="secondary" onClick={onClose}>Cancel</Button></div></form></Panel>
}
function LoanForm({onClose,onSaved,defaultProduct="",goldOnly=false}){
 const [availableCustomers,setAvailableCustomers]=useState([])
 const [availableProducts,setAvailableProducts]=useState([])
 const [productId,setProductId]=useState('')
 const [loading,setLoading]=useState(true)
 const [loadError,setLoadError]=useState('')
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const selected=availableProducts.find(p=>String(p.id)===productId)
 const currency=value=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value))
 useEffect(()=>{
  const controller=new AbortController()
  Promise.all([getCustomersForLoans(controller.signal),getAvailableLoanProducts(controller.signal,goldOnly)])
   .then(([customers,items])=>{
    if(controller.signal.aborted)return
    setAvailableCustomers(customers)
    setAvailableProducts(items)
    const preferred=items.find(p=>p.product_name===defaultProduct)
    setProductId(preferred?String(preferred.id):items.length===1?String(items[0].id):'')
   }).catch(err=>{
    if(!controller.signal.aborted)setLoadError(err.response?.data?.message||'Could not load customers or products.')
   }).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
  return ()=>controller.abort()
 },[goldOnly,defaultProduct])
 async function submit(e){
  e.preventDefault()
  if(!selected||saving)return
  setError('');setSuccess('');setSaving(true)
  const formElement=e.currentTarget
  const form=new FormData(formElement)
  const loan={
   customer_id:form.get('customer_id'),
   loan_product_id:selected.id,
   loan_tenure:form.get('loan_tenure'),
   principal_amount:form.get('principal_amount'),
   notes:form.get('notes'),
   terms_version:selected.terms_version
  }
  try{
   const result=goldOnly?await createGoldLoan(loan):await createLoan(loan)
   setSuccess(result.loan_code+' saved successfully. Status: Pending.')
   formElement.reset()
   await onSaved()
  }catch(err){
   setError(err.response?.data?.message||'Could not save this loan. Check the loan list before retrying.')
  }finally{setSaving(false)}
 }
 return <Panel title={goldOnly?'New gold loan':'New loan'} subtitle="Review the active product terms before submitting a pending loan." action={<Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>}>
  <form className="form-grid" onSubmit={submit}>
   <Field label="Customer"><select name="customer_id" required defaultValue="" disabled={loading||saving||!availableCustomers.length}>
    <option value="" disabled>{loading?'Loading customers…':'Select a customer'}</option>
    {availableCustomers.map(c=><option key={c.id} value={c.id}>{c.full_name} · {c.customer_code}</option>)}
   </select></Field>
   <Field label="Loan product"><select name="loan_product_id" required value={productId} disabled={loading||saving||!availableProducts.length} onChange={e=>{setProductId(e.target.value);setError('');setSuccess('')}}>
    <option value="" disabled>{loading?'Loading products…':'Select a product'}</option>
    {availableProducts.map(p=><option key={p.id} value={p.id}>{p.product_code} · {p.product_name}</option>)}
   </select></Field>
   {selected&&<>
    <div className="notice" style={{gridColumn:'1 / -1'}}>
     <strong>{selected.product_name} — product terms</strong>
     <div>Amount: {currency(selected.min_amount)} – {currency(selected.max_amount)}</div>
     <div>Interest: {Number(selected.interest_rate)}% / {selected.interest_period.toLowerCase()} · {selected.interest_method.replaceAll('_',' ').toLowerCase()}</div>
     <div>Repayment: {selected.repayment_frequency.replaceAll('_',' ').toLowerCase()}</div>
     <div>Tenure: {selected.min_tenure}–{selected.max_tenure} {selected.tenure_unit.toLowerCase()}</div>
     <div>Processing fee: {selected.processing_fee_type==='FIXED'?currency(selected.processing_fee):Number(selected.processing_fee)+'%'}</div>
    </div>
    <Field label="Principal amount (₹)"><input key={'amount-'+selected.id} name="principal_amount" type="number" required min={selected.min_amount} max={selected.max_amount} step="0.01" disabled={saving}/></Field>
    <Field label={'Tenure ('+selected.tenure_unit.toLowerCase()+')'}><input key={'tenure-'+selected.id} name="loan_tenure" type="number" required min={selected.min_tenure} max={selected.max_tenure} step="1" disabled={saving}/></Field>
   </>}
   <Field label="Notes"><textarea name="notes" maxLength="2000" placeholder="Optional notes" disabled={saving}/></Field>
   {loadError&&<p role="alert" className="notice">{loadError}</p>}
   {!loading&&!loadError&&!availableCustomers.length&&<p className="notice">No active customers. <Link to="/customers">Open customers</Link>.</p>}
   {!loading&&!loadError&&!availableProducts.length&&<p className="notice">No active products in this category. Ask an administrator to configure and activate a product.</p>}
   {error&&<p role="alert" className="notice">{error}</p>}
   {success&&<p role="status" className="notice">{success}</p>}
   <div className="form-actions">
    <Button type="submit" disabled={saving||loading||Boolean(loadError)||!selected||!availableCustomers.length}>{saving?'Saving…':'Submit loan'}</Button>
    <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
   </div>
  </form>
 </Panel>
}
export function CustomersPage({user}){
 const [params,update]=useQuery()
 const q=params.get('q')||'',customerId=params.get('customerId')||'',customerStatus=params.get('customerStatus')||'',onboardingFrom=params.get('onboardingFrom')||'',onboardingTo=params.get('onboardingTo')||''
 const preview=params.get('new')==='1'
 const canEdit=user?.role==='ADMIN'||user?.permissions?.customers?.includes('edit')
 const canShare=user?.role==='ADMIN'||user?.permissions?.customers?.includes('share')
 const canDelete=user?.role==='ADMIN'||user?.permissions?.customers?.includes('delete')
 const [allRows,setAllRows]=useState([]),[loadError,setLoadError]=useState(''),[successMessage,setSuccessMessage]=useState(''),[loading,setLoading]=useState(true),[deletingCustomer,setDeletingCustomer]=useState(null)
 const refresh=useCallback(async(signal)=>{setLoadError('');setLoading(true);try{const data=await getCustomers();if(signal?.aborted)return;setAllRows(data.map(c=>({recordId:c.id,id:c.customer_code,name:c.full_name,mobile:c.mobile_number,area:c.city||c.district||'—',onboarded:c.onboarding_date||c.created_at,status:c.status||'Active'})))}catch(e){if(!signal?.aborted)setLoadError(e.response?.data?.message||'Could not load customers. Check your sign-in and database connection.')}finally{if(!signal?.aborted)setLoading(false)}},[])
 useEffect(()=>{
  const controller=new AbortController()
  Promise.resolve().then(()=>{
   if(!controller.signal.aborted)return refresh(controller.signal)
  })
  return()=>controller.abort()
 },[refresh])
 async function removeCustomer(row){
  if(!window.confirm(`Delete customer ${row.name} (${row.id})? This cannot be undone.`))return
  setDeletingCustomer(row.recordId);setLoadError('');setSuccessMessage('')
  try{await deleteCustomer(row.recordId);await refresh();setSuccessMessage('Customer deleted successfully.')}
  catch(e){setLoadError(e.response?.data?.message||'Could not delete this customer.')}
  finally{setDeletingCustomer(null)}
 }
 const fromDate=parseDisplayDate(onboardingFrom),toDate=parseDisplayDate(onboardingTo)
 const rows=filterRows(allRows,q).filter(row=>{const date=dateFilterValue(row.onboarded);return (!customerId||row.id===customerId)&&(!customerStatus||row.status.toLowerCase()===customerStatus.toLowerCase())&&(!fromDate||date>=fromDate)&&(!toDate||date<=toDate)}).map((row,index)=>({...row,sno:index+1}))
 return <><PageHeading title="Customers" description="Search customer records and open a profile to view details and loan accounts." action={<div className="heading-actions">{canShare&&<Button variant="secondary" disabled={loading||!rows.length} onClick={()=>exportCustomers(rows)}><Download size={18}/> Export</Button>}{canEdit&&<Button onClick={()=>update('new','1')}><Plus size={18}/> New customer</Button>}</div>}/>{preview&&canEdit&&<CustomerForm onClose={()=>update('new','')} onCreated={async()=>{await refresh();update('new','')}}/>}<Panel title="Customer directory" subtitle={rows.length+' customers'}><div className="filters"><SearchBar value={q} onChange={v=>update('q',v)} placeholder="Search name or ID"/><select aria-label="Filter by customer ID" value={customerId} onChange={e=>update('customerId',e.target.value)}><option value="">All customer IDs</option>{allRows.map(row=><option key={row.id} value={row.id}>{row.id}</option>)}</select><div className="customer-date-filters"><input aria-label="Onboarding date from" type="date" value={onboardingFrom} onChange={e=>update('onboardingFrom',e.target.value)}/><input aria-label="Onboarding date to" type="date" value={onboardingTo} onChange={e=>update('onboardingTo',e.target.value)}/></div><select aria-label="Filter by status" value={customerStatus} onChange={e=>update('customerStatus',e.target.value)}><option value="">All statuses</option><option value="Active">Active</option><option value="Inactive">In-active</option></select></div>{loadError&&<p className="notice" role="alert">{loadError}</p>}{successMessage&&<p className="notice" role="status">{successMessage}</p>}{loading?<p className="empty">Loading customers…</p>:<DataTable rows={rows} columns={[{key:'sno',label:'S.NO'},{key:'id',label:'Customer ID',render:r=><Link className="text-link" to={`/customers/${r.recordId}`}>{r.id} <ArrowRight size={14}/></Link>},{key:'name',label:'Name'},{key:'mobile',label:'Contact'},{key:'area',label:'Location / Branch'},{key:'onboarded',label:'Onboarding date',render:r=>formatDate(r.onboarded)},{key:'status',label:'Status',render:r=><Badge>{r.status}</Badge>},{key:'view',label:'Loans',render:r=><Link className="text-link" to={'/loans?q='+r.id}>View loans <ArrowRight size={14}/></Link>},...(canDelete?[{key:'delete',label:'Delete',render:r=><Button variant="secondary" disabled={deletingCustomer!==null} onClick={()=>removeCustomer(r)}><Trash2 size={15}/>{deletingCustomer===r.recordId?'Deleting…':'Delete'}</Button>}]:[])]}/>}</Panel></>
}

export function CustomerDetailsPage({user}){
 const {id}=useParams()
 const [customer,setCustomer]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('')
 const [editing,setEditing]=useState(false)
 const canEdit=user?.role==='ADMIN'||user?.permissions?.customers?.includes('edit')
 useEffect(()=>{
  const controller=new AbortController()
  Promise.resolve().then(async()=>{
   if(controller.signal.aborted)return
   setLoading(true)
   setError('')
   try{
    const data=await getCustomer(id,controller.signal)
    if(!controller.signal.aborted)setCustomer(data)
   }catch(e){
    if(!controller.signal.aborted){
     setError(e.response?.data?.message||'Could not load customer details.')
    }
   }finally{
    if(!controller.signal.aborted)setLoading(false)
   }
  })
  return()=>controller.abort()
 },[id])
 if(loading)return <p className="empty">Loading customer details…</p>
 if(error)return <><PageHeading title="Customer details"/><p role="alert" className="notice">{error}</p><Link className="button secondary" to="/customers"><ArrowLeft size={16}/> Back to customers</Link></>
 const status=customer.status==='ACTIVE'?'Active':'In-active'
 return <><PageHeading title={customer.full_name} description="Customer profile and saved loan accounts." action={<div className="heading-actions">{canEdit&&<Button variant="secondary" onClick={()=>setEditing(v=>!v)}>{editing?'Close edit':'Edit customer'}</Button>}<Link className="button secondary" to="/customers"><ArrowLeft size={16}/> Customers</Link></div>}/>{editing&&canEdit&&<CustomerEditForm customer={customer} onClose={()=>setEditing(false)} onSaved={async()=>{const updated=await getCustomer(id);setCustomer(updated);setEditing(false)}}/>}<Panel title="Customer information" subtitle={customer.customer_code}><div className="customer-details-grid">{[['Customer ID',customer.customer_code],['Name',customer.full_name],['Location',customer.city||customer.district||'—'],['Onboarding date',formatDate(customer.onboarding_date||customer.created_at)],['Status',status],['Mobile',customer.mobile_number],['Email',customer.email||'—'],['Address',customer.address||'—'],['Occupation',customer.occupation||'—']].map(([label,value])=><div className="customer-detail" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></Panel><Panel title="Loan plans" subtitle={`${customer.loans.length} saved loan${customer.loans.length===1?'':'s'}`}>{customer.loans.length?<DataTable rows={customer.loans} columns={[{key:'loan_code',label:'Loan ID'},{key:'product',label:'Loan plan'},{key:'principal_amount',label:'Principal',render:r=>money(Number(r.principal_amount))},{key:'status',label:'Status',render:r=><Badge>{loanDisplayStatus(r)}</Badge>},{key:'created_at',label:'Created',render:r=>new Date(r.created_at).toLocaleDateString()}]}/>:<p className="empty">No loan plans are linked to this customer yet.</p>}</Panel></>
}
function loanDisplayStatus(loan){
 if(loan.approval_decision==='REJECTED')return 'Rejected'
 if(loan.status==='PENDING')return loan.approval_decision==='APPROVED'?'Approved':'Pending'
 return loan.status==='ACTIVE'?'Active':loan.status==='CLOSED'?'Closed':loan.status||'Unknown'
}
export function LoansPage({user,gold=false,dues=false}){
 const [params,update]=useQuery()
 const q=params.get('q')||'',type=gold?'':params.get('type')||'',status=params.get('status')||''
 const permissionKey=gold?'goldLoans':dues?'dues':'loans'
 const canEdit=!dues&&(user?.role==='ADMIN'||user?.permissions?.[permissionKey]?.includes('edit'))
 const canShare=!dues&&(user?.role==='ADMIN'||user?.permissions?.[permissionKey]?.includes('share'))
 const canDelete=!dues&&(user?.role==='ADMIN'||user?.permissions?.[permissionKey]?.includes('delete'))
 const [savedLoans,setSavedLoans]=useState([]),[loadingLoans,setLoadingLoans]=useState(!dues),[loanLoadError,setLoanLoadError]=useState(''),[loanNotice,setLoanNotice]=useState(''),[deletingLoan,setDeletingLoan]=useState(null),[editingLoan,setEditingLoan]=useState(null),[savingLoan,setSavingLoan]=useState(false)
 const refreshLoans=useCallback(async(signal)=>{setLoanLoadError('');setLoadingLoans(true);try{const data=await getLoans(undefined,gold);if(signal?.aborted)return;setSavedLoans(data.map(l=>({recordId:l.id,id:l.loan_code,customer:l.full_name+' · '+l.customer_code,type:l.product,principal:Number(l.principal_amount),notes:l.notes||'',status:loanDisplayStatus(l),loanProtected:Boolean(l.approval_decision||Number(l.terms_completed))})))}catch(e){if(!signal?.aborted)setLoanLoadError(e.response?.data?.message||'Could not load saved loans. Check your sign-in and database connection.')}finally{if(!signal?.aborted)setLoadingLoans(false)}},[gold,setLoanLoadError,setLoadingLoans,setSavedLoans])
 async function saveLoanEdit(event){
  event.preventDefault();if(!editingLoan||savingLoan)return
  const form=new FormData(event.currentTarget);setLoanLoadError('');setLoanNotice('');setSavingLoan(true)
  try{await editLoan(editingLoan.recordId,{principal_amount:form.get('principal_amount'),notes:form.get('notes')});setEditingLoan(null);await refreshLoans();setLoanNotice(`${editingLoan.id} updated successfully.`)}
  catch(e){setLoanLoadError(e.response?.data?.message||'Could not update this loan account.')}
  finally{setSavingLoan(false)}
 }
 async function removeLoan(row){
  if(row.loanProtected)return

  if(!window.confirm(`Delete loan ${row.id}? This cannot be undone.`))return
  setDeletingLoan(row.recordId);setLoanLoadError('')
  try{await deleteLoan(row.recordId,gold);await refreshLoans()}
  catch(e){setLoanLoadError(e.response?.data?.message||'Could not delete this loan.')}
  finally{setDeletingLoan(null)}
 }
 useEffect(()=>{
  if(dues)return
  const controller=new AbortController()
  Promise.resolve().then(()=>{
   if(!controller.signal.aborted)return refreshLoans(controller.signal)
  })
  return()=>controller.abort()
 },[dues,refreshLoans])
 const sourceRows=dues?[]:savedLoans
 const rows=filterRows(sourceRows,q).filter(l=>(!type||l.type===type)&&(!status||l.status===status)&&(!dues||l.due>0))
 const columns=dues?[{key:'id',label:'Loan ID'},{key:'customer',label:'Customer'},{key:'type',label:'Product'},{key:'principal',label:'Principal',render:r=>money(r.principal)},{key:'outstanding',label:'Outstanding',render:r=>money(r.outstanding)},{key:'due',label:'Due amount',render:r=>money(r.due)},{key:'status',label:'Status',render:r=><Badge>{r.status}</Badge>}]:[{key:'id',label:'Loan ID'},{key:'customer',label:'Customer'},{key:'type',label:'Product'},{key:'principal',label:'Principal',render:r=>money(r.principal)},{key:'status',label:'Status',render:r=><Badge>{r.status}</Badge>},...(!gold&&canEdit?[{key:'edit',label:'Edit',render:r=><Button variant="secondary" disabled={savingLoan||deletingLoan!==null} onClick={()=>{setLoanNotice('');setLoanLoadError('');setEditingLoan(r)}}>Edit</Button>}]:[]),...(canDelete?[{key:'delete',label:'Delete',render:r=>(r.loanProtected?<Button variant="secondary" disabled title="Loans with approval or completed-terms history are protected from deletion"><Trash2 size={15}/>Protected</Button>:(<Button variant="secondary" disabled={deletingLoan!==null||savingLoan} onClick={()=>removeLoan(r)}><Trash2 size={15}/>{deletingLoan===r.recordId?'Deleting…':'Delete'}</Button>))}]:[])]
 return <><PageHeading title={gold?'Gold loans':dues?'Due payments':'Loan accounts'} description={dues?'Review accounts with due or overdue amounts.':'Create and review saved loan records by customer, product and status.'} action={!dues&&<div className="heading-actions">{canShare&&<Button variant="secondary" disabled={loadingLoans||rows.length===0} onClick={()=>exportLoans(rows)}><Download size={18}/> Export</Button>}{canEdit&&<Button onClick={()=>update('new','1')}><Plus size={18}/> New loan</Button>}</div>}/>{params.get('new')==='1'&&canEdit&&<LoanForm key={(gold?'gold':'loan')+':'+type} goldOnly={gold} defaultProduct={type} onClose={()=>update('new','')} onSaved={()=>refreshLoans()}/>}<Panel title={dues?'Payment schedule preview':'Loan history'} subtitle={dues?rows.length+' saved records':rows.length+' saved loans'}>{editingLoan&&<form className="form-grid" onSubmit={saveLoanEdit}><h3>Edit loan {editingLoan.id}</h3><Field label="Customer"><input value={editingLoan.customer} disabled/></Field><Field label="Product"><input value={editingLoan.type} disabled/></Field><Field label="Principal amount (₹)"><input name="principal_amount" required type="number" min="0.01" max="9999999999999.99" step="0.01" defaultValue={editingLoan.principal.toFixed(2)}/></Field><Field label="Notes"><textarea name="notes" maxLength="2000" defaultValue={editingLoan.notes}/></Field><div className="form-actions"><Button type="submit" disabled={savingLoan}>{savingLoan?'Saving…':'Save changes'}</Button><Button type="button" variant="secondary" disabled={savingLoan} onClick={()=>setEditingLoan(null)}>Cancel</Button></div></form>}<div className="filters"><SearchBar value={q} onChange={v=>update('q',v)} placeholder="Search loan or customer"/>{!gold&&<select aria-label="Loan product" value={type} onChange={e=>update('type',e.target.value)}><option value="">All products</option>{[...new Set(dues?[]:[...savedLoans.map(row=>row.type),...(type?[type]:[])])].sort().map(p=><option key={p}>{p}</option>)}</select>}<select aria-label="Loan status" value={status} onChange={e=>update('status',e.target.value)}><option value="">All statuses</option>{(dues?['Due today','Overdue']:['Pending','Approved','Rejected','Active','Closed']).map(p=><option key={p}>{p}</option>)}</select></div>{!dues&&loanLoadError&&<p className="notice" role="alert">{loanLoadError}</p>}{!dues&&loanNotice&&<p className="notice" role="status">{loanNotice}</p>}{!dues&&loadingLoans?<p className="empty">Loading saved loans…</p>:<DataTable rows={rows} columns={columns}/>}</Panel></>
}
export function ModulePage({title,description}){
 return <><PageHeading title={title} description={description}/><Panel title="Module planned"><div className="module-empty"><Info size={34}/><h3>Available in a later phase</h3><p>This navigation page is ready. Financial calculations and records will be connected after the database and business rules are approved.</p><Link className="button secondary" to="/">Back to dashboard</Link></div></Panel></>
}
export function SettingsPage(){
 const [status,setStatus]=useState('Not checked')
 async function check(){setStatus('Checking…');try{const data=await checkDatabase();setStatus(data.status==='OK'?'MySQL database connected':'Unexpected database response')}catch(e){setStatus(e.response?.status===503?'MySQL database unavailable. Check backend database settings.':'Backend unavailable. Start the local server on port 5057.')}}
 return <><PageHeading title="Settings" description="Development environment and connection status."/><Panel title="Database connection" subtitle="Checks the configured MySQL database"><div className="settings-row"><Database size={28}/><div><strong>Finance database</strong><p role="status">{status}</p></div><Button variant="secondary" disabled={status==='Checking…'} onClick={check}>Check connection</Button></div></Panel><Panel title="Trash bin" subtitle="Deleted customers and loans can be restored here."><div className="settings-row"><Trash2 size={28}/><div><strong>Deleted records</strong><p>Review, restore, or permanently delete archived customers and loans.</p></div><Link className="button secondary" to="/trash">Open Trash bin</Link></div></Panel><Panel title="Authentication and permissions"><div className="notice">Admins can manage staff accounts and roles in User management. Apply the users migration before using account administration. This is not a production-ready finance portal.</div></Panel></>
}

export function TrashBinPage({user}){
 const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busyId,setBusyId]=useState(null)
 const canRestore=user?.role==='ADMIN'||user?.permissions?.trash?.includes('edit')
 const canDelete=user?.role==='ADMIN'||user?.permissions?.trash?.includes('delete')
 const refresh=useCallback(async(signal)=>{
  setLoading(true)
  setError('')
  try{
   const data=await getTrash()
   if(!signal?.aborted)setItems(data)
  }catch(e){
   if(!signal?.aborted)setError(e.response?.data?.message||'Could not load the Trash bin.')
  }finally{
   if(!signal?.aborted)setLoading(false)
  }
 },[])
 useEffect(()=>{
  const controller=new AbortController()
  Promise.resolve().then(()=>{
   if(!controller.signal.aborted)return refresh(controller.signal)
  })
  return()=>controller.abort()
 },[refresh])
 async function restore(item){
  setBusyId(item.id);setError('');setNotice('')
  try{await restoreTrashItem(item.id);await refresh();setNotice(`${item.display_label} restored successfully.`)}catch(e){setError(e.response?.data?.message||'Could not restore this item.')}finally{setBusyId(null)}
 }
 async function permanentlyDelete(item){
  if(!window.confirm('Are you sure you want to permanently delete this record? This action cannot be undone. The released ID will be available for reuse.'))return
  setBusyId(item.id);setError('');setNotice('')
  try{await permanentlyDeleteTrashItem(item.id);await refresh();setNotice('Item permanently deleted.')}catch(e){setError(e.response?.data?.message||'Could not permanently delete this item.')}finally{setBusyId(null)}
 }
 async function emptyAll(){
  if(!window.confirm('Are you sure you want to permanently delete this record? This action cannot be undone. The released ID will be available for reuse.'))return
  setBusyId('all');setError('');setNotice('')
  try{const result=await emptyTrash();await refresh();setNotice(result.message||'Trash bin emptied successfully.')}catch(e){setError(e.response?.data?.message||'Could not empty the Trash bin.')}finally{setBusyId(null)}
 }
 const rows=items.map(item=>{const data=typeof item.record_data==='string'?JSON.parse(item.record_data):item.record_data;const loanProduct=data?.product;return {...item,type:item.entity_type==='CUSTOMER'?'Customer':loanProduct==='Gold Loan'?'Gold loan':'Loan account',deleted_at:new Date(item.deleted_at).toLocaleString()}})
 return <><PageHeading title="Trash bin" description="Deleted customers and loans are kept here until restored or permanently deleted."/><Panel title="Deleted records" subtitle={`${items.length} item${items.length===1?'':'s'}`} action={canDelete&&items.length>0&&<Button variant="secondary" disabled={busyId!==null} onClick={emptyAll}><Trash2 size={15}/>Empty Trash Bin</Button>}>{error&&<p className="notice" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}{loading?<p className="empty">Loading Trash bin…</p>:<DataTable rows={rows} columns={[{key:'type',label:'Type'},{key:'display_label',label:'Record'},{key:'deleted_at',label:'Deleted'},...(canRestore?[{key:'restore',label:'Restore',render:r=><Button variant="secondary" disabled={busyId!==null} onClick={()=>restore(r)}><Undo2 size={15}/>{busyId===r.id?'Working…':'Restore'}</Button>}]:[]),...(canDelete?[{key:'delete',label:'Delete forever',render:r=><Button variant="secondary" disabled={busyId!==null} onClick={()=>permanentlyDelete(r)}><Trash2 size={15}/>Delete forever</Button>}]:[])]} empty="Trash bin is empty."/>}</Panel></>
}

export function UsersPage(){
 const [rows,setRows]=useState([])
 const [loading,setLoading]=useState(true)
 const [error,setError]=useState('')
 const [loadError,setLoadError]=useState('')
 const [showForm,setShowForm]=useState(false)
 const [saving,setSaving]=useState(false)
 const [notice,setNotice]=useState('')
 const [editingUser,setEditingUser]=useState(null)
 const [resetPasswordInEdit,setResetPasswordInEdit]=useState(false)
 const [deletingUser,setDeletingUser]=useState(null)
 const refresh=useCallback(async(signal)=>{
  setLoadError('')
  setLoading(true)
  try{
   const data=await getUsers()
   if(!signal?.aborted)setRows(data)
  }catch(e){
   if(!signal?.aborted)setLoadError(e.response?.data?.message||'Could not load users. Apply the users migration and retry.')
  }finally{
   if(!signal?.aborted)setLoading(false)
  }
 },[])
 useEffect(()=>{
  const controller=new AbortController()
  Promise.resolve().then(()=>{
   if(!controller.signal.aborted)return refresh(controller.signal)
  })
  return()=>controller.abort()
 },[refresh])
 async function submit(e){
  e.preventDefault();setError('');setNotice('');setSaving(true)
  const formElement=e.currentTarget
  const form=new FormData(formElement)
  try{await createUser({full_name:form.get('full_name'),username:form.get('username'),password:form.get('password'),role:form.get('role'),status:form.get('status'),...moduleAccessFromForm(form)});setNotice('User created. Share the initial password securely.');formElement.reset();setShowForm(false);await refresh()}
  catch(err){setError(err.response?.data?.message||'Could not create user.')}
  finally{setSaving(false)}
 }
 async function removeUser(user){
  if(!window.confirm(`Delete user ${user.username}? This cannot be undone.`))return
  setError('');setDeletingUser(user.id)
  try{await deleteUser(user.id);setNotice(`User ${user.username} deleted.`);await refresh()}
  catch(err){setError(err.response?.data?.message||'Could not delete user.')}
  finally{setDeletingUser(null)}
 }
 async function saveUser(e){
  e.preventDefault();setError('');setNotice('');setSaving(true)
  const formElement=e.currentTarget,form=new FormData(formElement)
  const password=form.get('password'),confirmation=form.get('confirm_password')
  if(resetPasswordInEdit&&password!==confirmation){setError('The passwords do not match.');setSaving(false);return}
  try{
   const updated=await editUser(editingUser.id,{full_name:form.get('full_name'),username:form.get('username'),role:form.get('role'),status:form.get('status'),...moduleAccessFromForm(form),...(resetPasswordInEdit?{password}: {})})
   if(updated.status!==form.get('status')){
    setError('The server did not save the selected status. Restart the backend on port 5057, then try again.')
    return
   }
   setNotice(resetPasswordInEdit?'User details saved and password reset. They will need to sign in again.':'User details updated.');setEditingUser(null);setResetPasswordInEdit(false);await refresh()
  }
  catch(err){setError(err.response?.data?.message||err.message||'Could not update user.')}
  finally{setSaving(false)}
 }
 return <><PageHeading title="User management" description="Create staff accounts and manage who can sign in." action={<Button onClick={()=>setShowForm(v=>!v)}><UserRoundPlus size={17}/>{showForm?'Close':'New user'}</Button>}/>
 {notice&&<p className="notice" role="status">{notice}</p>}
 {error&&<p className="notice" role="alert">{error}</p>}
 {loadError&&<p className="notice" role="alert">{loadError}</p>}
 {showForm&&<Panel title="Create user" subtitle="Choose this account's status, module access and password."><form className="form-grid" onSubmit={submit}><Field label="Full name"><input name="full_name" required maxLength="150" autoComplete="name"/></Field><Field label="Username"><input name="username" required minLength="3" maxLength="100" autoComplete="username"/></Field><PasswordField label="Temporary password" name="password"/><Field label="Role"><select name="role" defaultValue="STAFF"><option value="STAFF">User role</option><option value="ADMIN">Admin role</option></select></Field><Field label="Status"><select name="status" defaultValue="ACTIVE"><option value="ACTIVE">Active</option><option value="INACTIVE">In-active</option></select></Field><ModuleAccessField/><div className="form-actions"><Button type="submit" disabled={saving}>{saving?'Creating…':'Create user'}</Button><Button variant="secondary" onClick={()=>setShowForm(false)}>Cancel</Button></div></form></Panel>}
 {editingUser&&<Panel title={`Edit ${editingUser.username}`} subtitle="Update the user's details, status, and module access. You can optionally reset their password here."><form className="form-grid" onSubmit={saveUser}><Field label="Full name"><input name="full_name" required maxLength="150" defaultValue={editingUser.full_name}/></Field><Field label="Username"><input name="username" required minLength="3" maxLength="100" defaultValue={editingUser.username}/></Field><Field label="Role"><select name="role" defaultValue={editingUser.role}><option value="STAFF">User role</option><option value="ADMIN">Admin role</option></select></Field><Field label="Status"><select name="status" defaultValue={editingUser.status}><option value="ACTIVE">Active</option><option value="INACTIVE">In-active</option></select></Field><ModuleAccessField key={editingUser.id} initialModules={editingUser.modules} initialPermissions={editingUser.permissions}/><label className="user-reset-toggle"><input type="checkbox" checked={resetPasswordInEdit} onChange={()=>setResetPasswordInEdit(v=>!v)}/> Reset password</label>{resetPasswordInEdit&&<><PasswordField label="New password" name="password"/><PasswordField label="Confirm new password" name="confirm_password"/></>}<div className="form-actions"><Button type="submit" disabled={saving}>{saving?'Saving…':'Save changes'}</Button><Button variant="secondary" onClick={()=>{setEditingUser(null);setResetPasswordInEdit(false)}}>Cancel</Button></div></form></Panel>}
 <Panel title="Staff accounts" subtitle={loadError?'Account list unavailable':`${rows.length} users`}>
 {loading?<p className="empty">Loading users…</p>:loadError?<p className="empty">User accounts could not be fetched. Apply the migration shown above, then reload this page.</p>:<DataTable rows={rows} columns={[{key:'full_name',label:'Name'},{key:'username',label:'Username'},{key:'role',label:'Role',render:r=>r.role==='ADMIN'?'Admin role':'User role'},{key:'modules',label:'Modules',render:r=>r.role==='ADMIN'?'All modules':r.modules.map(moduleLabel).join(', ')||'None'},{key:'status',label:'Status',render:r=><Badge>{r.status}</Badge>},{key:'action',label:'Actions',render:r=><div className="user-actions"><Button variant="secondary" onClick={()=>{setEditingUser(r);setResetPasswordInEdit(false)}}>Edit</Button><Button variant="secondary" disabled={deletingUser!==null} onClick={()=>removeUser(r)}><Trash2 size={14}/>{deletingUser===r.id?'Deleting…':'Delete'}</Button></div>}]} empty="No user accounts found."/>}
 </Panel></>
}
