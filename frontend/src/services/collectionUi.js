import {paise} from './repaymentUi.js'
export const PAYMENT_MODES=[['CASH','Cash'],['BANK_TRANSFER','Bank transfer'],['UPI','UPI'],['CHEQUE','Cleared cheque']]
export const POLICY_LABELS={FULL_INSTALLMENT:'Full installment only',INTEREST_FIRST:'Partial allowed · interest first',PRINCIPAL_FIRST:'Partial allowed · principal first'}
export const COLLECTION_LABELS={OUTSTANDING:'Outstanding',FULLY_PAID:'Fully paid',REVIEW_REQUIRED:'Review required',PAID:'Paid',OVERDUE:'Overdue',DUE_TODAY:'Due today',UPCOMING:'Upcoming'}
export function inputPaise(v){return typeof v==='string'&&/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(v)?paise(v):null}
export const decimal=n=>(n/100n).toString()+'.'+String(n%100n).padStart(2,'0')
export function previewSplit(ledger,amount){
  if(!ledger?.can_record||!ledger.next_installment||!Object.hasOwn(POLICY_LABELS,ledger.allocation_policy))return null
  const paid=inputPaise(amount),p=paise(ledger.next_installment.principal_remaining),i=paise(ledger.next_installment.interest_remaining)
  if(p===null||i===null||paid===null||paid<=0n||paid>p+i)return null
  if(ledger.allocation_policy==='FULL_INSTALLMENT'&&paid!==p+i)return null
  let principal,interest
  if(ledger.allocation_policy==='FULL_INSTALLMENT'){principal=p;interest=i}
  else if(ledger.allocation_policy==='INTEREST_FIRST'){interest=paid<i?paid:i;principal=paid-interest}
  else{principal=paid<p?paid:p;interest=paid-principal}
  return {principal_received:decimal(principal),interest_received:decimal(interest),amount:decimal(paid)}
}
export function validLedger(d,id){
  if(!d||String(d.loan_id)!==String(id)||!Array.isArray(d.installments)||d.installments.length<1||d.installments.length>3660||
    !Object.hasOwn(POLICY_LABELS,d.allocation_policy)||typeof d.can_record!=='boolean')return false
  const principal=paise(d.principal_amount),interest=paise(d.total_interest),payable=paise(d.total_payable),received=paise(d.total_received),
    pp=paise(d.principal_received),ip=paise(d.interest_received)
  if([principal,interest,payable,received,pp,ip].some(v=>v===null)||principal<=0n||pp>principal||ip>interest||
    payable!==principal+interest||received!==pp+ip||paise(d.outstanding)!==payable-received||
    paise(d.outstanding_principal)!==principal-pp||paise(d.outstanding_interest)!==interest-ip)return false
  let totalRows=0n,totalPaid=0n,ppRows=0n,ipRows=0n,pDue=0n,iDue=0n,firstUnpaid=null
  for(const [i,r] of d.installments.entries()){
    const t=paise(r.total_due),p=paise(r.amount_paid),o=paise(r.outstanding),rp=paise(r.principal_paid),ri=paise(r.interest_paid),pd=paise(r.principal_due),id=paise(r.interest_due)
    if(!r.installment_id||Number(r.installment_no)!==i+1||[t,p,o,rp,ri,pd,id].some(v=>v===null)||
      t<=0n||t!==pd+id||p!==rp+ri||rp>pd||ri>id||p>t||o!==t-p||
      (firstUnpaid&&p>0n))return false
    if(o>0n&&!firstUnpaid)firstUnpaid=r
    totalRows+=t;totalPaid+=p;ppRows+=rp;ipRows+=ri;pDue+=pd;iDue+=id
  }
  if(totalRows!==payable||totalPaid!==received||ppRows!==pp||ipRows!==ip||pDue!==principal||iDue!==interest)return false
  if(firstUnpaid){
    const n=d.next_installment
    if(!n||String(n.installment_id)!==String(firstUnpaid.installment_id)||n.due_date!==firstUnpaid.due_date||
       paise(n.principal_remaining)!==paise(firstUnpaid.principal_due)-paise(firstUnpaid.principal_paid)||
       paise(n.interest_remaining)!==paise(firstUnpaid.interest_due)-paise(firstUnpaid.interest_paid)||
       paise(n.outstanding)!==paise(firstUnpaid.outstanding))return false
  }else if(d.next_installment!==null||d.can_record)return false
  return !d.can_record||(typeof d.quote_hash==='string'&&/^[a-f0-9]{64}$/.test(d.quote_hash)&&firstUnpaid!==null)
}
export function createRequestKey(random=globalThis.crypto){
  if(!random?.getRandomValues)throw new Error('Secure random generator unavailable')
  return Array.from(random.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
}
export function validReceipt(r,loanId,body){
  if(!r||String(r.loan_id)!==String(loanId)||String(r.installment_id)!==body.installment_id||
    !/^[1-9]\d{0,19}$/.test(String(r.receipt_id))||r.receipt_no!=='SMR'+String(r.receipt_id).padStart(8,'0')||
    paise(r.amount_received)!==paise(body.amount)||paise(r.principal_received)===null||paise(r.interest_received)===null)return false
  return paise(r.amount_received)===paise(r.principal_received)+paise(r.interest_received)&&r.payment_mode===body.payment_mode
}
