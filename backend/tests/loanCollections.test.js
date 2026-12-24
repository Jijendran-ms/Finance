"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {getPolicy,deriveLedger,allocate,parseMoney,paymentBody}=require("../services/loanCollections");
const {header,rows,policy,raw,pay}=require("./loanCollections.fixture.cjs");
test("money uses exact decimal strings and rejects imprecise, negative, exponent and JSON numbers",()=>{
    assert.equal(parseMoney("9999999999999999.99"),999999999999999999n);
    for(const v of ["-1","1e3","1.001","10000000000000000.00",1.2,null,"01.00"])assert.equal(parseMoney(v),null)
});
test("default config is full next installment only, early disabled; invalid config fails closed",()=>{
    assert.deepEqual(getPolicy({}),{valid:true,allocation:"FULL_INSTALLMENT",allow_early:false});
    assert.equal(getPolicy({COLLECTION_ALLOW_EARLY:"yes"}).valid,false)
});
test("ledger reconstructs scheduled and received totals; first due is payable",()=>{
    const l=deriveLedger(header(),rows(),policy());
    assert.equal(l.can_record,true);assert.equal(l.outstanding,"1100.00");assert.equal(l.due_today,"550.00");
    assert.equal(l.next_installment.installment_id,"9007199254740994");assert.equal(l.total_received,"0.00")
});
test("full installment splits exact saved principal and interest",()=>{
    const l=deriveLedger(header(),rows(),policy());
    assert.deepEqual(allocate(l,paymentBody(raw(l))),{principal_received:"500.00",interest_received:"50.00",allocation_policy:"FULL_INSTALLMENT"})
});
test("full-only rejects partial and every policy rejects overpayment",()=>{
    const l=deriveLedger(header(),rows(),policy());
    assert.throws(()=>allocate(l,paymentBody(raw(l,"549.99"))),{code:"FULL_INSTALLMENT_REQUIRED"});
    const m=deriveLedger(header(),rows(),policy("INTEREST_FIRST"));
    assert.throws(()=>allocate(m,paymentBody(raw(m,"550.01"))),{code:"OVERPAYMENT"})
});
test("interest first allocates only unpaid interest before principal",()=>{
    const l=deriveLedger(header(),rows(),policy("INTEREST_FIRST"));
    assert.deepEqual(allocate(l,paymentBody(raw(l,"75.25"))),{principal_received:"25.25",interest_received:"50.00",allocation_policy:"INTEREST_FIRST"})
});
test("principal first allocates only unpaid principal before interest",()=>{
    const l=deriveLedger(header(),rows(),policy("PRINCIPAL_FIRST"));
    assert.deepEqual(allocate(l,paymentBody(raw(l,"520.25"))),{principal_received:"500.00",interest_received:"20.25",allocation_policy:"PRINCIPAL_FIRST"})
});
test("partial receipt immediately reduces correct components; quote changes",()=>{
    const r=rows(),p=policy("INTEREST_FIRST"),a=deriveLedger(header(),r,p);
    pay(r[0],"25.25","50.00","75.25","INTEREST_FIRST");
    const l=deriveLedger(header(),r,p);
    assert.equal(l.outstanding_principal,"974.75");assert.equal(l.outstanding_interest,"50.00");
    assert.equal(l.next_installment.outstanding,"474.75");assert.notEqual(l.quote_hash,a.quote_hash);
    assert.throws(()=>allocate(l,paymentBody(raw(a))),{code:"STALE_PAYMENT"});
    assert.equal(allocate(l,paymentBody(raw(l,"474.75"))).interest_received,"0.00");
    assert.equal(deriveLedger(header(),r,policy("PRINCIPAL_FIRST")).can_record,false)
});
test("paid installment advances to next oldest; default blocks early payment",()=>{
    const r=rows();pay(r[0],"500.00","50.00","550.00","FULL_INSTALLMENT");
    const l=deriveLedger(header(),r,policy());
    assert.equal(l.next_installment.installment_no,2);assert.equal(l.can_record,false);
    const m=deriveLedger(header(),r,policy("FULL_INSTALLMENT",true));
    assert.equal(m.can_record,true);
    assert.throws(()=>allocate(m,paymentBody(raw(m))),{code:"EARLY_CONFIRMATION"});
    assert.equal(allocate(m,paymentBody(raw(m,"550.00",{confirmed_early:true}))).principal_received,"500.00")
});
test("completed schedule is not automatically closed or available to collect again",()=>{
    const r=rows();r.forEach(x=>pay(x,"500.00","50.00","550.00","FULL_INSTALLMENT"));
    const l=deriveLedger(header(),r,policy());
    assert.equal(l.status,"FULLY_PAID");assert.equal(l.loan_status,"ACTIVE");assert.equal(l.outstanding,"0.00");assert.equal(l.can_record,false)
});
test("overdue and due today are calculated from business date and actual payments",()=>{
    const h=header();h.server_date="2027-02-24";const r=rows();pay(r[0],"0.00","10.00","10.00","INTEREST_FIRST");
    const l=deriveLedger(h,r,policy("INTEREST_FIRST"));
    assert.equal(l.overdue,"540.00");assert.equal(l.due_today,"550.00");assert.equal(l.installments[0].is_partial,true)
});
test("inconsistent saved rows and payment allocations fail closed",()=>{
    const a=rows();a[1].opening_principal="600.00";assert.throws(()=>deriveLedger(header(),a,policy()),{code:"LEDGER_REVIEW"});
    const b=rows();pay(b[1],"500.00","50.00","550.00","FULL_INSTALLMENT");assert.throws(()=>deriveLedger(header(),b,policy()),{code:"LEDGER_REVIEW"});
    const c=rows();pay(c[0],"501.00","0.00","501.00","PRINCIPAL_FIRST");assert.throws(()=>deriveLedger(header(),c,policy()),{code:"LEDGER_REVIEW"});
    const d=rows();d[0].total_due="550.01";assert.throws(()=>deriveLedger(header(),d,policy()),{code:"LEDGER_REVIEW"})
});
test("stored allocation policy must agree with actual receipt components",()=>{
    const a=rows();pay(a[0],"100.00","0.00","100.00","FULL_INSTALLMENT");assert.throws(()=>deriveLedger(header(),a,policy()),{code:"LEDGER_REVIEW"});
    const b=rows();pay(b[0],"5.00","20.00","25.00","INTEREST_FIRST");assert.throws(()=>deriveLedger(header(),b,policy("INTEREST_FIRST")),{code:"LEDGER_REVIEW"});
    const c=rows();pay(c[0],"100.00","10.00","110.00","PRINCIPAL_FIRST");assert.throws(()=>deriveLedger(header(),c,policy("PRINCIPAL_FIRST")),{code:"LEDGER_REVIEW"})
});
test("non-active loan, missing disbursement and changed principal block new receipt",()=>{
    for(const patch of [{loan_status:"CLOSED"},{disbursement_id:null},{loan_principal:"999.00"},{approval_status:"REJECTED"}]){
        assert.equal(deriveLedger({...header(),...patch},rows(),policy()).can_record,false)
    }
});
test("record body rejects false confirmation, forged fields, invalid reference, bad notes",()=>{
    const l=deriveLedger(header(),rows(),policy());
    for(const extras of [{confirmed_payment:false},{principal_received:"500.00"},{payment_mode:"UPI"},
      {transaction_reference:"ABC"},{remarks:"x".repeat(501)},{amount:550},{amount:"0"}])
        assert.throws(()=>paymentBody(raw(l,"550.00",extras)));
    assert.equal(paymentBody(raw(l,"550.00",{payment_mode:"UPI",transaction_reference:"abc-123"})).transaction_reference,"ABC-123")
});

