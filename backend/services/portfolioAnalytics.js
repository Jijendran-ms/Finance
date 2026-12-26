"use strict";

const portfolioSQL = `
WITH disbursed AS (
    SELECT
        loan_id,
        SUM(approved_amount) AS principal,
        COUNT(*) AS disbursement_count
    FROM loan_disbursements
    GROUP BY loan_id
),
scheduled AS (
    SELECT
        loan_id,
        COUNT(*) AS schedule_count,
        SUM(principal_amount) AS scheduled_principal,
        SUM(total_interest) AS scheduled_interest
    FROM loan_repayment_schedules
    GROUP BY loan_id
),
collected AS (
    SELECT
        s.loan_id,
        SUM(c.principal_received) AS principal_received,
        SUM(c.interest_received) AS interest_received
    FROM loan_collections c
    JOIN loan_repayment_installments i
        ON i.id = c.installment_id
    JOIN loan_repayment_schedules s
        ON s.id = i.schedule_id
    GROUP BY s.loan_id
),
portfolio AS (
    SELECT
        d.loan_id,
        d.principal AS disbursed_principal,
        COALESCE(c.principal_received, 0)
            AS recovered_principal,
        d.principal -
            COALESCE(c.principal_received, 0)
            AS outstanding_principal,
        s.scheduled_interest,
        COALESCE(c.interest_received, 0)
            AS recovered_interest,
        CASE
            WHEN s.schedule_count = 1
            THEN s.scheduled_interest -
                COALESCE(c.interest_received, 0)
            ELSE NULL
        END AS outstanding_interest,
        CASE
            WHEN d.disbursement_count <> 1
                OR COALESCE(s.schedule_count, 0) > 1
                OR COALESCE(c.principal_received, 0) < 0
                OR COALESCE(c.principal_received, 0)
                    > d.principal
                OR COALESCE(c.interest_received, 0) < 0
                OR (
                    s.schedule_count = 1
                    AND (
                        s.scheduled_principal <> d.principal
                        OR COALESCE(c.interest_received, 0)
                            > s.scheduled_interest
                    )
                )
            THEN 'REVIEW_REQUIRED'
            WHEN s.schedule_count IS NULL
            THEN 'SCHEDULE_PENDING'
            ELSE 'SCHEDULE_GENERATED'
        END AS schedule_status
    FROM disbursed d
    LEFT JOIN scheduled s
        ON s.loan_id = d.loan_id
    LEFT JOIN collected c
        ON c.loan_id = d.loan_id
)
`;

const PORTFOLIO_STATUSES = new Set([
    "ALL",
    "SCHEDULE_GENERATED",
    "SCHEDULE_PENDING",
    "REVIEW_REQUIRED"
]);

function badRequest(message) {
    const error = new Error(message);
    error.status = 400;
    return error;
}

function normalizePortfolioQuery(query = {}) {
    const limit = Number(query.limit ?? 25);
    const offset = Number(query.offset ?? 0);
    const status = String(query.status ?? "ALL");
    const search = String(query.search ?? "").trim();
    const mode = String(query.mode ?? "PAGE");

    if (![10, 25, 50, 100].includes(limit)) {
        throw badRequest("Invalid portfolio page size.");
    }

    if (!Number.isSafeInteger(offset) || offset < 0) {
        throw badRequest("Invalid portfolio offset.");
    }

    if (!PORTFOLIO_STATUSES.has(status)) {
        throw badRequest("Invalid schedule status.");
    }

    if (search && !/^[0-9]{1,20}$/.test(search)) {
        throw badRequest("Search must contain a valid numeric loan ID.");
    }

    if (!["PAGE", "EXPORT"].includes(mode)) {
        throw badRequest("Invalid portfolio retrieval mode.");
    }

    if (
        mode === "EXPORT" &&
        (search || status !== "ALL" || offset !== 0)
    ) {
        throw badRequest("Export requires the complete portfolio.");
    }

    return { limit, offset, status, search, mode };
}

async function getPortfolioAnalytics(db, query = {}) {
    const options = normalizePortfolioQuery(query);

    const connection = await db.getConnection();
    let discard = false;

    try {
        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION READ ONLY"
        );

        const [summaryRows] = await connection.query(
            portfolioSQL + `
            SELECT
                COUNT(*) AS total_disbursed_loans,

                CAST(COALESCE(SUM(
                    disbursed_principal
                ), 0) AS CHAR) AS disbursed_principal,

                CAST(COALESCE(SUM(
                    recovered_principal
                ), 0) AS CHAR) AS recovered_principal,

                CAST(COALESCE(SUM(
                    outstanding_principal
                ), 0) AS CHAR) AS outstanding_principal,

                CAST(COALESCE(SUM(
                    CASE
                        WHEN schedule_status =
                            'SCHEDULE_GENERATED'
                        THEN outstanding_interest
                        ELSE 0
                    END
                ), 0) AS CHAR)
                    AS known_outstanding_interest,

                CAST(COALESCE(SUM(
                    recovered_interest
                ), 0) AS CHAR) AS recovered_interest,

                CAST(ROUND(
                    SUM(recovered_principal) * 100 /
                    NULLIF(SUM(disbursed_principal), 0),
                    2
                ) AS CHAR) AS principal_recovery_rate,

                COALESCE(SUM(
                    schedule_status = 'SCHEDULE_PENDING'
                ), 0) AS schedule_pending,

                COALESCE(SUM(
                    schedule_status = 'REVIEW_REQUIRED'
                ), 0) AS review_required

            FROM portfolio
        `);

        const conditions = [];
        const params = [];

        if (options.status !== "ALL") {
            conditions.push("schedule_status = ?");
            params.push(options.status);
        }

        if (options.search) {
            conditions.push("CAST(loan_id AS CHAR) LIKE ?");
            params.push(`%${options.search}%`);
        }

        const whereSQL = conditions.length
            ? " WHERE " + conditions.join(" AND ")
            : "";

        const [countRows] = await connection.query(
            portfolioSQL +
            " SELECT COUNT(*) AS total FROM portfolio " +
            whereSQL,
            params
        );

        const total = Number(countRows[0].total);

        const exportLimit = 10000;

        if (options.mode === "EXPORT" && total > exportLimit) {
            throw badRequest(
                "Portfolio exceeds the safe export limit of 10,000 loans."
            );
        }

        const pageSQL = options.mode === "EXPORT"
            ? ""
            : " LIMIT ? OFFSET ?";

        const detailParams = options.mode === "EXPORT"
            ? params
            : [...params, options.limit, options.offset];

        const [loans] = await connection.query(
            portfolioSQL + `
            SELECT
                loan_id,
                CAST(disbursed_principal AS CHAR)
                    AS disbursed_principal,
                CAST(recovered_principal AS CHAR)
                    AS recovered_principal,
                CAST(outstanding_principal AS CHAR)
                    AS outstanding_principal,
                CAST(outstanding_interest AS CHAR)
                    AS outstanding_interest,
                schedule_status
            FROM portfolio
            ${whereSQL}
            ORDER BY loan_id DESC
            ${pageSQL}
        `, detailParams);

        await connection.commit();

        return {
            summary: summaryRows[0],
            loans,
            total,
            limit: options.mode === "EXPORT"
                ? loans.length
                : options.limit,
            offset: options.offset,
            mode: options.mode,
            detail_limit: options.mode === "EXPORT"
                ? loans.length
                : options.limit,
            has_more: options.mode === "PAGE" &&
                options.offset + loans.length < total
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

module.exports = { getPortfolioAnalytics };
