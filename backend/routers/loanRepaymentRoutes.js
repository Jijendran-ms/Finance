"use strict";

const express = require("express");
const { checkTerms, positiveInteger, parseTerms } = require("../services/loanTerms");
const { calculateRepaymentSchedule, RepaymentReviewError, POLICIES } =
    require("../services/repaymentSchedule");
const { requirePermission } = require("../auth/modules");

class ApiError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

const reducingPolicies = new Set([POLICIES.REDUCING_EMI, POLICIES.REDUCING_PRINCIPAL]);
const reducingReview = "Confirm the original reducing-balance repayment policy before saving. Preview only in this phase.";

const rowFields = `
l.id, l.record_code, l.customer_id, c.full_name AS customer_name,
CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code,
c.status AS customer_status, l.product, l.code_module, l.principal_amount,
l.loan_product_id, l.loan_tenure, l.loan_tenure_unit, l.loan_terms,
l.status AS loan_status, a.decision AS approval_status,
CAST(d.id AS CHAR) AS disbursement_id,
d.approved_amount AS recorded_approved_amount,
d.processing_fee_amount AS recorded_processing_fee_amount,
d.net_disbursement_amount AS recorded_net_disbursement_amount,
DATE_FORMAT(d.disbursement_date, '%Y-%m-%d') AS disbursement_date,
DATE_FORMAT(a.decided_at, '%Y-%m-%d') AS approval_date,
DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS server_date`;

const loanJoins = `
FROM loan_disbursements d
JOIN loans l ON l.id = d.loan_id
JOIN customers c ON c.id = l.customer_id
LEFT JOIN loan_approval_decisions a ON a.loan_id = l.id`;

const existingFields = `
CAST(s.id AS CHAR) AS schedule_id,
s.installment_count, s.total_interest, s.total_payable,
DATE_FORMAT(s.first_due_date, '%Y-%m-%d') AS first_due_date,
DATE_FORMAT(s.maturity_date, '%Y-%m-%d') AS maturity_date,
s.interest_method AS saved_interest_method,
s.repayment_frequency AS saved_repayment_frequency,
s.calculation_policy, s.generated_by_name,
DATE_FORMAT(s.generated_at, '%Y-%m-%d %H:%i:%s') AS generated_at`;

function idParam(req) {
    if (!positiveInteger(req.params.id))
        throw new ApiError(400, "INVALID_ID", "Invalid loan ID.");
    return Number(req.params.id);
}

function pagination(query) {
    const limit = query.limit === undefined ? "50" : query.limit;
    const offset = query.offset === undefined ? "0" : query.offset;
    if (typeof limit !== "string" || !/^\d{1,3}$/.test(limit) ||
        Number(limit) < 1 || Number(limit) > 100 ||
        typeof offset !== "string" || !/^\d{1,9}$/.test(offset))
        throw new ApiError(400, "INVALID_PAGINATION", "Use limit 1–100 and a nonnegative offset.");
    return [Number(limit), Number(offset)];
}

function verifyDates(row) {
    const ok = value => typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1000-01-01" &&
        Number.isFinite(Date.parse(value + "T00:00:00Z")) &&
        new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
    if (![row.approval_date, row.disbursement_date, row.server_date].every(ok) ||
        row.disbursement_date < row.approval_date || row.disbursement_date > row.server_date)
        throw new ApiError(409, "DATE_REVIEW", "Recorded approval or disbursement dates require review.");
}

function loanContext(row) {
    return {
        id: row.id,
        record_code: row.record_code,
        customer_id: row.customer_id,
        customer_name: row.customer_name,
        customer_code: row.customer_code,
        customer_status: row.customer_status,
        product: row.product,
        code_module: row.code_module,
        loan_status: row.loan_status,
        approval_status: row.approval_status,
        principal_amount: row.principal_amount,
        loan_tenure: row.loan_tenure,
        loan_tenure_unit: row.loan_tenure_unit,
        disbursement_date: row.disbursement_date,
        recorded_approved_amount: row.recorded_approved_amount,
        recorded_processing_fee_amount: row.recorded_processing_fee_amount,
        recorded_net_disbursement_amount: row.recorded_net_disbursement_amount
    };
}

