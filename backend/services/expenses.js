
"use strict";

const { createHash } = require("node:crypto");

const PAYMENT_MODES = [
    "CASH",
    "UPI",
    "BANK_TRANSFER",
    "CHEQUE",
    "OTHER"
];

function fail(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

function validDate(value) {
    if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) return false;

    const date = new Date(value + "T00:00:00Z");

    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value &&
        value >= "1000-01-01";
}

function expenseCode(id) {
    return "EXP-" + String(id).padStart(6, "0");
}

function hash(value) {
    return createHash("sha256")
        .update(value)
        .digest("hex");
}

function validateExpense(body = {}) {
    const categoryId = Number(body.category_id);

    if (
        !Number.isSafeInteger(categoryId) ||
        categoryId < 1 ||
        categoryId > 4294967295
    ) {
        fail("Select a valid expense category.");
    }

    if (!validDate(body.expense_date)) {
        fail("Select a valid expense date.");
    }

    const rawAmount = String(body.amount ?? "");

    if (
        !/^\d{1,13}(\.\d{1,2})?$/.test(rawAmount)
    ) {
        fail("Enter a valid expense amount.");
    }

    const [whole, fraction = ""] =
        rawAmount.split(".");

    const cents =
        BigInt(whole) * 100n +
        BigInt(fraction.padEnd(2, "0"));

    if (cents <= 0n) {
        fail("Expense amount must be greater than zero.");
    }

    const amount =
        String(cents / 100n) + "." +
        String(cents % 100n).padStart(2, "0");

    if (!PAYMENT_MODES.includes(body.payment_mode)) {
        fail("Select a valid payment mode.");
    }

    const description =
        typeof body.description === "string"
            ? body.description.trim()
            : "";

    if (!description || description.length > 500) {
        fail("Enter a description within 500 characters.");
    }

    const reference = body.transaction_reference ?? "";

    if (
        typeof reference !== "string" ||
        reference.length > 150
    ) {
        fail("Invalid transaction reference.");
    }

    if (
        typeof body.request_key !== "string" ||
        !/^[a-zA-Z0-9_-]{16,128}$/.test(body.request_key)
    ) {
        fail("Invalid expense request key.");
    }

    return {
        category_id: categoryId,
        expense_date: body.expense_date,
        amount,
        payment_mode: body.payment_mode,
        transaction_reference: reference.trim() || null,
        description,
        request_key: hash(body.request_key)
    };
}

async function getCategories(db) {
    const [rows] = await db.execute(`
        SELECT id, category_name, status
        FROM expense_categories
        WHERE status = 'ACTIVE'
        ORDER BY category_name
    `);

    return rows;
}

async function getExpenses(db, query = {}) {
    const conditions = [];
    const params = [];

    const status = query.status ?? "ALL";
    const search = query.search ?? "";
    const from = query.from ?? "";
    const to = query.to ?? "";

    if (!["ALL", "ACTIVE", "CANCELLED"].includes(status)) {
        fail("Invalid expense status.");
    }

    if (typeof search !== "string" || search.length > 150) {
        fail("Invalid search value.");
    }

    if (from && !validDate(from)) {
        fail("Invalid from date.");
    }

    if (to && !validDate(to)) {
        fail("Invalid to date.");
    }

    if (from && to && from > to) {
        fail("From date cannot exceed to date.");
    }

    const rawLimit = query.limit ?? "25";
    const rawOffset = query.offset ?? "0";

    if (
        typeof rawLimit !== "string" ||
        !/^\d{1,3}$/.test(rawLimit) ||
        typeof rawOffset !== "string" ||
        !/^\d{1,9}$/.test(rawOffset)
    ) {
        fail("Invalid pagination.");
    }

    const limit = Number(rawLimit);
    const offset = Number(rawOffset);

    if (limit < 1 || limit > 100) {
        fail("Invalid page size.");
    }

    if (status !== "ALL") {
        conditions.push("e.status = ?");
        params.push(status);
    }

    if (from) {
        conditions.push("e.expense_date >= ?");
        params.push(from);
    }

    if (to) {
        conditions.push("e.expense_date <= ?");
        params.push(to);
    }

    if (search.trim()) {
        const term = "%" + search.trim() + "%";

        conditions.push(`(
            c.category_name LIKE ?
            OR e.description LIKE ?
            OR e.transaction_reference LIKE ?
            OR CONCAT(
                'EXP-',
                LPAD(e.id, GREATEST(6, LENGTH(e.id)), '0')
            ) LIKE ?
        )`);

        params.push(term, term, term, term);
    }

    const where = conditions.length
        ? " WHERE " + conditions.join(" AND ")
        : "";

    const source = `
        FROM expenses e
        INNER JOIN expense_categories c
            ON c.id = e.category_id
        ${where}
    `;

    const [summaryRows] = await db.execute(`
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(
                CASE WHEN e.status = 'ACTIVE'
                THEN 1 ELSE 0 END
            ), 0) AS active_count,
            COALESCE(SUM(
                CASE WHEN e.status = 'CANCELLED'
                THEN 1 ELSE 0 END
            ), 0) AS cancelled_count,
            CAST(COALESCE(SUM(
                CASE WHEN e.status = 'ACTIVE'
                THEN e.amount ELSE 0 END
            ), 0) AS CHAR) AS total_expenses,
            CAST(COALESCE(SUM(
                CASE WHEN e.status = 'ACTIVE'
                    AND e.payment_mode = 'CASH'
                THEN e.amount ELSE 0 END
            ), 0) AS CHAR) AS cash_expenses,
            CAST(COALESCE(SUM(
                CASE WHEN e.status = 'ACTIVE'
                    AND e.payment_mode <> 'CASH'
                THEN e.amount ELSE 0 END
            ), 0) AS CHAR) AS non_cash_expenses
        ${source}
    `, params);

    const [rows] = await db.execute(`
        SELECT
            CAST(e.id AS CHAR) AS id,
            e.category_id,
            c.category_name,
            DATE_FORMAT(
                e.expense_date, '%Y-%m-%d'
            ) AS expense_date,
            CAST(e.amount AS CHAR) AS amount,
            e.payment_mode,
            e.transaction_reference,
            e.description,
            e.recorded_by_name,
            e.status,
            e.cancelled_at,
            e.cancelled_by,
            e.cancellation_reason,
            e.created_at
        ${source}
        ORDER BY e.expense_date DESC, e.id DESC
        LIMIT ? OFFSET ?
    `, [...params, limit, offset]);

    return {
        summary: summaryRows[0],
        items: rows.map(row => ({
            ...row,
            expense_code: expenseCode(row.id)
        })),
        total: Number(summaryRows[0].total),
        limit,
        offset
    };
}

