"use strict";

const express = require("express");
const db = require("../config/db");

const {
    requireAuth
} = require("../auth/session");

const {
    getTransactions
} = require("../services/transactions");

const router = express.Router();

router.use(requireAuth, (req, res, next) => {
    res.set("Cache-Control", "no-store");

    if (req.user?.role !== "ADMIN") {
        return res.status(403).json({
            message: "Administrator access required."
        });
    }

    next();
});

router.get("/", async (req, res) => {
    let connection;
    let transaction = false;
    let discard = false;

    try {
        connection = await db.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION READ ONLY"
        );

        transaction = true;

        const result = await getTransactions(
            connection,
            req.query
        );

        await connection.commit();
        transaction = false;

        return res.json(result);

    } catch (error) {

        if (transaction && connection) {
            try {
                await connection.rollback();
            } catch {
                discard = true;
            }
        }

        if (error.status === 400) {
            return res.status(400).json({
                message: error.message
            });
        }

        console.error("Transactions error:", {
        code: error.code,
        errno: error.errno,
        sqlState: error.sqlState,
        message: error.sqlMessage || error.message
        });

        return res.status(500).json({
            message: "Unable to load transactions."
        });

    } finally {
        if (connection) {
            if (discard) connection.destroy();
            else connection.release();
        }
    }
});

module.exports = router;
