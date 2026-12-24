"use strict";
const {getPolicy}=require("../services/loanCollections");
function header(){return {schedule_id:"9007199254740993",loan_id:7,record_code:"TEST000007",customer_name:"Test person",
    customer_code:"SMC00007",product:"Monthly test",loan_status:"ACTIVE",approval_status:"APPROVED",disbursement_id:"1",
    disbursement_date:"2026-12-24",disbursement_recorded_date:"2026-12-24",server_date:"2027-01-24",first_due_date:"2027-01-24",
    maturity_date:"2027-02-24",installment_count:2,principal_amount:"1000.00",loan_principal:"1000.00",approved_amount:"1000.00",
    total_interest:"100.00",total_payable:"1100.00",schedule_hash:"a".repeat(64)}}
function rows(){return [0,1].map(i=>({installment_id:String(9007199254740994n+BigInt(i)),installment_no:i+1,
    period_start_date:i?"2027-01-24":"2026-12-24",due_date:i?"2027-02-24":"2027-01-24",
    opening_principal:i?"500.00":"1000.00",principal_due:"500.00",interest_due:"50.00",total_due:"550.00",
    closing_principal:i?"0.00":"500.00",principal_paid:"0.00",interest_paid:"0.00",amount_paid:"0.00",
    receipt_count:0,first_policy:null,last_policy:null}))}
function policy(name="FULL_INSTALLMENT",early=false){return getPolicy({COLLECTION_ALLOCATION_POLICY:name,COLLECTION_ALLOW_EARLY:String(early)})}
function raw(ledger,amount="550.00",extras={}){return {request_key:"b".repeat(64),quote_hash:ledger.quote_hash,installment_id:ledger.next_installment.installment_id,
    amount,payment_mode:"CASH",transaction_reference:null,remarks:"",confirmed_payment:true,confirmed_early:false,...extras}}
const pay=(r,p,i,amount,pol)=>Object.assign(r,{principal_paid:p,interest_paid:i,amount_paid:amount,receipt_count:1,first_policy:pol,last_policy:pol});
module.exports={header,rows,policy,raw,pay};
