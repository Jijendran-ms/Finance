"use strict";
const { createHash } = require("node:crypto");

const productFields = [
    "id", "product_code", "product_name", "category", "min_amount", "max_amount",
    "interest_rate", "interest_period", "interest_method", "repayment_frequency",
    "min_tenure", "max_tenure", "tenure_unit", "processing_fee_type",
    "processing_fee", "status"
];

function parseTerms(value) {
    try {
        const terms = typeof value === "string" ? JSON.parse(value) : value;
        return terms && typeof terms === "object" && !Array.isArray(terms) ? terms : null;
    } catch {
        return null;
    }
}

function cents(value) {
    const match = String(value ?? "").match(/^(\d{1,13})(?:\.(\d{1,2}))?$/);
    return match ? BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0")) : null;
}

function positiveInteger(value) {
    return /^(\d+)$/.test(String(value ?? "")) &&
        Number.isSafeInteger(Number(value)) && Number(value) > 0 &&
        Number(value) <= 4294967295;
}

function checkTerms(loan) {
    const t = parseTerms(loan.loan_terms);
    if (!t || t.schema_version !== 1 || !positiveInteger(loan.loan_product_id) ||
        !positiveInteger(loan.loan_tenure) || !positiveInteger(t.min_tenure) ||
        !positiveInteger(t.max_tenure) ||
        Number(t.id) !== Number(loan.loan_product_id) ||
        t.category !== loan.code_module || !["LOAN", "GOLD"].includes(t.category) ||
        t.product_name !== loan.product || t.status !== "ACTIVE" ||
        !["DAYS", "WEEKS", "MONTHS"].includes(t.tenure_unit) ||
        t.tenure_unit !== loan.loan_tenure_unit ||
        t.loan_tenure_unit !== loan.loan_tenure_unit ||
        Number(t.loan_tenure) !== Number(loan.loan_tenure) ||
        Number(loan.loan_tenure) < Number(t.min_tenure) ||
        Number(loan.loan_tenure) > Number(t.max_tenure) ||
        !productFields.every(k => t[k] != null && t[k] !== "")) return null;
    const amount = cents(loan.principal_amount), minimum = cents(t.min_amount), maximum = cents(t.max_amount);
    if (amount === null || minimum === null || maximum === null || minimum < 1n ||
        cents(t.principal_amount) !== amount || amount < minimum || amount > maximum ||
        !["DAILY", "WEEKLY", "MONTHLY", "ANNUAL"].includes(t.interest_period) ||
        !["FLAT", "REDUCING_BALANCE"].includes(t.interest_method) ||
        !["DAILY", "WEEKLY", "MONTHLY", "AT_MATURITY"].includes(t.repayment_frequency) ||
        !["FIXED", "PERCENTAGE"].includes(t.processing_fee_type) ||
        !Number.isFinite(Number(t.interest_rate)) || Number(t.interest_rate) < 0 ||
        cents(t.processing_fee) === null ||
        (t.processing_fee_type === "PERCENTAGE" && Number(t.processing_fee) > 100)) return null;
    const fingerprint = createHash("sha256")
        .update(JSON.stringify(productFields.map(k => t[k] == null ? null : String(t[k]))))
        .digest("hex");
    return t.terms_version === fingerprint ? t : null;
}

module.exports = { productFields, parseTerms, cents, positiveInteger, checkTerms };
