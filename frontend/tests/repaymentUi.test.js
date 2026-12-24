import test from 'node:test'
import assert from 'node:assert/strict'
import {currency,paise,dateLabel,policyLabel,filterRepaymentPage,validSchedule,canGenerateSchedule} from '../src/services/repaymentUi.js'
const loanId=7
function preview(){
  return {loan_id:loanId,disbursement_date:'2026-12-24',first_due_date:'2027-01-24',maturity_date:'2027-02-24',
    installment_count:2,principal_amount:'1000.00',total_interest:'100.00',total_payable:'1100.00',
    interest_method:'FLAT',repayment_frequency:'MONTHLY',calculation_policy:'FLAT_EQUAL_PRINCIPAL_V1',
    terms_snapshot:{interest_rate:'5.0000',interest_period:'MONTHLY'},schedule_hash:'a'.repeat(64),can_generate:true,
    installments:[
      {installment_no:1,period_start_date:'2026-12-24',due_date:'2027-01-24',opening_principal:'1000.00',principal_due:'500.00',interest_due:'50.00',total_due:'550.00',closing_principal:'500.00'},
      {installment_no:2,period_start_date:'2027-01-24',due_date:'2027-02-24',opening_principal:'500.00',principal_due:'500.00',interest_due:'50.00',total_due:'550.00',closing_principal:'0.00'}
    ]}
}
test('currency formatting preserves exact paise and Indian grouping',()=>{
  assert.equal(currency('100000.05'),'₹1,00,000.05')
  assert.equal(currency('9999999999999.99'),'₹99,99,99,99,99,999.99')
  assert.equal(paise('1.2'),120n)
  for(const invalid of [null,undefined,-1,'1.234','1e3','NaN',''])assert.equal(currency(invalid),'—')
})
test('calendar dates are validated without timezone rollover',()=>{
  assert.notEqual(dateLabel('2028-02-29'),'—')
  assert.equal(dateLabel('2027-02-29'),'—')
  assert.equal(dateLabel('2026-12-24T00:00:00Z'),'—')
})
test('list filters only supplied page and status',()=>{
  const items=[{record_code:'SML000001',customer_name:'Test A',repayment_status:'GENERATED'},{record_code:'SML000002',customer_name:'Test B',repayment_status:'READY_FOR_PREVIEW'}]
  assert.equal(filterRepaymentPage(items,'test','ALL').length,2)
  assert.deepEqual(filterRepaymentPage(items,'000002','READY_FOR_PREVIEW'),[items[1]])
  assert.equal(filterRepaymentPage(items,'000002','GENERATED').length,0)
  assert.equal(items.length,2)
})
test('valid backend preview passes accounting and row checks',()=>assert.equal(validSchedule(preview(),loanId),true))
test('matching saved schedule is readable without can_generate flag',()=>{
  const p=preview();delete p.can_generate;p.schedule_id='12'
  assert.equal(validSchedule(p,loanId),true)
  assert.equal(canGenerateSchedule(p,loanId,true),false)
})
test('generation requires explicit verification, matching loan, and server eligibility',()=>{
  const p=preview()
  assert.equal(canGenerateSchedule(p,loanId,true),true)
  assert.equal(canGenerateSchedule(p,loanId,false),false)
  assert.equal(canGenerateSchedule(p,loanId,'true'),false)
  assert.equal(canGenerateSchedule(p,99,true),false)
  p.can_generate=false
  assert.equal(canGenerateSchedule(p,loanId,true),false)
})
test('reducing balance never enables generation, even on unexpected API flag',()=>{
  const p=preview();p.interest_method='REDUCING_BALANCE';p.calculation_policy='REDUCING_EQUAL_EMI_V1'
  assert.equal(validSchedule(p,loanId),true)
  assert.equal(canGenerateSchedule(p,loanId,true),false)
  assert.equal(policyLabel(p.calculation_policy),'Equal EMI')
})
test('missing installments and incorrect totals are rejected',()=>{
  const a=preview();a.installments.pop();assert.equal(validSchedule(a,loanId),false)
  const b=preview();b.total_payable='1100.01';assert.equal(validSchedule(b,loanId),false)
  const c=preview();c.installments[1].total_due='550.01';assert.equal(validSchedule(c,loanId),false)
})
test('row discontinuities or malformed dates are rejected',()=>{
  const a=preview();a.installments[1].opening_principal='501.00';assert.equal(validSchedule(a,loanId),false)
  const b=preview();b.installments[1].period_start_date='2027-01-25';assert.equal(validSchedule(b,loanId),false)
  const c=preview();c.maturity_date='2027-02-30';assert.equal(validSchedule(c,loanId),false)
})
test('invalid hash, missing terms, and unknown policy block saving',()=>{
  const a=preview();a.schedule_hash='invalid';assert.equal(canGenerateSchedule(a,loanId,true),false)
  const b=preview();b.terms_snapshot=null;assert.equal(canGenerateSchedule(b,loanId,true),false)
  const c=preview();c.calculation_policy='UNCONFIRMED';assert.equal(canGenerateSchedule(c,loanId,true),false)
})
test('zero-interest installment schedule remains valid',()=>{
  const p=preview();p.total_interest='0.00';p.total_payable='1000.00'
  for(const i of p.installments){i.interest_due='0.00';i.total_due=i.principal_due}
  assert.equal(validSchedule(p,loanId),true)
})
