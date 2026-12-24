"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { productFields } = require("../services/loanTerms");
const { POLICIES, RepaymentReviewError, calculateRepaymentSchedule: calculate } =
    require("../services/repaymentSchedule");

// Synthetic fixture mirroring the stored v1 snapshot, no database access.
function fixture(options = {}) {
    const terms = {
        id: 1, product_code: "LP001", product_name: "Test product", category: "LOAN",
        min_amount: "0.01", max_amount: "9999999999999.99",
        interest_rate: "5.0000", interest_period: "MONTHLY",
        interest_method: "FLAT", repayment_frequency: "MONTHLY",
        min_tenure: 1, max_tenure: 10000, tenure_unit: "MONTHS",
        processing_fee_type: "FIXED", processing_fee: "500.00", status: "ACTIVE",
        ...options.terms
    };
    const amount = options.amount || "20000.00";
    const tenure = options.tenure ?? 6;
    Object.assign(terms, {
        schema_version: 1,
        principal_amount: amount,
        loan_tenure: tenure,
        loan_tenure_unit: terms.tenure_unit,
        terms_version: createHash("sha256")
            .update(JSON.stringify(productFields.map(k => terms[k] == null ? null : String(terms[k]))))
            .digest("hex")
    });
    return {
        id: 13, approval_status: "APPROVED", loan_status: "ACTIVE",
        loan_product_id: terms.id, code_module: terms.category, product: terms.product_name,
        principal_amount: amount, loan_tenure: tenure, loan_tenure_unit: terms.tenure_unit,
        loan_terms: JSON.stringify(terms), disbursement_id: "1",
        recorded_approved_amount: amount, recorded_processing_fee_amount: "500.00",
        recorded_net_disbursement_amount: "19500.00",
        disbursement_date: "2026-12-24",
        ...options.row
    };
}

function small(overrides = {}) {
    return fixture({
        amount: "1000.00", tenure: 3,
        ...overrides,
        terms: { interest_rate: "1.0000", processing_fee: "0.00", ...overrides.terms },
        row: { recorded_processing_fee_amount: "0.00",
            recorded_net_disbursement_amount: overrides.amount || "1000.00", ...overrides.row }
    });
}

function paise(value) {
    assert.match(value, /^\d+\.\d{2}$/);
    return BigInt(value.replace(".", ""));
}

function invariants(schedule) {
    let running = paise(schedule.principal_amount);
    let principal = 0n, interest = 0n, payable = 0n;
    let start = schedule.disbursement_date;
    assert.equal(schedule.installment_count, schedule.installments.length);
    schedule.installments.forEach((row, index) => {
        assert.equal(row.installment_no, index + 1);
        assert.equal(row.period_start_date, start);
        assert.ok(row.due_date > start);
        assert.equal(paise(row.opening_principal), running);
        assert.ok(paise(row.principal_due) > 0n);
        assert.equal(paise(row.total_due), paise(row.principal_due) + paise(row.interest_due));
        running -= paise(row.principal_due);
        assert.equal(paise(row.closing_principal), running);
        assert.ok(running >= 0n);
        principal += paise(row.principal_due);
        interest += paise(row.interest_due);
        payable += paise(row.total_due);
        start = row.due_date;
    });
    assert.equal(running, 0n);
    assert.equal(principal, paise(schedule.principal_amount));
    assert.equal(interest, paise(schedule.total_interest));
    assert.equal(payable, paise(schedule.total_payable));
    assert.equal(schedule.first_due_date, schedule.installments[0].due_date);
    assert.equal(schedule.maturity_date, start);
    assert.match(schedule.schedule_hash, /^[a-f0-9]{64}$/);
    assert.doesNotThrow(() => JSON.stringify(schedule));
}

function rejected(fn, code) {
    assert.throws(fn, err => err instanceof RepaymentReviewError && err.code === code);
}

test("flat: approved 20000, 5% monthly, six installments; fee excluded from principal calculation", () => {
    const input = fixture();
    const schedule = calculate(input);
    assert.equal(schedule.principal_amount, "20000.00");
    assert.equal(schedule.total_interest, "6000.00");
    assert.equal(schedule.total_payable, "26000.00");
    assert.equal(schedule.installment_count, 6);
    assert.equal(schedule.first_due_date, "2027-01-24");
    assert.equal(schedule.maturity_date, "2027-06-24");
    assert.equal(schedule.installments[0].total_due, "4333.33");
    assert.equal(schedule.installments[5].total_due, "4333.35");
    assert.equal(schedule.calculation_policy, POLICIES.FLAT);
    invariants(schedule);
});

