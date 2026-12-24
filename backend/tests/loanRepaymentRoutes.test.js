"use strict";
// HTTP/router contract tests using an in-memory DB double and synthetic sessions.
// No MySQL connection, no actual credentials, and no changes to user data.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const express = require("express");
const { productFields } = require("../services/loanTerms");
const { POLICIES } = require("../services/repaymentSchedule");

function testRow(method = "FLAT") {
    const terms = {
        schema_version: 1, id: 1, product_code: "LP001", product_name: "Test product", category: "LOAN",
        min_amount: "10000.00", max_amount: "100000.00", interest_rate: "5.0000",
        interest_period: "MONTHLY", interest_method: method, repayment_frequency: "MONTHLY",
        min_tenure: 6, max_tenure: 12, tenure_unit: "MONTHS",
        processing_fee_type: "FIXED", processing_fee: "500.00", status: "ACTIVE",
        principal_amount: "20000.00", loan_tenure: 6, loan_tenure_unit: "MONTHS"
    };
    terms.terms_version = createHash("sha256")
        .update(JSON.stringify(productFields.map(key => String(terms[key])))).digest("hex");
    return {
        id: 13, record_code: "TEST000013", customer_id: 1, customer_name: "Test customer",
        customer_code: "SMC00001", customer_status: "ACTIVE", product: terms.product_name, code_module: "LOAN",
        principal_amount: terms.principal_amount, loan_status: "ACTIVE", status: "ACTIVE",
        loan_product_id: 1, loan_tenure: 6, loan_tenure_unit: "MONTHS", loan_terms: JSON.stringify(terms),
        approval_status: "APPROVED", approval_date: "2026-12-23", server_date: "2026-12-24",
        disbursement_id: "9", recorded_approved_amount: "20000.00",
        recorded_processing_fee_amount: "500.00", recorded_net_disbursement_amount: "19500.00",
        disbursement_date: "2026-12-24"
    };
}

let row, saved, installments, pendingHeader, pendingRows, calls, failInsert, actor, missingDisbursement;
const summaryColumns = [
    "loan_id", "disbursement_date", "first_due_date", "maturity_date", "installment_count",
    "principal_amount", "total_interest", "total_payable", "interest_method", "repayment_frequency",
    "calculation_policy", "calculation_version", "terms_snapshot", "schedule_hash", "generated_by", "generated_by_name"
];
const installmentColumns = ["schedule_id", "installment_no", "period_start_date", "due_date",
    "opening_principal", "principal_due", "interest_due", "total_due", "closing_principal"];
const scheduleId = "9007199254740993"; // exercises lossless BIGINT IDs
const asRows = arr => [arr, []];

