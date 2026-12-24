"use strict";
const express = require("express");
const { createHash } = require("node:crypto");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");
const { checkTerms, cents, positiveInteger } = require("../services/loanTerms");

const router = express.Router();
const modes = new Set(["CASH", "BANK_TRANSFER", "UPI", "CHEQUE"]);

router.use(requireAuth, (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

class DisbursementError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

function money(value) {
    return (value / 100n).toString() + "." + (value % 100n).toString().padStart(2, "0");
}

// Only the previously saved product snapshot is used; no current master rates.
// Percent fees use integer paise, rounding half-up to the nearest paise.
function quote(loan) {
    const terms = checkTerms(loan);
    if (!terms) return null;
    const principal = cents(loan.principal_amount);
    const feeValue = cents(terms.processing_fee);
    if (principal === null || principal <= 0n || feeValue === null) return null;
    const fee = terms.processing_fee_type === "FIXED"
        ? feeValue : (principal * feeValue + 5000n) / 10000n;
    const net = principal - fee;
    if (net <= 0n) return null;
    const amounts = {
        approved_amount: money(principal),
        processing_fee_amount: money(fee),
        net_disbursement_amount: money(net)
    };
    const quote_version = createHash("sha256").update(JSON.stringify([
        String(loan.id), String(loan.approval_id), String(loan.customer_id),
        terms.terms_version, String(loan.loan_tenure), loan.loan_tenure_unit,
        loan.approval_date, amounts
    ])).digest("hex");
    return { ...amounts, quote_version, loan_terms: terms };
}

function dateOk(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value &&
        value >= "1000-01-01";
}

const listSql = `
SELECT l.id, l.record_code, l.customer_id, c.full_name AS customer_name,
       CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code,
       c.status AS customer_status, l.product, l.code_module, l.principal_amount,
       l.loan_product_id, l.loan_tenure, l.loan_tenure_unit, l.loan_terms,
       l.status AS loan_status, a.id AS approval_id, a.decision AS approval_status,
       a.decided_by_name, a.decided_at,
       DATE_FORMAT(a.decided_at, '%Y-%m-%d') AS approval_date,
       DATE_FORMAT(CURRENT_DATE(), '%Y-%m-%d') AS server_date,
       CAST(d.id AS CHAR) AS disbursement_id,
       d.approved_amount AS recorded_approved_amount,
       d.processing_fee_amount AS recorded_processing_fee_amount,
       d.net_disbursement_amount AS recorded_net_disbursement_amount,
       DATE_FORMAT(d.disbursement_date, '%Y-%m-%d') AS disbursement_date,
       d.payment_mode, d.transaction_reference, d.remarks AS disbursement_remarks,
       d.disbursed_by_name, d.recorded_at
FROM loans l
JOIN customers c ON c.id = l.customer_id
JOIN loan_approval_decisions a ON a.loan_id = l.id AND a.decision = 'APPROVED'
LEFT JOIN loan_disbursements d ON d.loan_id = l.id
ORDER BY a.decided_at DESC, l.id DESC`;

function present(row) {
    const preview = quote(row);
    const { loan_terms, ...rest } = row;
    const recorded = row.disbursement_id != null;
    const eligible = !recorded && row.loan_status === "PENDING" &&
        row.customer_status === "ACTIVE" && !!preview && dateOk(row.approval_date) &&
        dateOk(row.server_date) && row.approval_date <= row.server_date;
    return {
        ...rest,
        loan_terms: preview?.loan_terms ?? null,
        approved_amount: recorded ? row.recorded_approved_amount : preview?.approved_amount ?? null,
        processing_fee_amount: recorded ? row.recorded_processing_fee_amount : preview?.processing_fee_amount ?? null,
        net_disbursement_amount: recorded ? row.recorded_net_disbursement_amount : preview?.net_disbursement_amount ?? null,
        quote_version: eligible ? preview.quote_version : null,
        disbursement_status: recorded ? "DISBURSED" : eligible ? "READY" : "REVIEW_REQUIRED",
        can_disburse: eligible,
        review_reason: recorded || eligible ? null :
            row.loan_status !== "PENDING" ? "Loan is not pending disbursement." :
            row.customer_status !== "ACTIVE" ? "Customer is not active." :
            !preview ? "Saved loan terms or fee require separate review." :
            "Approval date requires review."
    };
}

router.get("/", requirePermission("loanDisbursements", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(listSql);
        return res.json(rows.map(present));
    } catch (error) {
        console.error("Disbursement list error:", error.code);
        return res.status(500).json({ message: "Could not load loan disbursements." });
    }
});

router.post("/:id/disburse", requirePermission("loanDisbursements", "edit"), async (req, res) => {
    const body = req.body || {};
    const { disbursement_date, payment_mode, transaction_reference, remarks,
        confirmed_external_payment, quote_version } = body;
    if (!positiveInteger(req.params.id))
        return res.status(400).json({ message: "Invalid loan ID." });
    if (!dateOk(disbursement_date) || !modes.has(payment_mode))
        return res.status(400).json({ message: "Enter a valid payment date and payment mode." });
    if (transaction_reference != null && (typeof transaction_reference !== "string" ||
        [...transaction_reference.trim()].length > 120))
        return res.status(400).json({ message: "Transaction reference must be at most 120 characters." });
    const reference = typeof transaction_reference === "string" ? transaction_reference.trim() : "";
    if (payment_mode !== "CASH" && !reference)
        return res.status(400).json({ message: "Transaction reference is required for non-cash payments." });
    if (remarks != null && (typeof remarks !== "string" || [...remarks.trim()].length > 500))
        return res.status(400).json({ message: "Remarks must be at most 500 characters." });
    if (confirmed_external_payment !== true)
        return res.status(400).json({ message: "Confirm that the external payment has already been completed." });
    if (typeof quote_version !== "string" || !/^[a-f0-9]{64}$/.test(quote_version))
        return res.status(400).json({ message: "Refresh and verify the disbursement amounts." });

    const id = Number(req.params.id);
    let connection, transaction = false, discard = false;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        transaction = true;

        // Same lock order as approval and customer deletion: customer, then loan.
        const [locators] = await connection.execute("SELECT customer_id FROM loans WHERE id = ?", [id]);
        if (!locators.length) throw new DisbursementError(404, "Loan application not found.");
        const [customers] = await connection.execute(
            "SELECT id,status FROM customers WHERE id=? FOR UPDATE", [locators[0].customer_id]);
        const [loans] = await connection.execute("SELECT * FROM loans WHERE id=? FOR UPDATE", [id]);
        const loan = loans[0];
        if (!loan) throw new DisbursementError(404, "Loan application not found.");
        if (!customers.length || Number(customers[0].id) !== Number(loan.customer_id))
            throw new DisbursementError(409, "Customer changed. Refresh the application.");

        const [decisions] = await connection.execute(
            "SELECT id AS approval_id,decision,DATE_FORMAT(decided_at,'%Y-%m-%d') AS approval_date," +
            "DATE_FORMAT(CURRENT_DATE(),'%Y-%m-%d') AS server_date " +
            "FROM loan_approval_decisions WHERE loan_id=? FOR UPDATE", [id]);
        const approval = decisions[0];
        const [existing] = await connection.execute(
            "SELECT id FROM loan_disbursements WHERE loan_id=? FOR UPDATE", [id]);
        if (existing.length)
            throw new DisbursementError(409, "Disbursement already recorded. Do not pay again; refresh the list.");
        if (!approval || approval.decision !== "APPROVED" || loan.status !== "PENDING")
            throw new DisbursementError(409, "Only approved loans awaiting disbursement can be recorded.");
        if (customers[0].status !== "ACTIVE")
            throw new DisbursementError(409, "Customer must be active.");
        const preview = quote({ ...loan, approval_id: approval.approval_id, approval_date: approval.approval_date });
        if (!preview)
            throw new DisbursementError(409, "Saved loan terms or processing fee require separate review.");
        if (preview.quote_version !== quote_version)
            throw new DisbursementError(409, "Disbursement details changed. Refresh and verify before recording.");
        if (!dateOk(approval.approval_date) || !dateOk(approval.server_date) ||
            disbursement_date < approval.approval_date || disbursement_date > approval.server_date)
            throw new DisbursementError(400, "Payment date must be on or after approval and not in the future.");

        const [users] = await connection.execute(
            "SELECT id,full_name,role,status FROM users WHERE id=? FOR UPDATE", [req.user.id]);
        const actor = users[0];
        if (!actor || actor.role !== "ADMIN" || actor.status !== "ACTIVE")
            throw new DisbursementError(403, "Active administrator access required.");

        await connection.execute(
            "INSERT INTO loan_disbursements " +
            "(loan_id,approved_amount,processing_fee_amount,net_disbursement_amount,disbursement_date," +
            "payment_mode,transaction_reference,remarks,disbursed_by,disbursed_by_name) VALUES (?,?,?,?,?,?,?,?,?,?)",
            [id,preview.approved_amount,preview.processing_fee_amount,preview.net_disbursement_amount,
             disbursement_date,payment_mode,reference || null,typeof remarks === "string" ? remarks.trim() || null : null,
             actor.id,actor.full_name]);
        const [result] = await connection.execute(
            "UPDATE loans SET status='ACTIVE' WHERE id=? AND status='PENDING'", [id]);
        if (result.affectedRows !== 1)
            throw new DisbursementError(409, "Loan changed. No disbursement was recorded by this transaction.");
        await connection.commit();
        transaction = false;
        return res.status(201).json({
            message: "Completed external payment recorded. Loan is now active.",
            loan_id: id, loan_status: "ACTIVE", disbursement_status: "DISBURSED",
            approved_amount: preview.approved_amount, processing_fee_amount: preview.processing_fee_amount,
            net_disbursement_amount: preview.net_disbursement_amount
        });
    } catch (error) {
        if (transaction) {
            try { await connection.rollback(); }
            catch (rollbackError) {
                discard = true;
                console.error("Disbursement rollback error:", rollbackError.code);
            }
        }
        if (error instanceof DisbursementError)
            return res.status(error.status).json({ message: error.message });
        if (["ER_DUP_ENTRY", "ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code))
            return res.status(409).json({ message: "Concurrent change or existing disbursement. Refresh and reconcile before retrying." });
        console.error("Disbursement record error:", error.code);
        return res.status(500).json({ message: "Could not confirm recording. Refresh and reconcile the payment before retrying; do not pay again." });
    } finally {
        if (connection) { if (discard) connection.destroy(); else connection.release(); }
    }
});

module.exports = router;
