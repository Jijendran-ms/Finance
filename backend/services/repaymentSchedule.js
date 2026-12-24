"use strict";

/*
 * Phase 6B: pure repayment calculation. No SQL, HTTP or writes.
 * Input: authoritative loan/approval/disbursement row, not an HTTP request.
 * Amounts are integer paise internally and decimal strings on output.
 */
const { createHash } = require("node:crypto");
const { checkTerms, cents, positiveInteger } = require("./loanTerms");

const POLICIES = Object.freeze({
    FLAT: "FLAT_EQUAL_PRINCIPAL_V1",
    REDUCING_EMI: "REDUCING_EQUAL_EMI_V1",
    REDUCING_PRINCIPAL: "REDUCING_EQUAL_PRINCIPAL_V1"
});

const CALCULATION_VERSION = 1;
const MAX_INSTALLMENTS = 3660;
const MAX_PRINCIPAL = 10n ** 15n - 1n; // DECIMAL(15,2), in paise
const MAX_TOTAL = 10n ** 18n - 1n;     // DECIMAL(18,2), in paise
const RATE_DENOMINATOR = 1000000n;     // percent, scaled to four decimal places

class RepaymentReviewError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "RepaymentReviewError";
        this.code = code;
    }
}

function requireReview(condition, code, message) {
    if (!condition) throw new RepaymentReviewError(code, message);
}

function money(paise) {
    return (paise / 100n).toString() + "." + (paise % 100n).toString().padStart(2, "0");
}

function roundHalfUp(numerator, denominator) {
    return (2n * numerator + denominator) / (2n * denominator);
}

function parseRate(value) {
    // Matches DECIMAL(9,4): five whole digits, four fractional digits.
    const match = String(value ?? "").match(/^(\d{1,5})(?:\.(\d{1,4}))?$/);
    requireReview(!!match, "INVALID_RATE", "Saved interest rate is invalid.");
    return BigInt(match[1]) * 10000n + BigInt((match[2] || "").padEnd(4, "0"));
}

function dateString(date) {
    requireReview(Number.isFinite(date.getTime()), "INVALID_DATE", "Invalid repayment date.");
    const value = date.toISOString().slice(0, 10);
    requireReview(/^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1000-01-01" &&
        date.getUTCFullYear() <= 9999,
        "INVALID_DATE", "Repayment date is outside the supported calendar.");
    return value;
}

function parseDate(value) {
    requireReview(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        value >= "1000-01-01", "INVALID_DATE", "A recorded disbursement date is required.");
    const date = new Date(value + "T00:00:00.000Z");
    requireReview(Number.isFinite(date.getTime()) && dateString(date) === value,
        "INVALID_DATE", "Invalid recorded disbursement date.");
    return date;
}

function addDays(start, count) {
    const date = new Date(start.getTime());
    date.setUTCDate(date.getUTCDate() + count);
    return dateString(date);
}

function addMonths(start, count) {
    // Anchor every due date to the original disbursement day, never the
    // previously clamped date. Jan 31 -> Feb 28/29 -> Mar 31.
    const originalDay = start.getUTCDate();
    const date = new Date(start.getTime());
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + count);
    const monthEnd = new Date(date.getTime());
    monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1, 0);
    date.setUTCDate(Math.min(originalDay, monthEnd.getUTCDate()));
    return dateString(date);
}

function planPeriods(terms, start) {
    const tenure = Number(terms.loan_tenure);
    const unit = terms.loan_tenure_unit;
    const frequency = terms.repayment_frequency;
    requireReview(positiveInteger(tenure), "INVALID_TENURE", "Saved tenure is invalid.");

    // Version 1 intentionally avoids inventing day-count/period conversions.
    requireReview(frequency !== "AT_MATURITY", "POLICY_REQUIRED",
        "At-maturity loans require a separately verified repayment policy.");
    requireReview(terms.interest_period === frequency, "PERIOD_POLICY_REQUIRED",
        "Interest period and repayment frequency differ. A conversion policy is required.");

    let count, dueAt;
    if (frequency === "DAILY" && (unit === "DAYS" || unit === "WEEKS")) {
        count = tenure * (unit === "WEEKS" ? 7 : 1);
        dueAt = n => addDays(start, n);
    } else if (frequency === "WEEKLY" && (unit === "WEEKS" || unit === "DAYS")) {
        const days = unit === "WEEKS" ? tenure * 7 : tenure;
        requireReview(days % 7 === 0, "PARTIAL_PERIOD_POLICY_REQUIRED",
            "Tenure is not a whole number of weeks. Partial-period policy is required.");
        count = days / 7;
        dueAt = n => addDays(start, n * 7);
    } else if (frequency === "MONTHLY" && unit === "MONTHS") {
        count = tenure;
        dueAt = n => addMonths(start, n);
    } else {
        throw new RepaymentReviewError("TENURE_POLICY_REQUIRED",
            "Tenure unit and repayment frequency need a verified conversion policy.");
    }

    requireReview(Number.isSafeInteger(count) && count > 0 && count <= MAX_INSTALLMENTS,
        "INSTALLMENT_LIMIT", "Installment count exceeds the calculation limit.");
    return { count, dueAt };
}

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort()
            .map(key => [key, canonical(value[key])]));
    }
    return value;
}

function equalEmi(principal, rate, count) {
    if (rate === 0n) return roundHalfUp(principal, BigInt(count));
    // Exact rational form of P*r*(1+r)^n / ((1+r)^n - 1).
    // No floating point interest/EMI calculation.
    const grown = (RATE_DENOMINATOR + rate) ** BigInt(count);
    const base = RATE_DENOMINATOR ** BigInt(count);
    return roundHalfUp(principal * rate * grown, RATE_DENOMINATOR * (grown - base));
}