test("reducing: explicit equal EMI and exact final rounding", () => {
    const schedule = calculate(small({ terms: { interest_method: "REDUCING_BALANCE" } }),
        { reducingPolicy: POLICIES.REDUCING_EMI });
    assert.deepEqual(schedule.installments.map(r => r.total_due), ["340.02", "340.02", "340.03"]);
    assert.deepEqual(schedule.installments.map(r => r.interest_due), ["10.00", "6.70", "3.37"]);
    assert.equal(schedule.total_interest, "20.07");
    invariants(schedule);
});

test("reducing: explicit equal principal", () => {
    const schedule = calculate(small({ terms: { interest_method: "REDUCING_BALANCE" } }),
        { reducingPolicy: POLICIES.REDUCING_PRINCIPAL });
    assert.deepEqual(schedule.installments.map(r => r.principal_due), ["333.33", "333.33", "333.34"]);
    assert.deepEqual(schedule.installments.map(r => r.interest_due), ["10.00", "6.67", "3.33"]);
    assert.equal(schedule.total_payable, "1020.00");
    invariants(schedule);
});

test("reducing: cannot silently choose a policy", () => {
    const row = small({ terms: { interest_method: "REDUCING_BALANCE" } });
    rejected(() => calculate(row), "REDUCING_POLICY_REQUIRED");
    rejected(() => calculate(row, { reducingPolicy: "invalid" }), "REDUCING_POLICY_REQUIRED");
});

test("reducing equal EMI handles zero interest", () => {
    const schedule = calculate(small({ terms: { interest_method: "REDUCING_BALANCE", interest_rate: "0.0000" } }),
        { reducingPolicy: POLICIES.REDUCING_EMI });
    assert.equal(schedule.total_interest, "0.00");
    assert.equal(schedule.total_payable, "1000.00");
    invariants(schedule);
});

test("monthly clamping keeps the original day in leap year", () => {
    const schedule = calculate(small({ row: { disbursement_date: "2028-01-31" } }));
    assert.deepEqual(schedule.installments.map(r => r.due_date), ["2028-02-29", "2028-03-31", "2028-04-30"]);
    invariants(schedule);
});

test("weekly schedule: exactly seven calendar days", () => {
    const schedule = calculate(small({ tenure: 2, terms: { tenure_unit: "WEEKS",
        interest_period: "WEEKLY", repayment_frequency: "WEEKLY" } }));
    assert.deepEqual(schedule.installments.map(r => r.due_date), ["2026-12-31", "2027-01-07"]);
    invariants(schedule);
});

test("daily schedule: crosses calendar year, one day each", () => {
    const schedule = calculate(small({ tenure: 3, terms: { tenure_unit: "DAYS",
        interest_period: "DAILY", repayment_frequency: "DAILY" }, row: { disbursement_date: "2026-12-30" } }));
    assert.deepEqual(schedule.installments.map(r => r.due_date), ["2026-12-31", "2027-01-01", "2027-01-02"]);
    invariants(schedule);
});

test("weekly tenure can convert exactly to daily installments", () => {
    const schedule = calculate(small({ tenure: 1, terms: { tenure_unit: "WEEKS",
        interest_period: "DAILY", repayment_frequency: "DAILY" } }));
    assert.equal(schedule.installment_count, 7);
    invariants(schedule);
});

test("partial weeks, mixed periods, calendar conversions and maturity are blocked", () => {
    rejected(() => calculate(small({ tenure: 9, terms: { tenure_unit: "DAYS",
        interest_period: "WEEKLY", repayment_frequency: "WEEKLY" } })), "PARTIAL_PERIOD_POLICY_REQUIRED");
    rejected(() => calculate(small({ terms: { repayment_frequency: "WEEKLY" } })), "PERIOD_POLICY_REQUIRED");
    rejected(() => calculate(small({ terms: { interest_period: "ANNUAL" } })), "PERIOD_POLICY_REQUIRED");
    rejected(() => calculate(small({ terms: { tenure_unit: "MONTHS", interest_period: "WEEKLY",
        repayment_frequency: "WEEKLY" } })), "TENURE_POLICY_REQUIRED");
    rejected(() => calculate(small({ terms: { repayment_frequency: "AT_MATURITY" } })), "POLICY_REQUIRED");
});

