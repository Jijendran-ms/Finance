const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requireModule, requireAnyModule } = require("../auth/modules");

const router = express.Router();

router.use(requireAuth);

function customerCode(id) {
    return `SMC${String(id).padStart(6, "0")}`;
}

// Get all customers
router.get("/active-for-loans", requireAnyModule("loans", "goldLoans"), async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT id, full_name, CONCAT('SMC', LPAD(id, 6, '0')) AS customer_code
             FROM customers WHERE status = 'ACTIVE' ORDER BY full_name`
        );
        res.json(rows);
    } catch (error) {
        console.error("Loan customer fetch error:", error.code);
        res.status(500).json({ message: "Could not load active customers for loans." });
    }
});

router.get("/", requireModule("customers"), async (req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT * FROM customers
            ORDER BY id DESC
        `);

        res.json(rows.map(customer => ({
            ...customer,
            customer_code: customerCode(customer.id)
        })));

    } catch (error) {
        console.error("Customer fetch error:", error.code);

        const message = error.code === "ER_NO_SUCH_TABLE"
            ? "Customer table is missing. Run backend/migrations/000_create_customers.sql against the configured database as a MySQL administrator."
            : "Failed to fetch customers";

        res.status(500).json({
            message
        });
    }
});

// Get one customer and their saved loan accounts
router.get("/:id", requireModule("customers"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ message: "Invalid customer ID." });
    }
    try {
        const [customers] = await db.execute("SELECT * FROM customers WHERE id = ? LIMIT 1", [id]);
        if (!customers.length) return res.status(404).json({ message: "Customer not found." });
        const [loans] = await db.execute(
            "SELECT id, product, principal_amount, notes, status, created_at FROM loans WHERE customer_id = ? ORDER BY id DESC",
            [id]
        );
        res.json({
            ...customers[0],
            customer_code: customerCode(id),
            loans: loans.map(loan => ({ ...loan, loan_code: `SML${String(loan.id).padStart(6, "0")}` }))
        });
    } catch (error) {
        console.error("Customer detail fetch error:", error.code);
        res.status(500).json({ message: "Could not load customer details." });
    }
});

// Add new customer
router.post("/", requireModule("customers"), async (req, res) => {
    try {
        const {
            full_name,
            mobile_number,
            email,
            address,
            city,
            district,
            pincode,
            occupation,
            status = "ACTIVE"
        } = req.body || {};

        if (
            typeof full_name !== "string" ||
            !full_name.trim() ||
            full_name.trim().length > 150 ||
            typeof mobile_number !== "string" ||
            !/^[0-9]{10}$/.test(mobile_number.trim())
        ) {
            return res.status(400).json({
                message: "Valid name and 10-digit mobile number required"
            });
        }

        if (status !== "ACTIVE" && status !== "INACTIVE") {
            return res.status(400).json({
                message: "Customer status must be Active or Inactive"
            });
        }

        const [result] = await db.execute(`
            INSERT INTO customers (
                full_name,
                mobile_number,
                email,
                address,
                city,
                district,
                pincode,
                occupation,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            full_name.trim(),
            mobile_number.trim(),
            email || null,
            address || null,
            city || null,
            district || null,
            pincode || null,
            occupation || null,
            status
        ]);

        res.status(201).json({
            message: "Customer created successfully",
            id: result.insertId,
            customer_code: customerCode(result.insertId)
        });

    } catch (error) {
        console.error("Customer create error:", error.code);

        const message = error.code === "ER_NO_SUCH_TABLE"
            ? "Customer table is missing. Run backend/migrations/000_create_customers.sql against the configured database as a MySQL administrator."
            : "Failed to create customer";

        res.status(500).json({
            message
        });
    }
});

module.exports = router;