function listItem(row) {
    const terms = checkTerms(row);
    const existing = row.schedule_id != null;
    let state = "READY_FOR_PREVIEW", reason = null, canPreview = true;
    if (existing) {
        state = "GENERATED"; canPreview = false;
    } else if (row.loan_status !== "ACTIVE" || row.approval_status !== "APPROVED") {
        state = "REVIEW_REQUIRED"; reason = "The recorded loan is not active and approved."; canPreview = false;
    } else if (!terms) {
        state = "REVIEW_REQUIRED"; reason = "Saved loan terms require review."; canPreview = false;
    } else {
        // List is deliberately lightweight; preview runs the full accounting validation.
        try { verifyDates(row); } catch (error) {
            state = "REVIEW_REQUIRED"; reason = error.message; canPreview = false;
        }
        if (canPreview && (terms.repayment_frequency === "AT_MATURITY" ||
            terms.interest_period !== terms.repayment_frequency)) {
            state = "REVIEW_REQUIRED"; reason = "Repayment period requires a verified conversion policy."; canPreview = false;
        } else if (canPreview && terms.interest_method === "REDUCING_BALANCE") {
            state = "REVIEW_REQUIRED"; reason = reducingReview;
        }
    }
    return {
        ...loanContext(row),
        interest_method: existing ? row.saved_interest_method : terms?.interest_method ?? null,
        interest_rate: existing ? null : terms?.interest_rate ?? null,
        interest_period: existing ? null : terms?.interest_period ?? null,
        repayment_frequency: existing ? row.saved_repayment_frequency : terms?.repayment_frequency ?? null,
        repayment_status: state, review_reason: reason, can_preview: canPreview,
        schedule_id: row.schedule_id ?? null, installment_count: row.installment_count ?? null,
        total_interest: row.total_interest ?? null, total_payable: row.total_payable ?? null,
        first_due_date: row.first_due_date ?? null, maturity_date: row.maturity_date ?? null,
        calculation_policy: row.calculation_policy ?? null, generated_by_name: row.generated_by_name ?? null,
        generated_at: row.generated_at ?? null
    };
}