/**
 * calculateRepaymentSchedule(loan, { reducingPolicy? })
 *
 * The DB row follows loanDisbursementRoutes.js aliases:
 * id, loan_status, approval_status, disbursement_id, disbursement_date,
 * recorded_approved_amount, recorded_processing_fee_amount,
 * recorded_net_disbursement_amount and fields used by checkTerms.
 *
 * Reducing policy must be explicitly selected after business verification.
 * Returns deterministic summary + installments in the migration column names.
 * Throws RepaymentReviewError when safe generation is not supported.
 */
function calculateRepaymentSchedule(loan, options = {}) {
    requireReview(loan && typeof loan === "object" && positiveInteger(loan.id),
        "INVALID_LOAN", "Valid loan is required.");
    requireReview(loan.loan_status === "ACTIVE" && loan.approval_status === "APPROVED" &&
        /^[1-9]\d{0,19}$/.test(String(loan.disbursement_id ?? "")),
        "NOT_DISBURSED", "Only approved, active loans with a recorded disbursement are eligible.");

    const terms = checkTerms(loan);
    requireReview(!!terms, "TERMS_REVIEW", "The saved loan terms are missing or inconsistent.");

    const principal = cents(loan.principal_amount);
    const approved = cents(loan.recorded_approved_amount);
    const fee = cents(loan.recorded_processing_fee_amount);
    const net = cents(loan.recorded_net_disbursement_amount);
    const feeValue = cents(terms.processing_fee);
    requireReview(principal !== null && principal > 0n && principal <= MAX_PRINCIPAL &&
        approved === principal && fee !== null && net !== null && net > 0n &&
        feeValue !== null && net === principal - fee,
        "DISBURSEMENT_REVIEW", "Recorded disbursement amounts are inconsistent.");
    const expectedFee = terms.processing_fee_type === "FIXED" ? feeValue :
        roundHalfUp(principal * feeValue, 10000n);
    requireReview(fee === expectedFee, "DISBURSEMENT_REVIEW",
        "Recorded processing fee differs from the saved terms.");

    const start = parseDate(loan.disbursement_date);
    const { count, dueAt } = planPeriods(terms, start);
    const rate = parseRate(terms.interest_rate);
    const policy = terms.interest_method === "FLAT" ? POLICIES.FLAT : options.reducingPolicy;
    requireReview(terms.interest_method === "FLAT" ||
        [POLICIES.REDUCING_EMI, POLICIES.REDUCING_PRINCIPAL].includes(policy),
        "REDUCING_POLICY_REQUIRED", "Select a verified reducing-balance policy before calculating.");
    requireReview(principal >= BigInt(count), "ROUNDING_REVIEW",
        "The principal is too small for this number of installments.");

    // Validate end date before building rows.
    const maturity = dueAt(count);
    const basePrincipal = principal / BigInt(count);
    const flatInterest = roundHalfUp(principal * rate, RATE_DENOMINATOR);
    const emi = policy === POLICIES.REDUCING_EMI ? equalEmi(principal, rate, count) : null;

    let opening = principal;
    let previousDate = loan.disbursement_date;
    let totalInterest = 0n;
    const installments = [];

    for (let i = 1; i <= count; i++) {
        const interest = policy === POLICIES.FLAT ? flatInterest :
            roundHalfUp(opening * rate, RATE_DENOMINATOR);
        let principalDue = policy === POLICIES.REDUCING_EMI ? emi - interest : basePrincipal;
        if (i === count) principalDue = opening; // clear all remaining paise
        requireReview(principalDue > 0n && principalDue <= opening &&
            (i === count || principalDue < opening),
            "ROUNDING_REVIEW", "Rounding prevents a valid amortization over the requested tenure.");
        const totalDue = principalDue + interest;
        const closing = opening - principalDue;
        totalInterest += interest;
        requireReview(totalDue <= MAX_TOTAL && principal + totalInterest <= MAX_TOTAL,
            "AMOUNT_LIMIT", "Calculated repayment exceeds the database amount limit.");
        const due = dueAt(i);
        requireReview(due > previousDate, "INVALID_DATE", "Due dates must strictly increase.");
        installments.push({
            installment_no: i,
            period_start_date: previousDate,
            due_date: due,
            opening_principal: money(opening),
            principal_due: money(principalDue),
            interest_due: money(interest),
            total_due: money(totalDue),
            closing_principal: money(closing)
        });
        previousDate = due;
        opening = closing;
    }

    requireReview(opening === 0n, "ROUNDING_REVIEW", "Final principal balance is not zero.");
    const summary = {
        loan_id: Number(loan.id),
        disbursement_date: loan.disbursement_date,
        first_due_date: installments[0].due_date,
        maturity_date: maturity,
        installment_count: count,
        principal_amount: money(principal),
        total_interest: money(totalInterest),
        total_payable: money(principal + totalInterest),
        interest_method: terms.interest_method,
        repayment_frequency: terms.repayment_frequency,
        calculation_policy: policy,
        calculation_version: CALCULATION_VERSION,
        terms_snapshot: JSON.parse(JSON.stringify(terms))
    };
    const schedule_hash = createHash("sha256").update(JSON.stringify(canonical({
        summary, installments, disbursement_id: String(loan.disbursement_id),
        approved_amount: money(approved), processing_fee_amount: money(fee),
        net_disbursement_amount: money(net)
    }))).digest("hex");
    return { ...summary, schedule_hash, installments };
}

module.exports = { POLICIES, CALCULATION_VERSION, MAX_INSTALLMENTS,
    RepaymentReviewError, calculateRepaymentSchedule };
