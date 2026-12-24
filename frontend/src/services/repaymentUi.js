// Formatting and response validation only. Financial calculations remain on the backend.
export const REPAYMENT_POLICIES = [
  ['REDUCING_EQUAL_EMI_V1','Equal EMI'],
  ['REDUCING_EQUAL_PRINCIPAL_V1','Equal principal']
]
export const REPAYMENT_STATUSES = [
  ['READY_FOR_PREVIEW','Ready for preview','amber'],
  ['GENERATED','Generated','green'],
  ['REVIEW_REQUIRED','Review required','red']
]
export const words = value => value == null || value === '' ? '—' :
  String(value).replaceAll('_',' ').toLowerCase().replace(/^./,c=>c.toUpperCase())
const grouped = new Intl.NumberFormat('en-IN',{maximumFractionDigits:0})
export function paise(value){
  const match = String(value??'').match(/^(\d{1,16})(?:\.(\d{1,2}))?$/)
  return match ? BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')) : null
}
export function currency(value){
  const amount=paise(value)
  return amount===null?'—':'₹'+grouped.format(amount/100n)+'.'+String(amount%100n).padStart(2,'0')
}
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1000-01-01')return false
  const date=new Date(value+'T00:00:00Z')
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value
}
export function dateLabel(value){
  return validDate(value)?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')):'—'
}
export function policyLabel(value){
  if(value==='FLAT_EQUAL_PRINCIPAL_V1')return 'Flat · equal principal'
  const found=REPAYMENT_POLICIES.find(([key])=>key===value)
  return found?found[1]:words(value)
}
export function filterRepaymentPage(items, query, status){
  const needle=query.trim().toLowerCase()
  return items.filter(row=>(status==='ALL'||row.repayment_status===status)&&
    (!needle||[row.record_code,row.customer_name,row.customer_code,row.product].join(' ').toLowerCase().includes(needle)))
}
export function validSchedule(s,loanId){
  if(!s||String(s.loan_id)!==String(loanId)||!Array.isArray(s.installments)||
      !Number.isInteger(s.installment_count)||s.installment_count<1||s.installment_count>3660||
      s.installments.length!==s.installment_count||!validDate(s.disbursement_date)||
      !validDate(s.first_due_date)||!validDate(s.maturity_date)||
      !['FLAT','REDUCING_BALANCE'].includes(s.interest_method)||
      !['DAILY','WEEKLY','MONTHLY','AT_MATURITY'].includes(s.repayment_frequency)||
      !s.terms_snapshot||typeof s.terms_snapshot!=='object'||Array.isArray(s.terms_snapshot)||
      typeof s.schedule_hash!=='string'||!/^[a-f0-9]{64}$/.test(s.schedule_hash))return false
  const principal=paise(s.principal_amount),interest=paise(s.total_interest),payable=paise(s.total_payable)
  if(principal===null||principal<=0n||interest===null||payable===null||payable!==principal+interest)return false
  let running=principal, prior=s.disbursement_date, principalSum=0n, interestSum=0n
  for(const [index,r] of s.installments.entries()){
    if(!r||Number(r.installment_no)!==index+1||r.period_start_date!==prior||!validDate(r.due_date)||r.due_date<=prior)return false
    const p=paise(r.principal_due),i=paise(r.interest_due),total=paise(r.total_due),end=paise(r.closing_principal)
    if(p===null||i===null||total===null||end===null||paise(r.opening_principal)!==running||
      p<=0n||p>running||(index<s.installments.length-1&&p===running)||total<=0n||total!==p+i||end!==running-p)return false
    running=end;prior=r.due_date;principalSum+=p;interestSum+=i
  }
  return running===0n&&principalSum===principal&&interestSum===interest&&
    s.installments[0].due_date===s.first_due_date&&prior===s.maturity_date
}
export function canGenerateSchedule(s,loanId,confirmed){
  return confirmed===true&&s?.can_generate===true&&s.interest_method==='FLAT'&&
    s.calculation_policy==='FLAT_EQUAL_PRINCIPAL_V1'&&validSchedule(s,loanId)
}
