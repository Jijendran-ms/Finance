const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();
router.use(requireAuth);

const products = new Set([
    "Daily Interest",
    "Weekly Interest",
    "Monthly Interest",
    "Gold Loan",
    "Vehicle Loan",
    "Home Loan",
    "Personal Loan"
]);

function loanCode(id) {
    return `SML${String(id).padStart(6, "0")}`;
}

router.get("/gold", requirePermission("goldLoans", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT l.id, l.customer_id, l.product, l.principal_amount, l.notes,
                   l.status, l.created_at, c.full_name,
                   CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code
            FROM loans l
            INNER JOIN customers c ON c.id = l.customer_id
            WHERE l.product = 'Gold Loan'
            ORDER BY l.id DESC
        `);
        return res.json(rows.map(loan => ({ ...loan, loan_code: loanCode(loan.id) })));
    } catch (error) {
        console.error("Gold loan fetch error:", error.code);
        return res.status(500).json({ message: "Failed to load gold loans." });
    }
});

router.get("/", requirePermission("loans", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT l.id, l.customer_id, l.product, l.principal_amount, l.notes,
                   l.status, l.created_at, c.full_name,
                   CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code
            FROM loans l
            INNER JOIN customers c ON c.id = l.customer_id
            WHERE l.product <> 'Gold Loan'
            ORDER BY l.id DESC
        `);
        return res.json(rows.map(loan => ({
            ...loan,
            loan_code: loanCode(loan.id)
        })));
    } catch (error) {
        console.error("Loan fetch error:", error.code);
        if (error.code === "ER_NO_SUCH_TABLE") {
            return res.status(503).json({
                message: "Loan table is missing. Run backend/migrations/001_create_loans.sql against the sm_finance database using a MySQL administrator account. Opening the file alone does not apply it."
            });
        }
        return res.status(500).json({ message: "Failed to load loans." });
    }
});

async function createLoan(req, res) {
    const { customer_id, product, principal_amount, notes } = req.body || {};
    const amount = Number(principal_amount);

    if (!Number.isSafeInteger(Number(customer_id)) || Number(customer_id) < 1) {
        return res.status(400).json({ message: "Select a valid customer." });
    }
    if (typeof product !== "string" || !products.has(product)) {
        return res.status(400).json({ message: "Select a valid loan product." });
    }
    if (!Number.isFinite(amount) ||
        amount < 0.01 ||
        amount >= 1e13 ||
        Number(amount.toFixed(2)) >= 1e13 ||
        Number(amount.toFixed(2)) !== amount) {
        return res.status(400).json({ message: "Enter a valid principal amount." });
    }
    if (notes != null && (typeof notes !== "string" || notes.length > 2000)) {
        return res.status(400).json({ message: "Notes must be 2,000 characters or fewer." });
    }

    try {
        const [customers] = await db.execute(
            "SELECT id, status FROM customers WHERE id = ? LIMIT 1",
            [Number(customer_id)]
        );
        if (!customers.length) {
            return res.status(404).json({ message: "Customer not found. Refresh the customer list and try again." });
        }
        if (customers[0].status !== "ACTIVE") {
            return res.status(400).json({ message: "Loans can only be created for active customers." });
        }

        const [result] = await db.execute(
            `INSERT INTO loans (customer_id, product, principal_amount, notes)
             VALUES (?, ?, ?, ?)`,
            [Number(customer_id), product, amount.toFixed(2), notes?.trim() || null]
        );

        return res.status(201).json({
            message: "Loan created successfully and saved to the database.",
            id: result.insertId,
            loan_code: loanCode(result.insertId),
            status: "PENDING"
        });
    } catch (error) {
        console.error("Loan create error:", error.code);
        if (error.code === "ER_NO_SUCH_TABLE") {
            return res.status(503).json({
                message: "Loan table is missing. Run backend/migrations/001_create_loans.sql against the sm_finance database using a MySQL administrator account. Opening the file alone does not apply it."
            });
        }
        return res.status(500).json({ message: "Failed to save the loan. Check the database connection and try again." });
    }
}

router.post("/", requirePermission("loans", "edit"), (req, res) => {
    if (req.body?.product === "Gold Loan") {
        return res.status(403).json({
            message: "Use the dedicated Gold Loan module."
        });
    }
    return createLoan(req, res);
});
router.post("/gold", requirePermission("goldLoans", "edit"), (req, res) => {
    req.body = { ...(req.body || {}), product: "Gold Loan" };
    return createLoan(req, res);
});

router.delete("/gold/:id", requirePermission("goldLoans", "delete"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid loan ID." });
    try {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute("SELECT * FROM loans WHERE id = ? AND product = 'Gold Loan' FOR UPDATE", [id]);
            if (!rows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Gold loan not found." });
            }
            const loan = rows[0];
            await connection.execute("INSERT INTO trash_bin (entity_type, original_id, display_label, record_data, deleted_by) VALUES ('LOAN', ?, ?, ?, ?)", [id, `Gold loan ${loanCode(id)}`, JSON.stringify(loan), req.user?.id || null]);
            await connection.execute("DELETE FROM loans WHERE id = ?", [id]);
            await connection.commit();
        } finally {
            connection.release();
        }
        return res.json({ message: "Gold loan deleted successfully." });
    } catch (error) {
        console.error("Gold loan delete error:", error.code);
        if (error.code === "ER_ROW_IS_REFERENCED_2" || error.code === "ER_ROW_IS_REFERENCED") {
            return res.status(409).json({ message: "This loan has related records and cannot be deleted." });
        }
        return res.status(500).json({ message: "Failed to delete gold loan." });
    }
});

router.delete("/:id", requirePermission("loans", "delete"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ message: "Invalid loan ID." });
    }

    try {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute("SELECT * FROM loans WHERE id = ? AND product <> 'Gold Loan' FOR UPDATE", [id]);
            if (!rows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Loan not found." });
            }
            const loan = rows[0];
            await connection.execute("INSERT INTO trash_bin (entity_type, original_id, display_label, record_data, deleted_by) VALUES ('LOAN', ?, ?, ?, ?)", [id, `Loan ${loanCode(id)}`, JSON.stringify(loan), req.user?.id || null]);
            await connection.execute("DELETE FROM loans WHERE id = ?", [id]);
            await connection.commit();
        } finally {
            connection.release();
        }
        return res.json({ message: "Loan deleted successfully." });
    } catch (error) {
        console.error("Loan delete error:", error.code);
        if (error.code === "ER_ROW_IS_REFERENCED_2" || error.code === "ER_ROW_IS_REFERENCED") {
            return res.status(409).json({ message: "This loan has related records and cannot be deleted." });
        }
        return res.status(500).json({ message: "Failed to delete loan." });
    }
});

module.exports = router;
