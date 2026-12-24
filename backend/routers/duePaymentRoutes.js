
"use strict";

const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");

const {
    todayIST,
    calculateDuePayment
} = require("../services/duePayments");

const router = express.Router();

router.use(requireAuth, (req, res, next) => {
    res.set("Cache-Control", "no-store");

    if (req.user?.role !== "ADMIN") {
        return res.status(403).json({
            code: "ADMIN_REQUIRED",
            message: "Administrator access required."
        });
    }

    next();
});

const baseSql = `
    WITH collection_totals AS (
        SELECT
            installment_id,
            SUM(amount_received) AS paid_amount,
            SUM(principal_received) AS principal_paid,
            SUM(interest_received) AS interest_paid
        FROM loan_collections
        GROUP BY installment_id
    ),
    installment_balances AS (
        SELECT
            CAST(i.id AS CHAR) AS installment_id,
            s.loan_id,
            l.record_code,
            l.product,
            l.status AS loan_status,
            cu.full_name AS customer_name,
            CONCAT('SMC', LPAD(cu.id, 5, '0'))
                AS customer_code,
            i.installment_no,
            i.due_date,
            i.total_due,
            COALESCE(c.paid_amount, 0) AS paid_amount,
            i.total_due -
                COALESCE(c.paid_amount, 0)
                AS outstanding_amount,
            CASE
                WHEN COALESCE(c.paid_amount, 0) > i.total_due
                  OR COALESCE(c.principal_paid, 0) > i.principal_due
                  OR COALESCE(c.interest_paid, 0) > i.interest_due
                  OR COALESCE(c.paid_amount, 0) <>
                     COALESCE(c.principal_paid, 0) +
                     COALESCE(c.interest_paid, 0)
                THEN 'REVIEW_REQUIRED'
                WHEN COALESCE(c.paid_amount, 0) = i.total_due
                THEN 'PAID'
                WHEN l.status <> 'ACTIVE'
                THEN 'REVIEW_REQUIRED'
                WHEN i.due_date < ?
                THEN 'OVERDUE'
                WHEN i.due_date = ?
                THEN 'DUE_TODAY'
                ELSE 'UPCOMING'
            END AS due_status
        FROM loan_repayment_installments i
        JOIN loan_repayment_schedules s
            ON s.id = i.schedule_id
        JOIN loans l
            ON l.id = s.loan_id
        JOIN customers cu
            ON cu.id = l.customer_id
        LEFT JOIN collection_totals c
            ON c.installment_id = i.id
    )
`;

function validDate(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(value + "T00:00:00Z");

    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}