function sendError(res, error, operation) {
    if (error instanceof ApiError)
        return res.status(error.status).json({ code: error.code, message: error.message });
    if (error instanceof RepaymentReviewError)
        return res.status(409).json({ code: error.code, message: error.message });
    if (["ER_DUP_ENTRY", "ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code))
        return res.status(409).json({ code: "CONCURRENT_CHANGE",
            message: "A concurrent change or existing schedule was detected. Refresh before retrying." });
    console.error("Repayment " + operation + " error:", error.code || error.name);
    return res.status(500).json({ code: "REPAYMENT_ERROR",
        message: operation === "generate"
            ? "Could not confirm the schedule was saved. Refresh the list and reconcile before retrying."
            : "Could not load the repayment schedule." });
}

function requestedPolicy(value) {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || !reducingPolicies.has(value))
        throw new ApiError(400, "INVALID_POLICY", "Invalid reducing-balance preview policy.");
    return value;
}

function previewSchedule(row, policy) {
    verifyDates(row);
    const terms = checkTerms(row);
    if (terms?.interest_method === "FLAT" && policy !== undefined)
        throw new ApiError(400, "INVALID_POLICY", "A reducing policy is not applicable to a flat-interest loan.");
    return calculateRepaymentSchedule(row, { reducingPolicy: policy });
}

const storedFields = `
CAST(s.id AS CHAR) AS schedule_id, s.loan_id,
DATE_FORMAT(s.disbursement_date, '%Y-%m-%d') AS disbursement_date,
DATE_FORMAT(s.first_due_date, '%Y-%m-%d') AS first_due_date,
DATE_FORMAT(s.maturity_date, '%Y-%m-%d') AS maturity_date,
s.installment_count, s.principal_amount, s.total_interest, s.total_payable,
s.interest_method, s.repayment_frequency, s.calculation_policy, s.calculation_version,
s.terms_snapshot, s.schedule_hash, s.generated_by, s.generated_by_name,
DATE_FORMAT(s.generated_at, '%Y-%m-%d %H:%i:%s') AS generated_at,
l.record_code, l.customer_id, c.full_name AS customer_name,
CONCAT('SMC', LPAD(c.id,5,'0')) AS customer_code,
l.status AS loan_status, l.code_module, l.product`;

function createRouter(db, requireAuth) {
    const router = express.Router();
    router.use(requireAuth, (req, res, next) => {
        res.set("Cache-Control", "no-store");
        next();
    });

    // All recorded disbursements, including previously generated schedules for
    // closed loans. No loan-product master values are consulted.
    router.get("/", requirePermission("repaymentSchedules", "view"), async (req, res) => {
        try {
            const [limit, offset] = pagination(req.query);
            const [countRows] = await db.execute("SELECT COUNT(*) AS total " + loanJoins);
            const [rows] = await db.execute(
                "SELECT " + rowFields + "," + existingFields + " " + loanJoins +
                " LEFT JOIN loan_repayment_schedules s ON s.loan_id=l.id" +
                " ORDER BY d.disbursement_date DESC,l.id DESC LIMIT ? OFFSET ?", [limit, offset]);
            return res.json({ items: rows.map(listItem), total: Number(countRows[0].total), limit, offset,
                reducing_generation_enabled: false });
        } catch (error) { return sendError(res, error, "list"); }
    });

    // Read-only calculation. A fresh hash must be submitted with confirmation
    // to generate. Reducing-balance calculations are preview-only.
    router.get("/:id/preview", requirePermission("repaymentSchedules", "view"), async (req, res) => {
        try {
            const id = idParam(req);
            const policy = requestedPolicy(req.query.reducing_policy);
            const [rows] = await db.execute(
                "SELECT " + rowFields + ",CAST(s.id AS CHAR) AS schedule_id " + loanJoins +
                " LEFT JOIN loan_repayment_schedules s ON s.loan_id=l.id WHERE l.id=?", [id]);
            const row = rows[0];
            if (!row) throw new ApiError(404, "NO_DISBURSEMENT", "Recorded disbursement not found.");
            if (row.schedule_id != null)
                throw new ApiError(409, "ALREADY_GENERATED", "A schedule already exists. View the saved schedule.");
            const calculated = previewSchedule(row, policy);
            const canGenerate = calculated.interest_method === "FLAT";
            return res.json({ loan: loanContext(row), ...calculated,
                can_generate: canGenerate, review_reason: canGenerate ? null : reducingReview });
        } catch (error) { return sendError(res, error, "preview"); }
    });

    router.get("/:id", requirePermission("repaymentSchedules", "view"), async (req, res) => {
        try {
            const id = idParam(req);
            const [rows] = await db.execute(
                "SELECT " + storedFields + " FROM loan_repayment_schedules s" +
                " JOIN loans l ON l.id=s.loan_id JOIN customers c ON c.id=l.customer_id WHERE s.loan_id=?", [id]);
            const saved = rows[0];
            if (!saved) throw new ApiError(404, "NO_SCHEDULE", "No saved repayment schedule exists for this loan.");
            const [installments] = await db.execute(
                "SELECT installment_no,DATE_FORMAT(period_start_date,'%Y-%m-%d') AS period_start_date," +
                "DATE_FORMAT(due_date,'%Y-%m-%d') AS due_date,opening_principal,principal_due,interest_due,total_due,closing_principal " +
                "FROM loan_repayment_installments WHERE schedule_id=? ORDER BY installment_no", [saved.schedule_id]);
            const snapshot = parseTerms(saved.terms_snapshot);
            if (!snapshot || installments.length !== Number(saved.installment_count) ||
                installments.some((row, i) => Number(row.installment_no) !== i + 1))
                throw new ApiError(409, "SCHEDULE_REVIEW", "Saved schedule is inconsistent. Review the database records.");
            return res.json({ ...saved, terms_snapshot: snapshot, installments });
        } catch (error) { return sendError(res, error, "read"); }
    });

    router.post("/:id/generate", requirePermission("repaymentSchedules", "edit"), async (req, res) => {
        let connection, transaction = false, discard = false;
        try {
            const id = idParam(req);
            if (!req.is("application/json"))
                throw new ApiError(415, "JSON_REQUIRED", "JSON request required.");
            const body = req.body;
            if (!body || typeof body !== "object" || Array.isArray(body) ||
                Object.keys(body).some(key => !["schedule_hash", "confirmed_schedule"].includes(key)) ||
                body.confirmed_schedule !== true || typeof body.schedule_hash !== "string" ||
                !/^[a-f0-9]{64}$/.test(body.schedule_hash))
                throw new ApiError(400, "CONFIRM_PREVIEW", "Preview the schedule, verify the terms, and confirm the exact schedule hash.");

            connection = await db.getConnection();
            await connection.beginTransaction();
            transaction = true;

            // Lock in the same order as loan approval and disbursement.
            const [locators] = await connection.execute("SELECT customer_id FROM loans WHERE id=?", [id]);
            if (!locators.length) throw new ApiError(404, "LOAN_NOT_FOUND", "Loan not found.");
            const [customers] = await connection.execute("SELECT id FROM customers WHERE id=? FOR UPDATE", [locators[0].customer_id]);
            const [loans] = await connection.execute("SELECT * FROM loans WHERE id=? FOR UPDATE", [id]);
            const loan = loans[0];
            if (!loan || !customers.length || Number(loan.customer_id) !== Number(customers[0].id))
                throw new ApiError(409, "LOAN_CHANGED", "Loan or customer changed. Refresh the list.");
            const [approvals] = await connection.execute(
                "SELECT decision AS approval_status,DATE_FORMAT(decided_at,'%Y-%m-%d') AS approval_date," +
                "DATE_FORMAT(CURRENT_DATE(),'%Y-%m-%d') AS server_date " +
                "FROM loan_approval_decisions WHERE loan_id=? FOR UPDATE", [id]);
            const [disbursements] = await connection.execute(
                "SELECT CAST(id AS CHAR) AS disbursement_id,approved_amount AS recorded_approved_amount," +
                "processing_fee_amount AS recorded_processing_fee_amount,net_disbursement_amount AS recorded_net_disbursement_amount," +
                "DATE_FORMAT(disbursement_date,'%Y-%m-%d') AS disbursement_date " +
                "FROM loan_disbursements WHERE loan_id=? FOR UPDATE", [id]);
            const [existing] = await connection.execute(
                "SELECT CAST(id AS CHAR) AS schedule_id FROM loan_repayment_schedules WHERE loan_id=? FOR UPDATE", [id]);
            if (existing.length)
                throw new ApiError(409, "ALREADY_GENERATED", "A schedule already exists. View the saved schedule.");
            if (!approvals.length || !disbursements.length || loan.status !== "ACTIVE" ||
                approvals[0].approval_status !== "APPROVED")
                throw new ApiError(409, "NOT_DISBURSED", "Only active, approved, disbursed loans can generate schedules.");

            const row = { ...loan, loan_status: loan.status, ...approvals[0], ...disbursements[0] };
            const terms = checkTerms(row);
            if (terms?.interest_method === "REDUCING_BALANCE")
                throw new ApiError(409, "REDUCING_POLICY_REQUIRED", reducingReview);
            const calculated = previewSchedule(row, undefined);
            if (calculated.schedule_hash !== body.schedule_hash)
                throw new ApiError(409, "STALE_PREVIEW", "Loan terms or schedule changed. Preview again before confirming.");

            const [users] = await connection.execute(
                "SELECT id,full_name,role,status FROM users WHERE id=? FOR UPDATE", [req.user.id]);
            const actor = users[0];
            if (!actor || actor.role !== "ADMIN" || actor.status !== "ACTIVE" ||
                typeof actor.full_name !== "string" || !actor.full_name.trim() || [...actor.full_name].length > 150)
                throw new ApiError(403, "ADMIN_REQUIRED", "Active administrator access required.");

            const summaryValues = [id, calculated.disbursement_date, calculated.first_due_date,
                calculated.maturity_date, calculated.installment_count, calculated.principal_amount,
                calculated.total_interest, calculated.total_payable, calculated.interest_method,
                calculated.repayment_frequency, calculated.calculation_policy, calculated.calculation_version,
                JSON.stringify(calculated.terms_snapshot), calculated.schedule_hash, actor.id, actor.full_name];
            const [header] = await connection.execute(
                "INSERT INTO loan_repayment_schedules (loan_id,disbursement_date,first_due_date,maturity_date,installment_count," +
                "principal_amount,total_interest,total_payable,interest_method,repayment_frequency,calculation_policy," +
                "calculation_version,terms_snapshot,schedule_hash,generated_by,generated_by_name) VALUES (" +
                summaryValues.map(() => "?").join(",") + ")", summaryValues);
            if (header.affectedRows !== 1)
                throw new Error("Schedule header insert did not affect one row.");
            // Read the BIGINT ID as a string rather than relying on JS-number insertId.
            const [ids] = await connection.execute(
                "SELECT CAST(id AS CHAR) AS schedule_id FROM loan_repayment_schedules WHERE loan_id=?", [id]);
            const scheduleId = ids[0]?.schedule_id;
            if (typeof scheduleId !== "string" || !/^[1-9]\d{0,19}$/.test(scheduleId))
                throw new Error("Invalid inserted schedule ID.");

            // Bounded multi-row inserts; header and all rows commit as one transaction.
            for (let index = 0; index < calculated.installments.length; index += 200) {
                const chunk = calculated.installments.slice(index, index + 200);
                const values = chunk.flatMap(r => [scheduleId, r.installment_no, r.period_start_date,
                    r.due_date, r.opening_principal, r.principal_due, r.interest_due, r.total_due, r.closing_principal]);
                const [inserted] = await connection.execute(
                    "INSERT INTO loan_repayment_installments (schedule_id,installment_no,period_start_date,due_date," +
                    "opening_principal,principal_due,interest_due,total_due,closing_principal) VALUES " +
                    chunk.map(() => "(?,?,?,?,?,?,?,?,?)").join(","), values);
                if (inserted.affectedRows !== chunk.length)
                    throw new Error("Installment insert count mismatch.");
            }
            await connection.commit();
            transaction = false;
            return res.status(201).json({ message: "Repayment schedule generated successfully.",
                loan_id: id, schedule_id: scheduleId, schedule_hash: calculated.schedule_hash,
                installment_count: calculated.installment_count, principal_amount: calculated.principal_amount,
                total_interest: calculated.total_interest, total_payable: calculated.total_payable,
                first_due_date: calculated.first_due_date, maturity_date: calculated.maturity_date,
                repayment_status: "GENERATED" });
        } catch (error) {
            if (transaction && connection) {
                try { await connection.rollback(); }
                catch (rollbackError) {
                    discard = true;
                    console.error("Repayment rollback error:", rollbackError.code || rollbackError.name);
                }
            }
            return sendError(res, error, "generate");
        } finally {
            if (connection) { if (discard) connection.destroy(); else connection.release(); }
        }
    });

    return router;
}

module.exports = createRouter(require("../config/db"), require("../auth/session").requireAuth);
