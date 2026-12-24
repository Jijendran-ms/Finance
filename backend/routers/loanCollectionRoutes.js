"use strict";
const express=require("express");
const {CollectionError,parseMoney,money,digest,getPolicy,deriveLedger,paymentBody,allocate}=require("../services/loanCollections");
const fail=(status,code,message)=>{throw new CollectionError(status,code,message)};
const dbDate="DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE),'%Y-%m-%d')";
const joins=" FROM loan_repayment_schedules s JOIN loans l ON l.id=s.loan_id JOIN customers cu ON cu.id=l.customer_id";
const headerFields=`CAST(s.id AS CHAR) AS schedule_id,s.loan_id,l.record_code,cu.full_name AS customer_name,
    CONCAT('SMC',LPAD(cu.id,5,'0')) AS customer_code,l.product,l.status AS loan_status,
    CAST(l.principal_amount AS CHAR) AS loan_principal,a.decision AS approval_status,
    CAST(d.id AS CHAR) AS disbursement_id,CAST(d.approved_amount AS CHAR) AS approved_amount,
    DATE_FORMAT(d.disbursement_date,'%Y-%m-%d') AS disbursement_recorded_date,
    DATE_FORMAT(s.disbursement_date,'%Y-%m-%d') AS disbursement_date,
    DATE_FORMAT(s.first_due_date,'%Y-%m-%d') AS first_due_date,DATE_FORMAT(s.maturity_date,'%Y-%m-%d') AS maturity_date,
    s.installment_count,CAST(s.principal_amount AS CHAR) AS principal_amount,
    CAST(s.total_interest AS CHAR) AS total_interest,CAST(s.total_payable AS CHAR) AS total_payable,s.schedule_hash,
    ${dbDate} AS server_date`;
const headerSql="SELECT "+headerFields+joins+
    " LEFT JOIN loan_approval_decisions a ON a.loan_id=l.id LEFT JOIN loan_disbursements d ON d.loan_id=l.id WHERE s.loan_id=?";
const installmentsSql=`SELECT CAST(i.id AS CHAR) AS installment_id,i.installment_no,
    DATE_FORMAT(i.period_start_date,'%Y-%m-%d') AS period_start_date,DATE_FORMAT(i.due_date,'%Y-%m-%d') AS due_date,
    CAST(i.opening_principal AS CHAR) AS opening_principal,CAST(i.principal_due AS CHAR) AS principal_due,
    CAST(i.interest_due AS CHAR) AS interest_due,CAST(i.total_due AS CHAR) AS total_due,
    CAST(i.closing_principal AS CHAR) AS closing_principal,
    CAST(COALESCE(SUM(c.amount_received),0.00) AS CHAR) AS amount_paid,
    CAST(COALESCE(SUM(c.principal_received),0.00) AS CHAR) AS principal_paid,
    CAST(COALESCE(SUM(c.interest_received),0.00) AS CHAR) AS interest_paid,
    COUNT(c.id) AS receipt_count,MIN(CAST(c.allocation_policy AS CHAR)) AS first_policy,
    MAX(CAST(c.allocation_policy AS CHAR)) AS last_policy
    FROM loan_repayment_installments i LEFT JOIN loan_collections c ON c.installment_id=i.id
    WHERE i.schedule_id=?
    GROUP BY i.id,i.installment_no,i.period_start_date,i.due_date,i.opening_principal,i.principal_due,i.interest_due,i.total_due,i.closing_principal
    ORDER BY i.installment_no`;
const receiptFields=`CAST(c.id AS CHAR) AS receipt_id,CAST(i.id AS CHAR) AS installment_id,
    i.installment_no,s.loan_id,DATE_FORMAT(c.receipt_date,'%Y-%m-%d') AS receipt_date,
    CAST(c.amount_received AS CHAR) AS amount_received,CAST(c.principal_received AS CHAR) AS principal_received,
    CAST(c.interest_received AS CHAR) AS interest_received,c.allocation_policy,c.payment_mode,
    c.transaction_reference,c.remarks,c.received_by_name`;
