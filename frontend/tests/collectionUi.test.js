import test from 'node:test'
import assert from 'node:assert/strict'
import {inputPaise,previewSplit,validLedger,createRequestKey,validReceipt} from '../src/services/collectionUi.js'
function ledger(){
  return {loan_id:7,can_record:true,quote_hash:'a'.repeat(64),allocation_policy:'FULL_INSTALLMENT',
    principal_amount:'1000.00',total_interest:'100.00',total_payable:'1100.00',principal_received:'0.00',interest_received:'0.00',
    total_received:'0.00',outstanding_principal:'1000.00',outstanding_interest:'100.00',outstanding:'1100.00',
    installments:[0,1].map(i=>({installment_id:String(i+1),installment_no:i+1,due_date:i?'2027-02-24':'2027-01-24',
      principal_due:'500.00',interest_due:'50.00',total_due:'550.00',principal_paid:'0.00',interest_paid:'0.00',amount_paid:'0.00',outstanding:'550.00'})),
    next_installment:{installment_id:'1',due_date:'2027-01-24',principal_remaining:'500.00',interest_remaining:'50.00',outstanding:'550.00'}}
}
test('exact money input validation without floats',()=>{
  assert.equal(inputPaise('550.01'),55001n)
  for(const v of ['1e3','-1','01.00','1.234','',3,null])assert.equal(inputPaise(v),null)
})
test('full installment split and partial/overpayment rejection',()=>{
  const l=ledger()
  assert.deepEqual(previewSplit(l,'550.00'),{principal_received:'500.00',interest_received:'50.00',amount:'550.00'})
  assert.equal(previewSplit(l,'549.99'),null);assert.equal(previewSplit(l,'550.01'),null)
})
test('partial split matches selected policy and uses integer paise',()=>{
  const l=ledger();l.allocation_policy='INTEREST_FIRST'
  assert.deepEqual(previewSplit(l,'75.25'),{principal_received:'25.25',interest_received:'50.00',amount:'75.25'})
  l.allocation_policy='PRINCIPAL_FIRST'
  assert.deepEqual(previewSplit(l,'520.25'),{principal_received:'500.00',interest_received:'20.25',amount:'520.25'})
})
test('disabled eligibility or invalid policy cannot submit',()=>{
  const l=ledger();l.can_record=false;assert.equal(previewSplit(l,'550'),null)
  l.can_record=true;l.allocation_policy='UNCONFIRMED';assert.equal(previewSplit(l,'550'),null)
})
test('ledger verifies money identities and earliest installment',()=>{
  const l=ledger();assert.equal(validLedger(l,7),true);assert.equal(validLedger(l,8),false)
  l.next_installment.installment_id='2';assert.equal(validLedger(l,7),false)
  const m=ledger();m.installments[0].total_due='550.01';assert.equal(validLedger(m,7),false)
})
test('partial amounts reconcile across each row and overall balances',()=>{
  const l=ledger();l.allocation_policy='INTEREST_FIRST'
  Object.assign(l.installments[0],{principal_paid:'25.25',interest_paid:'50.00',amount_paid:'75.25',outstanding:'474.75'})
  Object.assign(l.next_installment,{principal_remaining:'474.75',interest_remaining:'0.00',outstanding:'474.75'})
  Object.assign(l,{principal_received:'25.25',interest_received:'50.00',total_received:'75.25',outstanding_principal:'974.75',outstanding_interest:'50.00',outstanding:'1024.75'})
  assert.equal(validLedger(l,7),true);l.total_received='75.24';assert.equal(validLedger(l,7),false)
})
test('request key works with getRandomValues on LAN HTTP without randomUUID',()=>{
  assert.equal(createRequestKey({getRandomValues:arr=>arr.fill(9)}),'09'.repeat(32))
  assert.throws(()=>createRequestKey({}));assert.match(createRequestKey(),/^[a-f0-9]{64}$/)
})
test('receipt verification checks lossless receipt ID and exact split',()=>{
  const r={loan_id:7,installment_id:'1',receipt_id:'9007199254740999',receipt_no:'SMR9007199254740999',
    amount_received:'550.00',principal_received:'500.00',interest_received:'50.00',payment_mode:'CASH'}
  const b={installment_id:'1',amount:'550.00',payment_mode:'CASH'}
  assert.equal(validReceipt(r,7,b),true);assert.equal(validReceipt({...r,amount_received:'550.01'},7,b),false)
})