test("invalid or missing terms cannot generate a schedule", () => {
    rejected(() => calculate(fixture({ row: { loan_terms: null } })), "TERMS_REVIEW");
    const row = fixture();
    const terms = JSON.parse(row.loan_terms);
    terms.interest_rate = "7.0000"; // changed without matching saved fingerprint
    row.loan_terms = JSON.stringify(terms);
    rejected(() => calculate(row), "TERMS_REVIEW");
});

test("wrong loan status, rejected loan and missing disbursement are blocked", () => {
    for (const row of [{ loan_status: "PENDING" }, { loan_status: "CLOSED" },
        { approval_status: "REJECTED" }, { disbursement_id: null }]) {
        rejected(() => calculate(fixture({ row })), "NOT_DISBURSED");
    }
});

test("gross, fee and net must match the saved terms", () => {
    rejected(() => calculate(fixture({ row: { recorded_approved_amount: "19500.00" } })), "DISBURSEMENT_REVIEW");
    rejected(() => calculate(fixture({ row: { recorded_net_disbursement_amount: "20000.00" } })), "DISBURSEMENT_REVIEW");
    rejected(() => calculate(fixture({ row: { recorded_processing_fee_amount: "100.00",
        recorded_net_disbursement_amount: "19900.00" } })), "DISBURSEMENT_REVIEW");
});

test("percentage processing fee uses half-up to nearest paise", () => {
    const schedule = calculate(small({ amount: "10.01", terms: {
        processing_fee_type: "PERCENTAGE", processing_fee: "50.00" },
        row: { recorded_processing_fee_amount: "5.01", recorded_net_disbursement_amount: "5.00" } }));
    assert.equal(schedule.principal_amount, "10.01");
    invariants(schedule);
});

test("interest half-up: 0.5 paise rounds to one paise", () => {
    const schedule = calculate(small({ amount: "1.00", tenure: 1, terms: { interest_rate: "0.5000" } }));
    assert.equal(schedule.total_interest, "0.01");
    invariants(schedule);
});

test("invalid date rejected, no rollover", () => {
    rejected(() => calculate(fixture({ row: { disbursement_date: "2027-02-29" } })), "INVALID_DATE");
    rejected(() => calculate(fixture({ row: { disbursement_date: "9999-12-31" } })), "INVALID_DATE");
});

test("count and paise limits are enforced", () => {
    rejected(() => calculate(small({ tenure: 3661, terms: { tenure_unit: "DAYS",
        interest_period: "DAILY", repayment_frequency: "DAILY" } })), "INSTALLMENT_LIMIT");
    rejected(() => calculate(small({ amount: "0.02" })), "ROUNDING_REVIEW");
    rejected(() => calculate(small({ amount: "9999999999999.99", tenure: 3660, terms: {
        tenure_unit: "DAYS", interest_period: "DAILY", repayment_frequency: "DAILY",
        interest_rate: "99999.9999" } })), "AMOUNT_LIMIT");
});

test("reject rate precision beyond existing product column", () => {
    rejected(() => calculate(small({ terms: { interest_rate: "1.00001" } })), "INVALID_RATE");
});

test("one installment works and closes principal", () => {
    for (const method of ["FLAT", "REDUCING_BALANCE"]) {
        const schedule = calculate(small({ tenure: 1, terms: { interest_method: method } }),
            { reducingPolicy: POLICIES.REDUCING_EMI });
        assert.equal(schedule.total_payable, "1010.00");
        invariants(schedule);
    }
});

test("deterministic hash, stable object key order, no input mutation; changed date changes hash", () => {
    const row = fixture();
    const before = JSON.stringify(row);
    const first = calculate(row);
    assert.equal(JSON.stringify(row), before);
    const entries = Object.entries(JSON.parse(row.loan_terms)).reverse();
    assert.equal(first.schedule_hash,
        calculate({ ...row, loan_terms: Object.fromEntries(entries) }).schedule_hash);
    assert.notEqual(first.schedule_hash, calculate({ ...row, disbursement_date: "2026-12-25" }).schedule_hash);
});

test("multiple aligned rates and tenures preserve every accounting identity", () => {
    for (const method of ["FLAT", "REDUCING_BALANCE"]) {
        for (const rate of ["0", "0.0123", "1.5000", "5.0000"]) {
            for (const tenure of [1, 2, 6, 12, 60]) {
                const row = small({ amount: "25000.01", tenure, terms: {
                    interest_method: method, interest_rate: rate } });
                for (const reducingPolicy of [POLICIES.REDUCING_EMI, POLICIES.REDUCING_PRINCIPAL]) {
                    invariants(calculate(row, { reducingPolicy }));
                }
            }
        }
    }
});