const receiptJoins=" FROM loan_collections c JOIN loan_repayment_installments i ON i.id=c.installment_id JOIN loan_repayment_schedules s ON s.id=i.schedule_id";
function publicReceipt(r){
    const {request_hash,received_by,...receipt}=r;
    return {...receipt,receipt_no:"SMR"+String(r.receipt_id).padStart(8,"0")};
}
function loanId(req){
    const id=req.params.id;
    if(typeof id!=="string"||!/^[1-9]\d{0,9}$/.test(id)||Number(id)>4294967295)
        fail(400,"INVALID_ID","Invalid loan ID.");
    return Number(id)
}
function pagination(q){
    const limit=q.limit??"25",offset=q.offset??"0";
    if(typeof limit!=="string"||!/^\d{1,2}$/.test(limit)||Number(limit)<1||Number(limit)>50||
        typeof offset!=="string"||!/^\d{1,9}$/.test(offset))
        fail(400,"INVALID_PAGINATION","Use limit 1–50 and a nonnegative offset.");
    return [Number(limit),Number(offset)]
}
function sendError(res,error,operation){
    if(error instanceof CollectionError)return res.status(error.status).json({code:error.code,message:error.message});
    if(["ER_DUP_ENTRY","ER_LOCK_DEADLOCK","ER_LOCK_WAIT_TIMEOUT"].includes(error.code))
        return res.status(409).json({code:"COLLECTION_CONFLICT",message:"A duplicate reference or concurrent collection was detected. Review receipt history before retrying."});
    console.error("Collections "+operation+" error:",error.code||error.name);
    return res.status(500).json({code:"COLLECTION_ERROR",message:operation==="record"?
        "Could not confirm the receipt was saved. Review the receipt history before retrying.":
        "Could not load collections."})
}
async function readLedger(db,id,policy){
    const [headers]=await db.execute(headerSql,[id]);
    if(!headers.length)fail(404,"NO_SCHEDULE","No saved repayment schedule for this loan.");
    const header=headers[0];
    const [rows]=await db.execute(installmentsSql,[String(header.schedule_id)]);
    return deriveLedger(header,rows,policy)
}
function createRouter(db,requireAuth,policyProvider=()=>getPolicy()){
    const router=express.Router();
    router.use(requireAuth,(req,res,next)=>{
        res.set("Cache-Control","no-store");
        if(req.user?.role!=="ADMIN")return res.status(403).json({code:"ADMIN_REQUIRED",message:"Administrator access required."});
        next()
    });
    router.get("/",async(req,res)=>{
        try{
            const [limit,offset]=pagination(req.query);
            const [counts]=await db.execute("SELECT COUNT(*) AS total"+joins);
            const [rows]=await db.execute(`SELECT s.loan_id,l.record_code,cu.full_name AS customer_name,
                CONCAT('SMC',LPAD(cu.id,5,'0')) AS customer_code,l.product,l.status AS loan_status,
                CAST(s.total_payable AS CHAR) AS total_payable,
                (SELECT CAST(COALESCE(SUM(c.amount_received),0.00) AS CHAR)
                 FROM loan_repayment_installments i JOIN loan_collections c ON c.installment_id=i.id
                 WHERE i.schedule_id=s.id) AS total_received`+joins+
                " ORDER BY s.id DESC LIMIT ? OFFSET ?",[limit,offset]);
            const items=rows.map(row=>{
                const t=parseMoney(row.total_payable),p=parseMoney(row.total_received);
                const valid=t!==null&&t>0n&&p!==null&&p<=t;
                return {...row,outstanding:valid?money(t-p):null,
                    status:!valid?"REVIEW_REQUIRED":t===p?"FULLY_PAID":row.loan_status==="ACTIVE"?"OUTSTANDING":"REVIEW_REQUIRED"}
            });
            return res.json({items,total:Number(counts[0].total),limit,offset,policy:policyProvider()})
        }catch(error){return sendError(res,error,"list")}
    });
    router.get("/:id/receipts",async(req,res)=>{
        try{
            const id=loanId(req),[limit,offset]=pagination(req.query);
            const [counts]=await db.execute("SELECT COUNT(*) AS total"+receiptJoins+" WHERE s.loan_id=?",[id]);
            const [rows]=await db.execute("SELECT "+receiptFields+receiptJoins+" WHERE s.loan_id=? ORDER BY c.id DESC LIMIT ? OFFSET ?",[id,limit,offset]);
            return res.json({items:rows.map(publicReceipt),total:Number(counts[0].total),limit,offset})
        }catch(error){return sendError(res,error,"receipts")}
    });
    router.get("/:id",async(req,res)=>{
        let connection,transaction=false,discard=false;
        try{
            const id=loanId(req);
            // A repeatable snapshot keeps schedule/header and receipts consistent on reads.
            connection=await db.getConnection();
            await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
            await connection.beginTransaction();transaction=true;
            const ledger=await readLedger(connection,id,policyProvider());
            await connection.commit();transaction=false;
            return res.json(ledger)
        }catch(error){
            if(transaction&&connection)try{await connection.rollback()}catch{discard=true}
            return sendError(res,error,"detail")
        }finally{if(connection){if(discard)connection.destroy();else connection.release()}}
    });
    router.post("/:id/record",async(req,res)=>{
        let connection,transaction=false,discard=false;
        try{
            const id=loanId(req);
            if(!req.is("application/json"))fail(415,"JSON_REQUIRED","JSON request required.");
            const body=paymentBody(req.body);
            const requestHash=digest([id,String(req.user.id),body]);
            connection=await db.getConnection();
            // Current reads after serializing on the loan/schedule lock. No old read snapshot.
            await connection.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
            await connection.beginTransaction();transaction=true;
            const [locators]=await connection.execute("SELECT customer_id FROM loans WHERE id=?",[id]);
            if(!locators.length)fail(404,"NO_LOAN","Loan not found.");
            const [customers]=await connection.execute("SELECT id FROM customers WHERE id=? FOR UPDATE",[locators[0].customer_id]);
            const [loans]=await connection.execute("SELECT id,customer_id FROM loans WHERE id=? FOR UPDATE",[id]);
            if(!customers.length||!loans.length||String(loans[0].customer_id)!==String(customers[0].id))
                fail(409,"LOAN_CHANGED","Loan or customer changed. Refresh the list.");
            // Match approval, disbursement and schedule generation lock order.
            await connection.execute("SELECT loan_id FROM loan_approval_decisions WHERE loan_id=? FOR UPDATE",[id]);
            await connection.execute("SELECT loan_id FROM loan_disbursements WHERE loan_id=? FOR UPDATE",[id]);
            const [schedules]=await connection.execute("SELECT CAST(id AS CHAR) AS schedule_id FROM loan_repayment_schedules WHERE loan_id=? FOR UPDATE",[id]);
            if(!schedules.length)fail(404,"NO_SCHEDULE","No saved repayment schedule for this loan.");
            const [users]=await connection.execute("SELECT id,full_name,role,status FROM users WHERE id=? FOR UPDATE",[req.user.id]);
            const actor=users[0];
            if(!actor||actor.role!=="ADMIN"||actor.status!=="ACTIVE"||typeof actor.full_name!=="string"||
                !actor.full_name.trim()||[...actor.full_name].length>150)
                fail(403,"ADMIN_REQUIRED","Active administrator access required.");
            // Replay the same previously committed receipt, but never another user's payload.
            const [existing]=await connection.execute("SELECT "+receiptFields+",c.request_hash,c.received_by"+receiptJoins+" WHERE c.request_key=?",[body.request_key]);
            if(existing.length){
                const r=existing[0];
                if(r.request_hash!==requestHash||String(r.received_by)!==String(actor.id)||Number(r.loan_id)!==id)
                    fail(409,"REQUEST_KEY_CONFLICT","Payment request key was already used for different details.");
                await connection.commit();transaction=false;
                return res.json({receipt:publicReceipt(r),replayed:true})
            }
            const ledger=await readLedger(connection,id,policyProvider());
            const allocation=allocate(ledger,body);
            const [locked]=await connection.execute("SELECT CAST(id AS CHAR) AS installment_id FROM loan_repayment_installments WHERE id=? AND schedule_id=? FOR UPDATE",
                [body.installment_id,ledger.schedule_id]);
            if(!locked.length)fail(409,"INSTALLMENT_CHANGED","Installment changed. Refresh and verify.");
            const [inserted]=await connection.execute(`INSERT INTO loan_collections
                (installment_id,request_key,request_hash,amount_received,principal_received,interest_received,allocation_policy,
                 receipt_date,payment_mode,transaction_reference,remarks,received_by,received_by_name)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
                [body.installment_id,body.request_key,requestHash,body.amount,allocation.principal_received,allocation.interest_received,
                    allocation.allocation_policy,ledger.server_date,body.payment_mode,body.transaction_reference,body.remarks,actor.id,actor.full_name]);
            if(inserted.affectedRows!==1)throw Error("Collection insert count mismatch");
            const [saved]=await connection.execute("SELECT "+receiptFields+receiptJoins+" WHERE c.request_key=?",[body.request_key]);
            if(saved.length!==1)throw Error("Saved collection missing");
            await connection.commit();transaction=false;
            return res.status(201).json({receipt:publicReceipt(saved[0]),replayed:false})
        }catch(error){
            if(transaction&&connection)try{await connection.rollback()}catch(rollbackError){discard=true;console.error("Collection rollback error:",rollbackError.code||rollbackError.name)}
            return sendError(res,error,"record")
        }finally{if(connection){if(discard)connection.destroy();else connection.release()}}
    });
    return router
}
module.exports=createRouter(require("../config/db"),require("../auth/session").requireAuth);
