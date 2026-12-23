const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();
router.use(requireAuth, requirePermission("dashboard", "view"));

router.get("/", async (_req, res) => {
    try {
        const [[customerSummary]] = await db.execute(
            "SELECT COUNT(*) AS total FROM customers"
        );
        const [[loanSummary]] = await db.execute(
            `SELECT COUNT(*) AS total,
                    COALESCE(SUM(principal_amount), 0) AS principal,
                    COALESCE(SUM(l.status = 'ACTIVE'), 0) AS active,
                    COALESCE(SUM(l.status = 'PENDING' AND a.loan_id IS NULL), 0) AS pending,
                    COALESCE(SUM(l.status = 'PENDING' AND a.decision = 'APPROVED'), 0) AS approved_pending,
                    COALESCE(SUM(a.decision = 'REJECTED'), 0) AS rejected
             FROM loans l LEFT JOIN loan_approval_decisions a ON a.loan_id = l.id`
        );
        const [products] = await db.execute(
            `SELECT product, COUNT(*) AS loan_count,
                    COALESCE(SUM(principal_amount), 0) AS principal
             FROM loans GROUP BY product`
        );
        res.json({
            customers: Number(customerSummary.total),
            loans: Number(loanSummary.total),
            principal: Number(loanSummary.principal),
            activeLoans: Number(loanSummary.active),
            pendingLoans: Number(loanSummary.pending),
            approvedPendingLoans: Number(loanSummary.approved_pending),
            rejectedLoans: Number(loanSummary.rejected),
            products: products.map(row => ({
                product: row.product,
                loanCount: Number(row.loan_count),
                principal: Number(row.principal)
            }))
        });
    } catch (error) {
        console.error("Dashboard summary error:", error.code);
        const message = error.code === "ER_NO_SUCH_TABLE"
            ? "Dashboard data tables are missing. Apply the customers and loans migrations."
            : "Could not load dashboard summary.";
        res.status(503).json({ message });
    }
});

module.exports = router;
