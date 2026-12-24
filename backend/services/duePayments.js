
"use strict";

function toPaise(value) {
    const match = String(value).match(
        /^(\d+)(?:\.(\d{1,2}))?$/
    );

    if (!match) {
        throw new Error("Invalid payment amount");
    }

    return BigInt(match[1]) * 100n +
        BigInt((match[2] || "").padEnd(2, "0"));
}

function money(value) {
    return `${value / 100n}.${String(
        value % 100n
    ).padStart(2, "0")}`;
}

function todayIST() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const get = type =>
        parts.find(part => part.type === type).value;

    return `${get("year")}-${get("month")}-${get("day")}`;
}

function dateDifference(from, to) {
    return Math.round(
        (Date.parse(to + "T00:00:00Z") -
         Date.parse(from + "T00:00:00Z")) /
        86400000
    );
}

function calculateDuePayment(row, today = todayIST()) {
    const due = toPaise(row.total_due);
    const paid = toPaise(row.paid_amount ?? "0.00");

    if (paid > due) {
        throw new Error(
            "Collection exceeds installment amount"
        );
    }

    const balance = due - paid;
    const difference = dateDifference(row.due_date, today);

    if (!Number.isFinite(difference)) {
        throw new Error("Invalid installment date");
    }

    let dueStatus;

    if (balance === 0n) {
        dueStatus = "PAID";
    } else if (difference > 0) {
        dueStatus = "OVERDUE";
    } else if (difference === 0) {
        dueStatus = "DUE_TODAY";
    } else {
        dueStatus = "UPCOMING";
    }

    const paymentStatus =
        balance === 0n ? "PAID" :
        paid > 0n ? "PARTIAL" : "UNPAID";

    const overdueDays =
        balance > 0n ? Math.max(0, difference) : 0;

    let agingBucket = null;

    if (overdueDays > 90) agingBucket = "90+";
    else if (overdueDays > 60) agingBucket = "61-90";
    else if (overdueDays > 30) agingBucket = "31-60";
    else if (overdueDays > 7) agingBucket = "8-30";
    else if (overdueDays > 0) agingBucket = "1-7";

    return {
        ...row,
        total_due: money(due),
        paid_amount: money(paid),
        outstanding_amount: money(balance),
        due_status: dueStatus,
        payment_status: paymentStatus,
        overdue_days: overdueDays,
        aging_bucket: agingBucket
    };
}

module.exports = {
    todayIST,
    calculateDuePayment
};
