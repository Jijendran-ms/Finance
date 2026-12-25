"use strict";

const transactionSql = `
    SELECT
        CONCAT('DIS-', d.id) AS transaction_id,
        'LOAN_DISBURSEMENT' AS transaction_type,
        'OUTFLOW' AS direction,
        DATE_FORMAT(
            d.disbursement_date, '%Y-%m-%d'
        ) AS transaction_date,
        l.id AS loan_id,
        CONVERT(l.record_code USING utf8mb4) COLLATE utf8mb4_unicode_ci AS record_code,
        CONVERT(cu.full_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS customer_name,
        CAST(d.net_disbursement_amount AS DECIMAL(30,2))
            AS amount,
        CAST(0 AS DECIMAL(30,2))
            AS principal_received,
        CAST(0 AS DECIMAL(30,2))
            AS interest_received,
        CAST(d.processing_fee_amount AS DECIMAL(30,2))
            AS processing_fee,
        CONVERT(d.payment_mode USING utf8mb4) COLLATE utf8mb4_unicode_ci AS payment_mode,
        CONVERT(d.transaction_reference USING utf8mb4) COLLATE utf8mb4_unicode_ci AS transaction_reference,
        CONVERT(d.disbursed_by_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS recorded_by
    FROM loan_disbursements d
    LEFT JOIN loans l ON l.id = d.loan_id
    LEFT JOIN customers cu ON cu.id = l.customer_id

    UNION ALL

    SELECT
        CONCAT('SMR', LPAD(
            CAST(c.id AS CHAR),
            GREATEST(8, LENGTH(CAST(c.id AS CHAR))),
            '0'
        )) AS transaction_id,
        'LOAN_COLLECTION' AS transaction_type,
        'INFLOW' AS direction,
        DATE_FORMAT(
            c.receipt_date, '%Y-%m-%d'
        ) AS transaction_date,
        l.id AS loan_id,
        CONVERT(l.record_code USING utf8mb4) COLLATE utf8mb4_unicode_ci AS record_code,
        CONVERT(cu.full_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS customer_name,
        CAST(c.amount_received AS DECIMAL(30,2))
            AS amount,
        CAST(c.principal_received AS DECIMAL(30,2))
            AS principal_received,
        CAST(c.interest_received AS DECIMAL(30,2))
            AS interest_received,
        CAST(0 AS DECIMAL(30,2))
            AS processing_fee,
        CONVERT(c.payment_mode USING utf8mb4) COLLATE utf8mb4_unicode_ci AS payment_mode,
        CONVERT(c.transaction_reference USING utf8mb4) COLLATE utf8mb4_unicode_ci AS transaction_reference,
        CONVERT(c.received_by_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS recorded_by
    FROM loan_collections c
    LEFT JOIN loan_repayment_installments i
        ON i.id = c.installment_id
    LEFT JOIN loan_repayment_schedules s
        ON s.id = i.schedule_id
    LEFT JOIN loans l ON l.id = s.loan_id
    LEFT JOIN customers cu ON cu.id = l.customer_id

    UNION ALL

    SELECT
        CONCAT('EXP-', LPAD(
            CAST(e.id AS CHAR),
            GREATEST(6, LENGTH(CAST(e.id AS CHAR))),
            '0'
        )) AS transaction_id,
        'EXPENSE' AS transaction_type,
        'OUTFLOW' AS direction,
        DATE_FORMAT(
            e.expense_date, '%Y-%m-%d'
        ) AS transaction_date,
        NULL AS loan_id,
        CAST(NULL AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci AS record_code,
        CONVERT(ec.category_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS customer_name,
        CAST(e.amount AS DECIMAL(30,2)) AS amount,
        CAST(0 AS DECIMAL(30,2)) AS principal_received,
        CAST(0 AS DECIMAL(30,2)) AS interest_received,
        CAST(0 AS DECIMAL(30,2)) AS processing_fee,
        CONVERT(e.payment_mode USING utf8mb4) COLLATE utf8mb4_unicode_ci AS payment_mode,
        CONVERT(e.transaction_reference USING utf8mb4) COLLATE utf8mb4_unicode_ci AS transaction_reference,
        CONVERT(e.recorded_by_name USING utf8mb4) COLLATE utf8mb4_unicode_ci AS recorded_by
    FROM expenses e
    LEFT JOIN expense_categories ec
        ON ec.id = e.category_id
    WHERE e.status = 'ACTIVE'
`;

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    throw error;
}

function validDate(value) {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) return false;

    const date = new Date(value + "T00:00:00Z");

    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}

