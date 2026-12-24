
export const DUE_STATUS_LABELS = {
    ALL: "All Payments",
    DUE_TODAY: "Due Today",
    UPCOMING: "Upcoming",
    OVERDUE: "Overdue",
    PARTIAL: "Partially Paid",
    PAID: "Paid",
    REVIEW_REQUIRED: "Review Required"
};

export const AGING_BUCKETS = [
    "1-7",
    "8-30",
    "31-60",
    "61-90",
    "90+"
];

export function formatMoney(value) {
    if (value === null || value === undefined) {
        return "—";
    }

    const match = String(value).match(
        /^(\d+)(?:\.(\d{1,2}))?$/
    );

    if (!match) return "—";

    const whole = BigInt(match[1]);

    return "₹" +
        whole.toLocaleString("en-IN") +
        "." +
        (match[2] || "").padEnd(2, "0");
}

export function formatDate(value) {
    if (!value) return "—";

    const parts = value.split("-");

    return parts.length === 3
        ? `${parts[2]}/${parts[1]}/${parts[0]}`
        : value;
}

export function summaryValue(summary, status) {
    return summary?.find(
        row => row.due_status === status
    ) || {
        installment_count: 0,
        outstanding: "0.00"
    };
}