async function createExpense(db, body, user) {
    const expense = validateExpense(body);

    const { request_key, ...payload } = expense;

    const requestHash = hash(JSON.stringify(payload));

    const [existing] = await db.execute(`
        SELECT CAST(id AS CHAR) AS id, request_hash
        FROM expenses
        WHERE recorded_by = ?
            AND request_key = ?
        FOR UPDATE
    `, [user.id, request_key]);

    if (existing.length) {
        if (existing[0].request_hash !== requestHash) {
            fail("Request key already used for different data.", 409);
        }

        return {
            id: existing[0].id,
            expense_code: expenseCode(existing[0].id),
            duplicate: true
        };
    }

    const [categories] = await db.execute(`
        SELECT id
        FROM expense_categories
        WHERE id = ? AND status = 'ACTIVE'
        FOR UPDATE
    `, [expense.category_id]);

    if (!categories.length) {
        fail("Expense category is unavailable.");
    }

    await db.execute(`
        INSERT INTO expenses (
            category_id,
            expense_date,
            amount,
            payment_mode,
            transaction_reference,
            description,
            request_key,
            request_hash,
            recorded_by,
            recorded_by_name
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
        expense.category_id,
        expense.expense_date,
        expense.amount,
        expense.payment_mode,
        expense.transaction_reference,
        expense.description,
        request_key,
        requestHash,
        user.id,
        user.full_name || user.username
    ]);

    const [ids] = await db.query(
        "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
    );

    return {
        id: ids[0].id,
        expense_code: expenseCode(ids[0].id),
        duplicate: false
    };
}

async function cancelExpense(db, id, reason, user) {
    if (
        typeof id !== "string" ||
        !/^[1-9]\d{0,19}$/.test(id) ||
        BigInt(id) > 18446744073709551615n
    ) {
        fail("Invalid expense ID.");
    }

    if (
        typeof reason !== "string" ||
        !reason.trim() ||
        reason.trim().length > 500
    ) {
        fail("Enter a valid cancellation reason.");
    }

    const [rows] = await db.execute(`
        SELECT status
        FROM expenses
        WHERE id = ?
        FOR UPDATE
    `, [id]);

    if (!rows.length) {
        fail("Expense not found.", 404);
    }

    if (rows[0].status === "CANCELLED") {
        fail("Expense already cancelled.", 409);
    }

    await db.execute(`
        UPDATE expenses
        SET
            status = 'CANCELLED',
            cancelled_at = NOW(),
            cancelled_by = ?,
            cancellation_reason = ?
        WHERE id = ?
    `, [user.id, reason.trim(), id]);

    return {
        message: "Expense cancelled successfully.",
        expense_code: expenseCode(id)
    };
}

module.exports = {
    getCategories,
    getExpenses,
    createExpense,
    cancelExpense
};