const connection = {
    async beginTransaction() { calls.push("BEGIN"); pendingHeader = null; pendingRows = []; },
    async commit() { calls.push("COMMIT"); saved = pendingHeader; installments = pendingRows; },
    async rollback() { calls.push("ROLLBACK"); pendingHeader = null; pendingRows = []; },
    release() { calls.push("RELEASE"); },
    destroy() { calls.push("DESTROY"); },
    async execute(sql, params) {
        if (sql.startsWith("SELECT customer_id")) {
            calls.push("LOCATE"); return asRows([{ customer_id: row.customer_id }]);
        }
        if (sql.includes("FROM customers WHERE")) {
            assert.match(sql, /FOR UPDATE/); calls.push("LOCK_CUSTOMER"); return asRows([{ id: row.customer_id }]);
        }
        if (sql.startsWith("SELECT * FROM loans")) {
            assert.match(sql, /FOR UPDATE/); calls.push("LOCK_LOAN"); return asRows([row]);
        }
        if (sql.includes("FROM loan_approval_decisions WHERE")) {
            assert.match(sql, /FOR UPDATE/); calls.push("LOCK_APPROVAL");
            return asRows([{ approval_status: row.approval_status, approval_date: row.approval_date, server_date: row.server_date }]);
        }
        if (sql.includes("FROM loan_disbursements WHERE")) {
            assert.match(sql, /FOR UPDATE/); calls.push("LOCK_DISBURSEMENT");
            return asRows(missingDisbursement ? [] : [Object.fromEntries([
                "disbursement_id", "recorded_approved_amount", "recorded_processing_fee_amount",
                "recorded_net_disbursement_amount", "disbursement_date"
            ].map(k => [k, row[k]]))]);
        }
        if (sql.includes("FROM loan_repayment_schedules WHERE")) {
            if (sql.includes("FOR UPDATE")) {
                calls.push("LOCK_SCHEDULE"); return asRows(saved ? [{ schedule_id: scheduleId }] : []);
            }
            assert.ok(pendingHeader); return asRows([{ schedule_id: scheduleId }]);
        }
        if (sql.includes("FROM users WHERE")) {
            assert.match(sql, /FOR UPDATE/); calls.push("LOCK_USER"); return asRows([actor]);
        }
        if (sql.startsWith("INSERT INTO loan_repayment_schedules")) {
            calls.push("INSERT_HEADER");
            assert.equal(params.length, 16);
            assert.equal((sql.match(/\?/g) || []).length, params.length);
            pendingHeader = { schedule_id: scheduleId, ...Object.fromEntries(summaryColumns.map((k,i) => [k,params[i]])),
                generated_at: "2026-12-24 12:00:00", record_code: row.record_code, customer_name: row.customer_name };
            return [{ affectedRows: 1 }, []];
        }
        if (sql.startsWith("INSERT INTO loan_repayment_installments")) {
            calls.push("INSERT_ROWS");
            if (failInsert) throw Object.assign(new Error("simulated insert error"), { code: "MOCK_INSERT_ERROR" });
            assert.equal(params.length % 9, 0);
            assert.equal((sql.match(/\?/g) || []).length, params.length);
            for (let i=0; i<params.length; i+=9) {
                assert.equal(params[i], scheduleId);
                pendingRows.push(Object.fromEntries(installmentColumns.map((k,j) => [k,params[i+j]])));
            }
            return [{ affectedRows: params.length / 9 }, []];
        }
        throw new Error("Unexpected transactional SQL: " + sql);
    }
};

const db = {
    async getConnection() { return connection; },
    async execute(sql, params = []) {
        if (sql.startsWith("SELECT COUNT(*) AS total")) return asRows([{ total: missingDisbursement ? 0 : 1 }]);
        if (sql.includes("FROM loan_disbursements d")) {
            if (sql.includes("LIMIT ? OFFSET ?")) assert.equal(params.length, 2);
            if (sql.includes("WHERE l.id=?") && params[0] !== row.id) return asRows([]);
            return asRows(missingDisbursement ? [] : [{ ...row, schedule_id: saved?.schedule_id ?? null,
                saved_interest_method: saved?.interest_method, saved_repayment_frequency: saved?.repayment_frequency,
                calculation_policy: saved?.calculation_policy, total_interest: saved?.total_interest,
                total_payable: saved?.total_payable, installment_count: saved?.installment_count,
                first_due_date: saved?.first_due_date, maturity_date: saved?.maturity_date }]);
        }
        if (sql.includes("FROM loan_repayment_schedules s")) {
            return asRows(saved && params[0] === row.id ? [saved] : []);
        }
        if (sql.includes("FROM loan_repayment_installments WHERE")) {
            assert.equal(params[0], scheduleId); return asRows(installments);
        }
        throw new Error("Unexpected read SQL: " + sql);
    }
};

// Stub modules before loading the router; production auth/db code is never run.
require.cache[require.resolve("../config/db")] = { exports: db };
require.cache[require.resolve("../auth/session")] = { exports: {
    requireAuth(req, res, next) {
        if (!req.headers["x-test-role"]) return res.status(401).json({ message: "Sign in required." });
        req.user = { id: 1, role: req.headers["x-test-role"] };
        next();
    }
} };