router.get("/", async (req, res) => {
    let connection;
    let transaction = false;
    let discard = false;

    try {
        const today = todayIST();

        const {
            status = "ALL",
            search = "",
            from = "",
            to = "",
            limit = "25",
            offset = "0"
        } = req.query;

        const allowed = [
            "ALL",
            "DUE_TODAY",
            "UPCOMING",
            "OVERDUE",
            "PAID",
            "PARTIAL",
            "REVIEW_REQUIRED"
        ];

        if (!allowed.includes(status) ||
            typeof search !== "string" ||
            search.length > 100 ||
            typeof limit !== "string" ||
            !/^\d{1,2}$/.test(limit) ||
            Number(limit) < 1 ||
            Number(limit) > 50 ||
            typeof offset !== "string" ||
            !/^\d{1,9}$/.test(offset) ||
            (from !== "" && !validDate(from)) ||
            (to !== "" && !validDate(to)) ||
            (from && to && from > to)) {
            return res.status(400).json({
                message: "Invalid due payment filters."
            });
        }

        const conditions = [];
        const params = [today, today];

        if (status === "PARTIAL") {
            conditions.push(`
                paid_amount > 0
                AND outstanding_amount > 0
                AND due_status <> 'REVIEW_REQUIRED'
            `);
        } else if (status !== "ALL") {
            conditions.push("due_status = ?");
            params.push(status);
        }

        if (search.trim()) {
            const keyword = `%${search.trim()}%`;

            conditions.push(`(
                customer_name LIKE ?
                OR customer_code LIKE ?
                OR record_code LIKE ?
            )`);

            params.push(keyword, keyword, keyword);
        }

        if (from) {
            conditions.push("due_date >= ?");
            params.push(from);
        }

        if (to) {
            conditions.push("due_date <= ?");
            params.push(to);
        }

        const where = conditions.length
            ? " WHERE " + conditions.join(" AND ")
            : "";

        connection = await db.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.beginTransaction();
        transaction = true;

        const [counts] = await connection.execute(
            baseSql + `
                SELECT COUNT(*) AS total
                FROM installment_balances
            ` + where,
            params
        );

        const [rows] = await connection.execute(
            baseSql + `
                SELECT
                    installment_id,
                    loan_id,
                    record_code,
                    product,
                    loan_status,
                    customer_name,
                    customer_code,
                    installment_no,
                    DATE_FORMAT(due_date, '%Y-%m-%d')
                        AS due_date,
                    CAST(total_due AS CHAR) AS total_due,
                    CAST(paid_amount AS CHAR) AS paid_amount,
                    due_status
                FROM installment_balances
            ` + where + `
                ORDER BY
                    CASE due_status
                        WHEN 'REVIEW_REQUIRED' THEN 0
                        WHEN 'OVERDUE' THEN 1
                        WHEN 'DUE_TODAY' THEN 2
                        WHEN 'UPCOMING' THEN 3
                        ELSE 4
                    END,
                    due_date ASC,
                    loan_id ASC,
                    installment_no ASC
                LIMIT ? OFFSET ?
            `,
            [...params, Number(limit), Number(offset)]
        );

        const [summaryRows] = await connection.execute(
            baseSql + `
                SELECT
                    due_status,
                    COUNT(*) AS installment_count,
                    CAST(
                        COALESCE(SUM(outstanding_amount), 0)
                        AS CHAR
                    ) AS outstanding
                FROM installment_balances
                WHERE due_status <> 'REVIEW_REQUIRED'
                GROUP BY due_status
            `,
            [today, today]
        );

        const [aging] = await connection.execute(
            baseSql + `
                SELECT
                    CASE
                        WHEN DATEDIFF(?, due_date) <= 7
                            THEN '1-7'
                        WHEN DATEDIFF(?, due_date) <= 30
                            THEN '8-30'
                        WHEN DATEDIFF(?, due_date) <= 60
                            THEN '31-60'
                        WHEN DATEDIFF(?, due_date) <= 90
                            THEN '61-90'
                        ELSE '90+'
                    END AS bucket,
                    COUNT(*) AS installment_count,
                    CAST(SUM(outstanding_amount) AS CHAR)
                        AS outstanding
                FROM installment_balances
                WHERE due_status = 'OVERDUE'
                GROUP BY bucket
            `,
            [today, today, today, today, today, today]
        );

        const [collections] = await connection.execute(`
            SELECT
                COUNT(*) AS receipt_count,
                CAST(
                    COALESCE(SUM(amount_received), 0)
                    AS CHAR
                ) AS collected_today
            FROM loan_collections
            WHERE receipt_date = ?
        `, [today]);

        const [review] = await connection.execute(
            baseSql + `
                SELECT COUNT(*) AS total
                FROM installment_balances
                WHERE due_status = 'REVIEW_REQUIRED'
            `,
            [today, today]
        );

        const items = rows.map(row => {
            if (row.due_status === "REVIEW_REQUIRED") {
                return {
                    ...row,
                    outstanding_amount: null,
                    payment_status: "REVIEW_REQUIRED",
                    overdue_days: null,
                    aging_bucket: null
                };
            }

            return calculateDuePayment(row, today);
        });

        await connection.commit();
        transaction = false;

        return res.json({
            server_date: today,
            items,
            total: Number(counts[0].total),
            limit: Number(limit),
            offset: Number(offset),
            summary: summaryRows,
            aging,
            collections: collections[0],
            review_required: Number(review[0].total)
        });

    } catch (error) {
        if (transaction && connection) {
            try {
                await connection.rollback();
            } catch {
                discard = true;
            }
        }

        console.error(
            "Due payments error:",
            error.code || error.name
        );

        return res.status(500).json({
            code: "DUE_PAYMENTS_ERROR",
            message: "Unable to load due payments."
        });

    } finally {
        if (connection) {
            if (discard) connection.destroy();
            else connection.release();
        }
    }
});

module.exports = router;
