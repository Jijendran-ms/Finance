"use strict";

async function getCollectionEfficiency(db, from, to) {
    const [rows] = await db.execute(`
        WITH selected_installments AS (
            SELECT
                i.id,
                i.due_date,
                i.principal_due,
                i.interest_due,
                i.total_due,
                l.status AS loan_status
            FROM loan_repayment_installments i
            JOIN loan_repayment_schedules s
                ON s.id = i.schedule_id
            JOIN loans l
                ON l.id = s.loan_id
            WHERE i.due_date BETWEEN ? AND ?
        ),
        receipt_totals AS (
            SELECT
                c.installment_id,

                SUM(c.amount_received) AS recovered,

                SUM(c.principal_received) AS principal_paid,

                SUM(c.interest_received) AS interest_paid,

                SUM(
                    CASE
                        WHEN c.receipt_date < i.due_date
                        THEN c.amount_received
                        ELSE 0
                    END
                ) AS early_collection,

                SUM(
                    CASE
                        WHEN c.receipt_date = i.due_date
                        THEN c.amount_received
                        ELSE 0
                    END
                ) AS on_time_collection,

                SUM(
                    CASE
                        WHEN c.receipt_date > i.due_date
                        THEN c.amount_received
                        ELSE 0
                    END
                ) AS late_collection,

                SUM(
                    CASE
                        WHEN c.amount_received <= 0
                          OR c.principal_received < 0
                          OR c.interest_received < 0
                          OR c.amount_received <>
                             c.principal_received +
                             c.interest_received
                        THEN 1
                        ELSE 0
                    END
                ) AS invalid_receipts

            FROM loan_collections c

            JOIN selected_installments i
                ON i.id = c.installment_id

            WHERE c.receipt_date <= ?

            GROUP BY c.installment_id
        ),
        balances AS (
            SELECT
                i.*,

                COALESCE(r.recovered, 0)
                    AS recovered,

                COALESCE(r.early_collection, 0)
                    AS early_collection,

                COALESCE(r.on_time_collection, 0)
                    AS on_time_collection,

                COALESCE(r.late_collection, 0)
                    AS late_collection,

                CASE
                    WHEN i.total_due <= 0
                      OR i.principal_due < 0
                      OR i.interest_due < 0
                      OR i.total_due <>
                         i.principal_due + i.interest_due
                      OR COALESCE(r.recovered, 0) >
                         i.total_due
                      OR COALESCE(r.principal_paid, 0) >
                         i.principal_due
                      OR COALESCE(r.interest_paid, 0) >
                         i.interest_due
                      OR COALESCE(r.invalid_receipts, 0) > 0
                    THEN 1

                    ELSE 0
                END AS review_required

            FROM selected_installments i

            LEFT JOIN receipt_totals r
                ON r.installment_id = i.id
        )
        SELECT
            COUNT(*) AS installment_count,

            COALESCE(
                SUM(review_required), 0
            ) AS review_required,

            COALESCE(SUM(
                CASE
                    WHEN review_required = 0
                     AND recovered = total_due
                    THEN 1 ELSE 0
                END
            ), 0) AS fully_paid_count,

            COALESCE(SUM(
                CASE
                    WHEN review_required = 0
                     AND recovered > 0
                     AND recovered < total_due
                    THEN 1 ELSE 0
                END
            ), 0) AS partial_paid_count,

            COALESCE(SUM(
                CASE
                    WHEN review_required = 0
                     AND recovered = 0
                    THEN 1 ELSE 0
                END
            ), 0) AS unpaid_count,

            CAST(
                COALESCE(SUM(total_due), 0)
                AS CHAR
            ) AS scheduled_due,

            CAST(
                COALESCE(SUM(recovered), 0)
                AS CHAR
            ) AS amount_recovered,

            CAST(
                COALESCE(SUM(total_due - recovered), 0)
                AS CHAR
            ) AS pending_collection,

            CAST(
                COALESCE(SUM(early_collection), 0)
                AS CHAR
            ) AS early_collection,

            CAST(
                COALESCE(SUM(on_time_collection), 0)
                AS CHAR
            ) AS on_time_collection,

            CAST(
                COALESCE(SUM(late_collection), 0)
                AS CHAR
            ) AS late_collection,

            CAST(
                ROUND(
                    SUM(recovered) * 100 /
                    NULLIF(SUM(total_due), 0),
                    2
                ) AS CHAR
            ) AS collection_efficiency

        FROM balances
    `, [from, to, to]);

    const result = rows[0];

    const reviewRequired =
        Number(result.review_required);

    const available = reviewRequired === 0;

    return {
        from,
        to,
        available,

        installment_count:
            Number(result.installment_count),

        review_required: reviewRequired,

        fully_paid_count: available
            ? Number(result.fully_paid_count)
            : null,

        partial_paid_count: available
            ? Number(result.partial_paid_count)
            : null,

        unpaid_count: available
            ? Number(result.unpaid_count)
            : null,

        scheduled_due: available
            ? result.scheduled_due : null,

        amount_recovered: available
            ? result.amount_recovered : null,

        pending_collection: available
            ? result.pending_collection : null,

        early_collection: available
            ? result.early_collection : null,

        on_time_collection: available
            ? result.on_time_collection : null,

        late_collection: available
            ? result.late_collection : null,

        collection_efficiency: available
            ? result.collection_efficiency : null
    };
}

module.exports = {
    getCollectionEfficiency
};
