"use strict";
const {test,before,after,beforeEach}=require("node:test"),assert=require("node:assert/strict"),express=require("express");
const {header,rows,raw}=require("./loanCollections.fixture.cjs");
const {parseMoney,money}=require("../services/loanCollections");
let h,installments,saved,pending,calls,actor,failInsert,failRollback,server,base;
const recordColumns=["installment_id","request_key","request_hash","amount_received","principal_received","interest_received","allocation_policy",
    "receipt_date","payment_mode","transaction_reference","remarks","received_by","received_by_name"];
const rr=r=>[r,[]];
const current=()=>pending??saved;
const sum=(rs,field)=>money(rs.reduce((t,r)=>t+parseMoney(r[field]),0n));
function aggregate(){
    return installments.map(i=>{
        const rs=current().filter(r=>r.installment_id===i.installment_id);
        return {...i,amount_paid:sum(rs,"amount_received"),principal_paid:sum(rs,"principal_received"),interest_paid:sum(rs,"interest_received"),
            receipt_count:rs.length,first_policy:rs.length?rs.map(r=>r.allocation_policy).sort()[0]:null,
            last_policy:rs.length?rs.map(r=>r.allocation_policy).sort().at(-1):null}
    })
}
async function execute(sql,params=[]){
    if(sql.startsWith("SELECT customer_id FROM loans"))return rr(params[0]===h.loan_id?[{customer_id:5}]:[]);
    if(sql.includes("SELECT id FROM customers")){assert.match(sql,/FOR UPDATE/);calls.push("CUSTOMER");return rr([{id:5}])}
    if(sql.includes("SELECT id,customer_id FROM loans")){assert.match(sql,/FOR UPDATE/);calls.push("LOAN");return rr([{id:h.loan_id,customer_id:5}])}
    if(sql.includes("FROM loan_approval_decisions WHERE")){assert.match(sql,/FOR UPDATE/);calls.push("APPROVAL");return rr([{loan_id:h.loan_id}])}
    if(sql.includes("FROM loan_disbursements WHERE")){assert.match(sql,/FOR UPDATE/);calls.push("DISBURSEMENT");return rr([{loan_id:h.loan_id}])}
    if(sql.startsWith("SELECT CAST(id AS CHAR) AS schedule_id")){assert.match(sql,/FOR UPDATE/);calls.push("SCHEDULE");return rr([{schedule_id:h.schedule_id}])}
    if(sql.includes("FROM users WHERE")){assert.match(sql,/FOR UPDATE/);calls.push("USER");return rr([actor])}
    if(sql.startsWith("SELECT CAST(id AS CHAR) AS installment_id")){assert.match(sql,/FOR UPDATE/);calls.push("INSTALLMENT");return rr(installments.filter(i=>i.installment_id===params[0]))}
    if(sql.startsWith("INSERT INTO loan_collections")){
        calls.push("INSERT");assert.deepEqual(calls.slice(calls.indexOf("CUSTOMER"),calls.indexOf("USER")+1),["CUSTOMER","LOAN","APPROVAL","DISBURSEMENT","SCHEDULE","USER"]);
        assert.equal(params.length,13);assert.equal((sql.match(/\?/g)||[]).length,13);
        if(failInsert)throw Object.assign(Error("mock insert failure"),{code:"MOCK_INSERT_ERROR"});
        const rec=Object.fromEntries(recordColumns.map((k,i)=>[k,params[i]]));
        if(current().some(r=>r.request_key===rec.request_key||rec.transaction_reference&&r.payment_mode===rec.payment_mode&&r.transaction_reference===rec.transaction_reference))
            throw Object.assign(Error("duplicate"),{code:"ER_DUP_ENTRY"});
        pending.push({...rec,receipt_id:String(9007199254740999n+BigInt(pending.length)),loan_id:h.loan_id,
            installment_no:installments.find(i=>i.installment_id===rec.installment_id).installment_no});
        return [{affectedRows:1},[]]
    }
    if(sql.includes("WHERE c.request_key=?")){
        const list=current().filter(r=>r.request_key===params[0]);
        return rr(list.map(({request_key,request_hash,received_by,...r})=>sql.includes("c.request_hash")?{...r,request_hash,received_by}:r))
    }
    if(sql.startsWith("SELECT COUNT(*) AS total")&&sql.includes("FROM loan_collections c"))return rr([{total:saved.length}]);
    if(sql.startsWith("SELECT COUNT(*) AS total")&&sql.includes("FROM loan_repayment_schedules s"))return rr([{total:1}]);
    if(sql.includes("WHERE s.loan_id=? ORDER BY c.id DESC")){
        return rr(saved.slice().reverse().slice(params[2],params[2]+params[1]).map(({request_key,request_hash,received_by,...r})=>r))
    }
    if(sql.includes("FROM loan_repayment_schedules s")&&sql.includes("LEFT JOIN loan_approval_decisions"))return rr(params[0]===h.loan_id?[h]:[]);
    if(sql.includes("FROM loan_repayment_installments i LEFT JOIN loan_collections")){assert.equal(params[0],h.schedule_id);return rr(aggregate())}
    if(sql.includes("ORDER BY s.id DESC LIMIT"))return rr([{loan_id:h.loan_id,record_code:h.record_code,customer_name:h.customer_name,
        customer_code:h.customer_code,product:h.product,loan_status:h.loan_status,total_payable:h.total_payable,total_received:sum(saved,"amount_received")}]);
    throw Error("Unexpected SQL: "+sql)
}
const connection={
    async query(sql){assert.match(sql,/SET TRANSACTION ISOLATION LEVEL (READ COMMITTED|REPEATABLE READ)/);calls.push("ISOLATION")},
    async beginTransaction(){calls.push("BEGIN");pending=saved.map(r=>({...r}))},
    async commit(){calls.push("COMMIT");saved=pending;pending=null},
    async rollback(){calls.push("ROLLBACK");pending=null;if(failRollback)throw Error("rollback failed")},
    release(){calls.push("RELEASE")},destroy(){calls.push("DESTROY")},execute
};
const db={execute,async getConnection(){return connection}};
require.cache[require.resolve("../config/db")]={exports:db};
require.cache[require.resolve("../auth/session")]={exports:{requireAuth(req,res,next){
    if(!req.headers["x-test-role"])return res.status(401).json({message:"Sign in required."});
    req.user={id:1,role:req.headers["x-test-role"]};next()
}}};
const savedEnv=[process.env.COLLECTION_ALLOCATION_POLICY,process.env.COLLECTION_ALLOW_EARLY];
before(async()=>{
    const app=express();app.use(express.json({limit:"8kb"}));app.use("/api/loan-collections",require("../routers/loanCollectionRoutes"));
    server=await new Promise((resolve,reject)=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));s.once("error",reject)});
    base="http://127.0.0.1:"+server.address().port+"/api/loan-collections"
});
after(async()=>{
    if(server)await new Promise(resolve=>server.close(resolve));
    for(const [i,key] of ["COLLECTION_ALLOCATION_POLICY","COLLECTION_ALLOW_EARLY"].entries()){
        if(savedEnv[i]===undefined)delete process.env[key];else process.env[key]=savedEnv[i]
    }
});
beforeEach(()=>{
    h=header();installments=rows();saved=[];pending=null;calls=[];failInsert=false;failRollback=false;
    actor={id:1,full_name:"Test administrator",role:"ADMIN",status:"ACTIVE"};
    delete process.env.COLLECTION_ALLOCATION_POLICY;delete process.env.COLLECTION_ALLOW_EARLY
});
async function request(path,{role="ADMIN",method="GET",body,rawBody}={}){
    const headers={};if(role)headers["x-test-role"]=role;if(body!==undefined)headers["content-type"]="application/json";
    const r=await fetch(base+path,{method,headers,body:body===undefined?rawBody:JSON.stringify(body)});
    return {status:r.status,cache:r.headers.get("cache-control"),body:await r.json()}
}
const detail=async()=>{const r=await request("/7");assert.equal(r.status,200);calls=[];return r.body};
const record=body=>request("/7/record",{method:"POST",body});
test("unauthenticated and staff cannot read or record",async()=>{
    assert.equal((await request("/",{role:null})).status,401);
    assert.equal((await request("/7",{role:"STAFF"})).status,403);
    assert.equal((await request("/7/record",{role:"STAFF",method:"POST",body:{}})).status,403);assert.deepEqual(calls,[])
});
test("list pagination and totals; saved schedule detail is a read-only snapshot",async()=>{
    const l=await request("/?limit=25&offset=0");assert.equal(l.status,200);assert.equal(l.cache,"no-store");
    assert.equal(l.body.items[0].outstanding,"1100.00");assert.equal(l.body.total,1);
    assert.equal((await request("/?limit=99")).status,400);
    const d=await detail();assert.equal(d.can_record,true);assert.equal(d.installments.length,2);assert.equal(saved.length,0)
});
test("invalid id, absent loan, malformed JSON-type or confirmation do not write",async()=>{
    assert.equal((await request("/abc")).status,400);assert.equal((await request("/8")).status,404);
    assert.equal((await request("/7/record",{method:"POST",rawBody:"test"})).status,415);
    assert.equal((await record({})).status,400);assert.equal(saved.length,0)
});
test("full receipt commits exactly once; history and remaining principal match",async()=>{
    const l=await detail(),snapshot=JSON.stringify(installments);const r=await record(raw(l));
    assert.equal(r.status,201);assert.equal(r.body.receipt.receipt_no,"SMR9007199254740999");
    assert.equal(r.body.receipt.principal_received,"500.00");assert.equal(r.body.receipt.interest_received,"50.00");
    assert.equal(saved.length,1);assert.ok(calls.includes("COMMIT"));assert.equal(JSON.stringify(installments),snapshot);
    const history=await request("/7/receipts");assert.equal(history.body.total,1);assert.equal(history.body.items[0].request_hash,undefined);
    const after=await detail();assert.equal(after.outstanding,"550.00");assert.equal(after.outstanding_principal,"500.00");
    assert.equal(after.installments[0].status,"PAID");assert.equal(after.next_installment.installment_no,2)
});
test("identical retry returns original receipt; changed payload with same key rejected",async()=>{
    const l=await detail(),b=raw(l),first=await record(b);assert.equal(first.status,201);
    const second=await record(b);assert.equal(second.status,200);assert.equal(second.body.replayed,true);
    assert.equal(second.body.receipt.receipt_id,first.body.receipt.receipt_id);assert.equal(saved.length,1);
    assert.equal((await record({...b,remarks:"changed"})).body.code,"REQUEST_KEY_CONFLICT")
});
test("stale quote or skipped installment rejected; no duplicate insert",async()=>{
    const l=await detail();assert.equal((await record(raw(l,"550.00",{installment_id:installments[1].installment_id}))).body.code,"STALE_PAYMENT");
    await record(raw(l));h.server_date="2027-02-24";
    const stale=await record(raw(l,"550.00",{request_key:"c".repeat(64)}));
    assert.equal(stale.body.code,"STALE_PAYMENT");assert.equal(saved.length,1)
});
test("default rejects early receipt, explicit policy and early confirmation required",async()=>{
    h.server_date=h.disbursement_date;const a=await detail();assert.equal(a.can_record,false);
    process.env.COLLECTION_ALLOW_EARLY="true";const l=await detail();assert.equal(l.can_record,true);
    assert.equal((await record(raw(l))).body.code,"EARLY_CONFIRMATION");
    assert.equal((await record(raw(l,"550.00",{confirmed_early:true}))).status,201)
});
test("confirmed partial interest first recalculates paid totals and keeps target installment",async()=>{
    process.env.COLLECTION_ALLOCATION_POLICY="INTEREST_FIRST";const l=await detail();
    assert.equal((await record(raw(l,"75.25"))).status,201);
    const d=await detail();assert.equal(d.next_installment.installment_no,1);assert.equal(d.next_installment.outstanding,"474.75");
    assert.equal(d.interest_received,"50.00");assert.equal(d.principal_received,"25.25");
    assert.equal((await record(raw(d,"474.75",{request_key:"c".repeat(64)}))).status,201);
    assert.equal(saved.length,2)
});
test("duplicate bank or UPI reference rolls back and does not add a receipt",async()=>{
    process.env.COLLECTION_ALLOW_EARLY="true";const l=await detail();
    const fields={payment_mode:"UPI",transaction_reference:"TXN123"};
    assert.equal((await record(raw(l,"550.00",fields))).status,201);
    const d=await detail(),r=await record(raw(d,"550.00",{...fields,request_key:"c".repeat(64),confirmed_early:true}));
    assert.equal(r.status,409);assert.equal(r.body.code,"COLLECTION_CONFLICT");assert.ok(calls.includes("ROLLBACK"));assert.equal(saved.length,1)
});
test("inactive administrator or inactive loan fails before insertion",async()=>{
    const l=await detail();actor.status="INACTIVE";assert.equal((await record(raw(l))).status,403);
    actor.status="ACTIVE";h.loan_status="CLOSED";assert.equal((await record(raw(l))).status,409);assert.equal(saved.length,0)
});
test("insert error rolls back; connection released; rollback failure discards connection",async()=>{
    const l=await detail();failInsert=true;
    assert.equal((await record(raw(l))).status,500);assert.ok(calls.includes("ROLLBACK"));assert.equal(calls.at(-1),"RELEASE");
    calls=[];failRollback=true;assert.equal((await record(raw(l))).status,500);assert.equal(calls.at(-1),"DESTROY");assert.equal(saved.length,0)
});
