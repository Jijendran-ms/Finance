"use strict";
const {createHash}=require("node:crypto");
const POLICIES=["FULL_INSTALLMENT","INTEREST_FIRST","PRINCIPAL_FIRST"];
const MODES=["CASH","BANK_TRANSFER","UPI","CHEQUE"];
const MAX=(10n**18n)-1n;
class CollectionError extends Error{
    constructor(status,code,message){super(message);this.status=status;this.code=code}
}
const fail=(status,code,message)=>{throw new CollectionError(status,code,message)};
const review=()=>fail(409,"LEDGER_REVIEW","Saved schedule or collection amounts are inconsistent. Review records before accepting another payment.");
function parseMoney(value){
    if(typeof value!=="string"||!/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(value))return null;
    const [whole,fraction=""]=value.split(".");
    const n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,"0"));
    return n<=MAX?n:null
}
const money=n=>(n/100n).toString()+"."+String(n%100n).padStart(2,"0");
function storedMoney(v){const n=parseMoney(v);if(n===null)review();return n}
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const validHash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
function dateOk(v){
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<"1000-01-01")return false;
    const d=new Date(v+"T00:00:00Z");
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v
}
function idOk(v){return typeof v==="string"&&/^[1-9]\d{0,19}$/.test(v)&&BigInt(v)<=18446744073709551615n}
function getPolicy(env=process.env){
    const allocation=env.COLLECTION_ALLOCATION_POLICY||"FULL_INSTALLMENT";
    const early=env.COLLECTION_ALLOW_EARLY||"false";
    if(!POLICIES.includes(allocation)||!["true","false"].includes(early))
        return {valid:false,allocation:"FULL_INSTALLMENT",allow_early:false};
    return {valid:true,allocation,allow_early:early==="true"}
}
// All monetary values are decimal strings, converted to integer paise.
function deriveLedger(header,rows,policy){
    if(!header||!idOk(String(header.schedule_id))||!dateOk(header.disbursement_date)||!dateOk(header.server_date)||
        !dateOk(header.first_due_date)||!dateOk(header.maturity_date)||!validHash(header.schedule_hash)||
        !Number.isInteger(header.installment_count)||header.installment_count<1||header.installment_count>3660||
        !Array.isArray(rows)||rows.length!==header.installment_count)review();
    const principal=storedMoney(header.principal_amount),totalInterest=storedMoney(header.total_interest),total=storedMoney(header.total_payable);
    if(principal<=0n||total!==principal+totalInterest||header.server_date<header.disbursement_date)review();
    let pDue=0n,iDue=0n,pPaid=0n,iPaid=0n,running=principal,previous=header.disbursement_date,
        next=null,previousUnpaid=false,overdue=0n,dueToday=0n;
    const installments=rows.map((r,i)=>{
        if(!idOk(String(r.installment_id))||Number(r.installment_no)!==i+1||r.period_start_date!==previous||
            !dateOk(r.due_date)||r.due_date<=previous)review();
        const p=storedMoney(r.principal_due),n=storedMoney(r.interest_due),amount=storedMoney(r.total_due),
            paidP=storedMoney(r.principal_paid),paidI=storedMoney(r.interest_paid),paid=storedMoney(r.amount_paid);
        if(p<=0n||p>running||amount!==p+n||storedMoney(r.opening_principal)!==running||
            storedMoney(r.closing_principal)!==running-p||paidP>p||paidI>n||paid!==paidP+paidI||
            (previousUnpaid&&paid>0n))review();
        const count=Number(r.receipt_count);
        if(!Number.isSafeInteger(count)||count<0||(count===0)!==(paid===0n)||
            (count>0&&(!POLICIES.includes(r.first_policy)||r.first_policy!==r.last_policy)))review();
        if(count>0&&(
            (r.first_policy==="FULL_INSTALLMENT"&&(count!==1||paid!==amount))||
            (r.first_policy==="INTEREST_FIRST"&&paidP>0n&&paidI!==n)||
            (r.first_policy==="PRINCIPAL_FIRST"&&paidI>0n&&paidP!==p)
        ))review();
        // Prior receipts cannot skip an installment; existing partial policy is preserved.
        const outstanding=amount-paid,status=outstanding===0n?"PAID":r.due_date<header.server_date?"OVERDUE":r.due_date===header.server_date?"DUE_TODAY":"UPCOMING";
        if(outstanding>0n){previousUnpaid=true;if(!next)next={id:String(r.installment_id),due_date:r.due_date,
            installment_no:i+1,p_remaining:p-paidP,i_remaining:n-paidI,outstanding,
            previous_policy:count?r.first_policy:null};}
        if(status==="OVERDUE")overdue+=outstanding;
        if(status==="DUE_TODAY")dueToday+=outstanding;
        pDue+=p;iDue+=n;pPaid+=paidP;iPaid+=paidI;running-=p;previous=r.due_date;
        return {installment_id:String(r.installment_id),installment_no:i+1,due_date:r.due_date,
            principal_due:money(p),interest_due:money(n),total_due:money(amount),principal_paid:money(paidP),
            interest_paid:money(paidI),amount_paid:money(paid),outstanding:money(outstanding),
            status,is_partial:paid>0n&&outstanding>0n,receipt_count:count}
    });
    if(running!==0n||pDue!==principal||iDue!==totalInterest||installments[0].due_date!==header.first_due_date||
        previous!==header.maturity_date)review();
    let reason=null;
    if(!policy.valid)reason="Collection policy configuration requires administrator review.";
    else if(!next)reason="All scheduled installments are fully paid. Loan closure is a separate step.";
    else if(header.loan_status!=="ACTIVE"||header.approval_status!=="APPROVED"||header.disbursement_id==null||
        header.disbursement_recorded_date!==header.disbursement_date||
        storedMoney(header.approved_amount)!==principal||storedMoney(header.loan_principal)!==principal)
        reason="Only active, approved, disbursed loans with matching saved terms can receive payments.";
    else if(next.previous_policy&&next.previous_policy!==policy.allocation)
        reason="The partial-payment allocation policy has changed. Restore the original policy or review this installment.";
    else if(next.due_date>header.server_date&&!policy.allow_early)
        reason="Early receipts are disabled. Wait until the next scheduled due date or confirm the business policy.";
    const publicNext=next?{installment_id:next.id,installment_no:next.installment_no,due_date:next.due_date,
        principal_remaining:money(next.p_remaining),interest_remaining:money(next.i_remaining),outstanding:money(next.outstanding)}:null;
    const quote=reason?null:digest([String(header.loan_id),String(header.schedule_id),header.schedule_hash,header.server_date,
        next.id,money(next.p_remaining),money(next.i_remaining),policy.allocation,policy.allow_early]);
    return {loan_id:Number(header.loan_id),schedule_id:String(header.schedule_id),record_code:header.record_code,
        customer_name:header.customer_name,customer_code:header.customer_code,product:header.product,
        loan_status:header.loan_status,server_date:header.server_date,disbursement_date:header.disbursement_date,
        principal_amount:money(principal),total_interest:money(totalInterest),total_payable:money(total),
        principal_received:money(pPaid),interest_received:money(iPaid),total_received:money(pPaid+iPaid),
        outstanding_principal:money(principal-pPaid),outstanding_interest:money(totalInterest-iPaid),
        outstanding:money(total-pPaid-iPaid),overdue:money(overdue),due_today:money(dueToday),
        status:next?"OUTSTANDING":"FULLY_PAID",installments,next_installment:publicNext,
        can_record:reason===null,review_reason:reason,quote_hash:quote,allocation_policy:policy.allocation,
        allow_early:policy.allow_early}
}
function paymentBody(body){
    const keys=["request_key","quote_hash","installment_id","amount","payment_mode","transaction_reference","remarks","confirmed_payment","confirmed_early"];
    if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!keys.includes(k))||
        !validHash(body.request_key)||!validHash(body.quote_hash)||!idOk(body.installment_id)||
        body.confirmed_payment!==true||typeof body.confirmed_early!=="boolean"||!MODES.includes(body.payment_mode))
        fail(400,"INVALID_PAYMENT","Review the installment and confirm the actual received payment.");
    const amount=parseMoney(body.amount);
    if(amount===null||amount<=0n)fail(400,"INVALID_AMOUNT","Enter a positive amount with at most two decimal places.");
    let reference=null;
    if(body.payment_mode==="CASH"){
        if(body.transaction_reference!==null&&body.transaction_reference!=="")fail(400,"INVALID_REFERENCE","Cash receipts must not include a bank or UPI reference.");
    }else{
        if(typeof body.transaction_reference!=="string"||!/^[A-Za-z0-9._:/-]{1,120}$/.test(body.transaction_reference.trim()))
            fail(400,"REFERENCE_REQUIRED","Enter a unique cleared payment reference.");
        reference=body.transaction_reference.trim().toUpperCase()
    }
    if(typeof body.remarks!=="string"||[...body.remarks].length>500||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(body.remarks))
        fail(400,"INVALID_REMARKS","Remarks must contain at most 500 characters.");
    return {request_key:body.request_key,quote_hash:body.quote_hash,installment_id:body.installment_id,
        amount:money(amount),payment_mode:body.payment_mode,transaction_reference:reference,
        remarks:body.remarks.trim()||null,confirmed_early:body.confirmed_early};
}
function allocate(ledger,body){
    if(!ledger.can_record)fail(409,"NOT_ELIGIBLE",ledger.review_reason||"Collection is not eligible.");
    const next=ledger.next_installment;
    if(body.quote_hash!==ledger.quote_hash||body.installment_id!==next.installment_id)
        fail(409,"STALE_PAYMENT","The outstanding installment changed. Refresh and verify again.");
    if(next.due_date>ledger.server_date&&!body.confirmed_early)
        fail(400,"EARLY_CONFIRMATION","Confirm that the early receipt is authorized under the original loan terms.");
    const amount=storedMoney(body.amount),p=storedMoney(next.principal_remaining),i=storedMoney(next.interest_remaining);
    if(amount>p+i)fail(400,"OVERPAYMENT","Amount cannot exceed this installment's outstanding balance.");
    if(ledger.allocation_policy==="FULL_INSTALLMENT"&&amount!==p+i)
        fail(400,"FULL_INSTALLMENT_REQUIRED","The full outstanding installment is required in this configuration.");
    let pp,ii;
    if(ledger.allocation_policy==="FULL_INSTALLMENT"){pp=p;ii=i}
    else if(ledger.allocation_policy==="INTEREST_FIRST"){ii=amount<i?amount:i;pp=amount-ii}
    else if(ledger.allocation_policy==="PRINCIPAL_FIRST"){pp=amount<p?amount:p;ii=amount-pp}
    else review();
    if(pp>p||ii>i||pp+ii!==amount)review();
    return {principal_received:money(pp),interest_received:money(ii),allocation_policy:ledger.allocation_policy}
}
module.exports={CollectionError,parseMoney,money,digest,validHash,idOk,getPolicy,deriveLedger,paymentBody,allocate};