function buildFilters(query = {}) {
    const conditions = [];
    const params = [];

    const direction = query.direction ?? "ALL";
    const search = query.search ?? "";
    const from = query.from ?? "";
    const to = query.to ?? "";

    if (!["ALL", "INFLOW", "OUTFLOW", "LOAN_DISBURSEMENT", "EXPENSE"].includes(direction)) {
        badRequest("Invalid transaction direction.");
    }

    if (typeof search !== "string" || search.length > 150) {
        badRequest("Invalid search value.");
    }

    if (from !== "" && !validDate(from)) {
        badRequest("Invalid from date.");
    }

    if (to !== "" && !validDate(to)) {
        badRequest("Invalid to date.");
    }

    if (from && to && from > to) {
        badRequest("From date cannot exceed to date.");
    }

    if (["LOAN_DISBURSEMENT", "EXPENSE"].includes(direction)) {
        conditions.push("transaction_type = ?");
        params.push(direction);
    } else if (direction !== "ALL") {
        conditions.push("direction = ?");
        params.push(direction);
    }

    if (from) {
        conditions.push("transaction_date >= ?");
        params.push(from);
    }

    if (to) {
        conditions.push("transaction_date <= ?");
        params.push(to);
    }

    if (search.trim()) {
        const term = "%" + search.trim() + "%";

        conditions.push(`(
            transaction_id LIKE ?
            OR record_code LIKE ?
            OR customer_name LIKE ?
            OR transaction_reference LIKE ?
        )`);

        params.push(term, term, term, term);
    }

    return {
        where: conditions.length
            ? " WHERE " + conditions.join(" AND ")
            : "",
        params
    };
}

function pagination(query = {}) {
    const limit = query.limit ?? "25";
    const offset = query.offset ?? "0";

    if (
        typeof limit !== "string" ||
        !/^\d{1,3}$/.test(limit) ||
        Number(limit) < 1 ||
        Number(limit) > 100 ||
        typeof offset !== "string" ||
        !/^\d{1,9}$/.test(offset)
    ) {
        badRequest("Invalid pagination.");
    }

    return {
        limit: Number(limit),
        offset: Number(offset)
    };
}

async function getTransactions(db, query) {
    const { where, params } = buildFilters(query);
    const { limit, offset } = pagination(query);

    const source = ` FROM (${transactionSql}) t ${where}`;

    const [summaryRows] = await db.execute(`
        SELECT
            COUNT(*) AS total,
            CAST(COALESCE(SUM(
                CASE WHEN direction = 'INFLOW'
                THEN amount ELSE 0 END
            ), 0) AS CHAR) AS total_inflow,

            CAST(COALESCE(SUM(
                CASE WHEN direction = 'OUTFLOW'
                THEN amount ELSE 0 END
            ), 0) AS CHAR) AS total_outflow,

            CAST(COALESCE(SUM(
                CASE WHEN transaction_type = 'EXPENSE'
                THEN amount ELSE 0 END
            ), 0) AS CHAR) AS total_expenses,

            CAST(COALESCE(SUM(
                CASE WHEN transaction_type = 'LOAN_DISBURSEMENT'
                THEN amount ELSE 0 END
            ), 0) AS CHAR) AS total_disbursements,

            CAST(COALESCE(SUM(principal_received), 0)
                AS CHAR) AS principal_received,

            CAST(COALESCE(SUM(interest_received), 0)
                AS CHAR) AS interest_received,

            CAST(COALESCE(SUM(processing_fee), 0)
                AS CHAR) AS processing_fee,

            CAST(COALESCE(SUM(
                CASE WHEN direction = 'INFLOW'
                THEN amount ELSE -amount END
            ), 0) AS CHAR) AS net_cash_flow
        ${source}
    `, params);

    const [items] = await db.execute(`
        SELECT
            transaction_id,
            transaction_type,
            direction,
            transaction_date,
            loan_id,
            record_code,
            customer_name,
            CAST(amount AS CHAR) AS amount,
            CAST(principal_received AS CHAR)
                AS principal_received,
            CAST(interest_received AS CHAR)
                AS interest_received,
            CAST(processing_fee AS CHAR)
                AS processing_fee,
            payment_mode,
            transaction_reference,
            recorded_by
        ${source}
        ORDER BY transaction_date DESC,
                 transaction_id DESC
        LIMIT ? OFFSET ?
    `, [...params, limit, offset]);

    return {
        summary: summaryRows[0],
        items,
        total: Number(summaryRows[0].total),
        limit,
        offset
    };
}

module.exports = {
    buildFilters,
    pagination,
    getTransactions
};