let server, base;
before(async () => {
    const app = express();
    app.use(express.json({ limit: "8kb" }));
    app.use("/api/loan-repayment-schedules", require("../routers/loanRepaymentRoutes"));
    server = await new Promise((resolve, reject) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
        s.once("error", reject);
    });
    base = "http://127.0.0.1:" + server.address().port + "/api/loan-repayment-schedules";
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });
beforeEach(() => {
    row = testRow(); saved = null; installments = []; pendingHeader = null; pendingRows = [];
    calls = []; failInsert = false; missingDisbursement = false;
    actor = { id: 1, full_name: "Test administrator", role: "ADMIN", status: "ACTIVE" };
});

async function request(path, { role = "ADMIN", method = "GET", body, raw } = {}) {
    const headers = {};
    if (role) headers["x-test-role"] = role;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetch(base + path, { method, headers,
        body: body === undefined ? raw : JSON.stringify(body) });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
}
const preview = () => request("/13/preview");
const generate = (hash, extras = {}) => request("/13/generate", { method: "POST",
    body: { confirmed_schedule: true, schedule_hash: hash, ...extras } });

test("unauthenticated and non-admin requests rejected", async () => {
    assert.equal((await request("/", { role: null })).status, 401);
    assert.equal((await request("/", { role: "STAFF" })).status, 403);
    assert.equal((await request("/13/generate", { role: "STAFF", method: "POST", body: {} })).status, 403);
    assert.deepEqual(calls, []);
});
test("list is paginated, no-store, and does not expose saved raw terms", async () => {
    const res = await request("/?limit=50&offset=0");
    assert.equal(res.status, 200); assert.equal(res.cache, "no-store");
    assert.equal(res.body.total, 1); assert.equal(res.body.items[0].repayment_status, "READY_FOR_PREVIEW");
    assert.equal(res.body.items[0].loan_terms, undefined);
    assert.equal((await request("/?limit=101")).status, 400);
    assert.deepEqual(calls, []);
});
test("valid flat preview is read-only and uses gross principal", async () => {
    const res = await preview();
    assert.equal(res.status, 200); assert.equal(res.body.can_generate, true);
    assert.equal(res.body.total_payable, "26000.00"); assert.equal(res.body.installments.length, 6);
    assert.equal(res.body.maturity_date, "2027-06-24");
    assert.deepEqual(calls, []);
});
test("invalid IDs and missing disbursement return safe errors", async () => {
    assert.equal((await request("/abc/preview")).status, 400);
    assert.equal((await request("/999/preview")).status, 404);
    assert.equal((await request("/13")).status, 404);
});
test("reducing policy is explicit; previews work, save is disabled", async () => {
    row = testRow("REDUCING_BALANCE");
    assert.equal((await preview()).body.code, "REDUCING_POLICY_REQUIRED");
    const res = await request("/13/preview?reducing_policy=" + POLICIES.REDUCING_EMI);
    assert.equal(res.status, 200); assert.equal(res.body.can_generate, false);
    const alternate = await request("/13/preview?reducing_policy=" + POLICIES.REDUCING_PRINCIPAL);
    assert.equal(alternate.status, 200); assert.notEqual(res.body.schedule_hash, alternate.body.schedule_hash);
    assert.equal((await generate(res.body.schedule_hash)).body.code, "REDUCING_POLICY_REQUIRED");
    assert.equal(saved, null); assert.ok(calls.includes("ROLLBACK"));
});
test("invalid policy/date or changed principal fails preview", async () => {
    assert.equal((await request("/13/preview?reducing_policy=BAD")).status, 400);
    assert.equal((await request("/13/preview?reducing_policy=" + POLICIES.REDUCING_EMI)).status, 400);
    row.disbursement_date = "2026-12-22";
    assert.equal((await preview()).body.code, "DATE_REVIEW");
    row = testRow(); row.recorded_net_disbursement_amount = "20000.00";
    assert.equal((await preview()).body.code, "DISBURSEMENT_REVIEW");
});
test("generation requires JSON, a valid hash, and explicit confirmation", async () => {
    assert.equal((await request("/13/generate", { method: "POST", raw: "hello" })).status, 415);
    assert.equal((await generate("invalid")).status, 400);
    assert.equal((await generate("a".repeat(64), { confirmed_schedule: false })).status, 400);
    assert.equal((await generate("a".repeat(64), { principal_amount: "1.00" })).status, 400);
    assert.deepEqual(calls, []);
});
test("stale hash rolls back without inserts", async () => {
    const res = await generate("a".repeat(64));
    assert.equal(res.status, 409); assert.equal(res.body.code, "STALE_PREVIEW");
    assert.ok(calls.includes("ROLLBACK")); assert.ok(!calls.includes("INSERT_HEADER")); assert.equal(saved, null);
});
test("locked source and active-admin recheck protect generation", async () => {
    const hash = (await preview()).body.schedule_hash;
    actor.status = "INACTIVE";
    const res = await generate(hash);
    assert.equal(res.status, 403); assert.ok(calls.includes("LOCK_USER"));
    assert.ok(calls.includes("ROLLBACK")); assert.equal(saved, null);
});
test("missing disbursement or non-active loan cannot generate", async () => {
    const hash = (await preview()).body.schedule_hash;
    missingDisbursement = true;
    assert.equal((await generate(hash)).body.code, "NOT_DISBURSED");
    missingDisbursement = false; row.status = "PENDING"; row.loan_status = "PENDING";
    assert.equal((await generate(hash)).body.code, "NOT_DISBURSED");
    assert.equal(saved, null);
});
test("generation commits header and installments together; saved schedule is readable", async () => {
    const p = await preview();
    const res = await generate(p.body.schedule_hash);
    assert.equal(res.status, 201); assert.equal(res.body.schedule_id, scheduleId);
    assert.equal(res.body.total_payable, "26000.00"); assert.equal(installments.length, 6);
    assert.deepEqual(calls, ["BEGIN","LOCATE","LOCK_CUSTOMER","LOCK_LOAN","LOCK_APPROVAL","LOCK_DISBURSEMENT",
        "LOCK_SCHEDULE","LOCK_USER","INSERT_HEADER","INSERT_ROWS","COMMIT","RELEASE"]);
    const read = await request("/13");
    assert.equal(read.status, 200);
    assert.equal(read.body.installments[5].closing_principal, "0.00");
    assert.equal(read.body.terms_snapshot.interest_rate, "5.0000");
    assert.equal((await request("/")).body.items[0].repayment_status, "GENERATED");
});
test("repeat generation and preview cannot duplicate a saved schedule", async () => {
    const hash = (await preview()).body.schedule_hash;
    assert.equal((await generate(hash)).status, 201);
    assert.equal((await generate(hash)).body.code, "ALREADY_GENERATED");
    assert.equal((await preview()).body.code, "ALREADY_GENERATED");
    assert.equal(calls.filter(x => x === "COMMIT").length, 1);
    assert.equal(installments.length, 6);
});
test("installment insert failure rolls back header and releases connection", async () => {
    const hash = (await preview()).body.schedule_hash;
    failInsert = true;
    const res = await generate(hash);
    assert.equal(res.status, 500); assert.ok(calls.includes("INSERT_HEADER"));
    assert.ok(calls.includes("ROLLBACK")); assert.ok(!calls.includes("COMMIT")); assert.equal(calls.at(-1), "RELEASE");
    assert.equal(saved, null); assert.deepEqual(installments, []);
});
test("stored schedule with missing installments requires review", async () => {
    const hash = (await preview()).body.schedule_hash;
    assert.equal((await generate(hash)).status, 201);
    installments.pop();
    assert.equal((await request("/13")).body.code, "SCHEDULE_REVIEW");
});
