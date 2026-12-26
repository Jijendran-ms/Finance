"use strict";

const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { getReports } = require("../services/reports");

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
    try {
        const result = await getReports(db, req.query);
        return res.json(result);

    } catch (error) {
        if (error.status === 400) {
            return res.status(400).json({
                message: error.message
            });
        }

        console.error(
            "Reports error:",
            error.code || error.name,
            error.message
        );

        return res.status(500).json({
            code: "REPORTS_ERROR",
            message: "Unable to load financial reports."
        });
    }
});


const {
    getPortfolioAnalytics
} = require("../services/portfolioAnalytics");

router.get("/portfolio", async (req, res) => {
    try {
        const result = await getPortfolioAnalytics(db, req.query);
        return res.json(result);

    } catch (error) {
        if (error.status === 400) {
            return res.status(400).json({
                message: error.message
            });
        }

        console.error(
            "Portfolio analytics error:",
            error.code || error.name
        );

        return res.status(500).json({
            code: "PORTFOLIO_ANALYTICS_ERROR",
            message: "Unable to load portfolio analytics."
        });
    }
});

module.exports = router;
