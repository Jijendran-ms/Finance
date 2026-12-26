
"use strict";

const { getTransactions } = require("./transactions");

const {
    getCollectionEfficiency
} = require("./collectionEfficiency");

function todayIST() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).format(new Date());
}

function validDate(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const date = new Date(value + "T00:00:00Z");

    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}

async function getReports(db, query = {}) {
    const today = todayIST();
    const from = query.from ?? today.slice(0, 7) + "-01";
    const to = query.to ?? today;

    if (!validDate(from) || !validDate(to) ||
        from > to || to > today) {
        const error = new Error("Invalid report date range.");
        error.status = 400;
        throw error;
    }

    const connection = await db.getConnection();
    let discard = false;

    try {
        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query("START TRANSACTION READ ONLY");

        const transactions = await getTransactions(connection, {
            from,
            to,
            limit: "1",
            offset: "0"
        });

        const [expenses] = await connection.execute(`
            SELECT
                ec.category_name,
                COUNT(*) AS expense_count,
                CAST(SUM(e.amount) AS CHAR) AS amount
            FROM expenses e
            JOIN expense_categories ec
                ON ec.id = e.category_id
            WHERE e.status = 'ACTIVE'
              AND e.expense_date BETWEEN ? AND ?
            GROUP BY ec.id, ec.category_name
            ORDER BY SUM(e.amount) DESC
        `, [from, to]);

        const [monthly] = await connection.execute(`
            SELECT
                report_month,
                CAST(SUM(collections) AS CHAR) AS collections,
                CAST(SUM(disbursements) AS CHAR) AS disbursements,
                CAST(SUM(expenses) AS CHAR) AS expenses,
                CAST(SUM(interest) AS CHAR) AS interest,
                CAST(SUM(fees) AS CHAR) AS processing_fees,
                CAST(SUM(collections - disbursements - expenses)
                    AS CHAR) AS net_cash_flow
            FROM (
                SELECT
                    DATE_FORMAT(receipt_date, '%Y-%m')
                        AS report_month,
                    amount_received AS collections,
                    0 AS disbursements,
                    0 AS expenses,
                    interest_received AS interest,
                    0 AS fees
                FROM loan_collections
                WHERE receipt_date BETWEEN ? AND ?

                UNION ALL

                SELECT
                    DATE_FORMAT(disbursement_date, '%Y-%m'),
                    0,
                    net_disbursement_amount,
                    0,
                    0,
                    processing_fee_amount
                FROM loan_disbursements
                WHERE disbursement_date BETWEEN ? AND ?

                UNION ALL

                SELECT
                    DATE_FORMAT(expense_date, '%Y-%m'),
                    0, 0, amount, 0, 0
                FROM expenses
                WHERE status = 'ACTIVE'
                  AND expense_date BETWEEN ? AND ?
            ) report_data
            GROUP BY report_month
            ORDER BY report_month
        `, [from, to, from, to, from, to]);

        const [income] = await connection.execute(`
            SELECT CAST(
                CAST(? AS DECIMAL(30,2)) +
                CAST(? AS DECIMAL(30,2)) -
                CAST(? AS DECIMAL(30,2))
                AS CHAR
            ) AS net_operating_income
        `, [
            transactions.summary.interest_received,
            transactions.summary.processing_fee,
            transactions.summary.total_expenses
        ]);

        const collectionEfficiency =
            await getCollectionEfficiency(
                connection,
                from,
                to
            );

        await connection.commit();

        return {
            from,
            to,
            summary: {
                ...transactions.summary,
                ...income[0]
            },
            collection_efficiency: collectionEfficiency,
            expense_categories: expenses,
            monthly
        };

    } catch (error) {
        try {
            await connection.rollback();
        } catch {
            discard = true;
        }
        throw error;
    } finally {
        if (discard) connection.destroy();
        else connection.release();
    }
}

module.exports = { getReports, todayIST };
