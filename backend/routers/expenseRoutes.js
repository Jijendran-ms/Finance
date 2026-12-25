
"use strict";

const express = require("express");
const db = require("../config/db");

const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const {
    getCategories,
    getExpenses,
    createExpense,
    cancelExpense
} = require("../services/expenses");

const router = express.Router();

router.use(requireAuth);

router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

function handleError(res, error) {
    if ([400, 404, 409].includes(error.status)) {
        return res.status(error.status).json({
            message: error.message
        });
    }

    if (
        error.code === "ER_DUP_ENTRY" ||
        error.code === "ER_LOCK_DEADLOCK" ||
        error.code === "ER_LOCK_WAIT_TIMEOUT"
    ) {
        return res.status(409).json({
            message: "Request conflict. Retry using the same request key."
        });
    }

    console.error(
        "Expenses API error:",
        error.code || error.name
    );

    return res.status(500).json({
        message: "Unable to process expense request."
    });
}

async function withTransaction(readOnly, work) {
    let connection;
    let started = false;
    let discard = false;

    try {
        connection = await db.getConnection();

        if (readOnly) {
            await connection.query(
                "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
            );

            await connection.query(
                "START TRANSACTION READ ONLY"
            );
        } else {
            await connection.beginTransaction();
        }

        started = true;

        const result = await work(connection);

        await connection.commit();

        started = false;

        return result;

    } catch (error) {
        if (started && connection) {
            try {
                await connection.rollback();
            } catch {
                discard = true;
            }
        }

        throw error;

    } finally {
        if (connection) {
            if (discard) connection.destroy();
            else connection.release();
        }
    }
}

router.get(
    "/categories",
    requirePermission("expenses", "view"),
    async (_req, res) => {
        try {
            const categories = await getCategories(db);

            return res.json(categories);

        } catch (error) {
            return handleError(res, error);
        }
    }
);

router.get(
    "/",
    requirePermission("expenses", "view"),
    async (req, res) => {
        try {
            const result = await withTransaction(
                true,
                connection => getExpenses(
                    connection,
                    req.query
                )
            );

            return res.json(result);

        } catch (error) {
            return handleError(res, error);
        }
    }
);

router.post(
    "/",
    requirePermission("expenses", "view"),
    requirePermission("expenses", "edit"),
    async (req, res) => {
        try {
            const result = await withTransaction(
                false,
                connection => createExpense(
                    connection,
                    req.body || {},
                    req.user
                )
            );

            return res.status(
                result.duplicate ? 200 : 201
            ).json({
                message: result.duplicate
                    ? "Expense already recorded."
                    : "Expense recorded successfully.",
                ...result
            });

        } catch (error) {
            return handleError(res, error);
        }
    }
);

router.post(
    "/:id/cancel",
    requirePermission("expenses", "view"),
    requirePermission("expenses", "delete"),
    async (req, res) => {
        try {
            const result = await withTransaction(
                false,
                connection => cancelExpense(
                    connection,
                    req.params.id,
                    req.body?.reason,
                    req.user
                )
            );

            return res.json(result);

        } catch (error) {
            return handleError(res, error);
        }
    }
);

module.exports = router;
