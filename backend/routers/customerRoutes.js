const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission, requireAnyPermission } = require("../auth/modules");

const router = express.Router();

router.use(requireAuth);

function customerCode(id) {
    return `SMC${String(id).padStart(5, "0")}`;
}

// Get all customers
router.get("/active-for-loans", requireAnyPermission("edit", "loans", "goldLoans"), async (_req, res) => {
    try {
        const [rows] = await db.execute(
            `SELECT id, full_name, CONCAT('SMC', LPAD(id, 5, '0')) AS customer_code
             FROM customers WHERE status = 'ACTIVE' ORDER BY full_name`
        );
        res.json(rows);
    } catch (error) {
        console.error("Loan customer fetch error:", error.code);
        res.status(500).json({ message: "Could not load active customers for loans." });
    }
});

router.get("/", requirePermission("customers", "view"), async (req, res) => {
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
router.get("/:id", requirePermission("customers", "view"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ message: "Invalid customer ID." });
    }
    try {
        const [customers] = await db.execute("SELECT * FROM customers WHERE id = ? LIMIT 1", [id]);
        if (!customers.length) return res.status(404).json({ message: "Customer not found." });
        const isAdmin = req.user?.role === "ADMIN";
        const canViewLoans = isAdmin || req.user?.modules?.includes("loans");
        const canViewGoldLoans = isAdmin || req.user?.modules?.includes("goldLoans");

        let loans = [];

        if (canViewLoans || canViewGoldLoans) {
            let query = "SELECT id, product, principal_amount, notes, status, created_at FROM loans WHERE customer_id = ?";

            if (!canViewGoldLoans) {
                query += " AND product <> 'Gold Loan'";
            } else if (!canViewLoans) {
                query += " AND product = 'Gold Loan'";
            }

            query += " ORDER BY id DESC";

            [loans] = await db.execute(query, [id]);
        }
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

router.put("/:id", requirePermission("customers", "edit"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid customer ID." });
    const { full_name, mobile_number, city, address, onboarding_date, status } = req.body || {};
    if (typeof full_name !== "string" || !full_name.trim() || full_name.trim().length > 150 || typeof mobile_number !== "string" || !/^[0-9]{10}$/.test(mobile_number.trim())) {
        return res.status(400).json({ message: "Enter a customer name and valid 10-digit mobile number." });
    }
    if (typeof onboarding_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(onboarding_date)) {
        return res.status(400).json({ message: "Select a valid onboarding date." });
    }
    const parsedDate = new Date(`${onboarding_date}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== onboarding_date) {
        return res.status(400).json({ message: "Select a valid onboarding date." });
    }
    if (status !== "ACTIVE" && status !== "INACTIVE") return res.status(400).json({ message: "Select a valid customer status." });
    if (city != null && (typeof city !== "string" || city.length > 100)) return res.status(400).json({ message: "Branch must be 100 characters or fewer." });
    if (address != null && (typeof address !== "string" || address.length > 255)) return res.status(400).json({ message: "Address must be 255 characters or fewer." });
    try {
        const [customers] = await db.execute("SELECT id FROM customers WHERE id = ? LIMIT 1", [id]);
        if (!customers.length) return res.status(404).json({ message: "Customer not found." });
        await db.execute(
            "UPDATE customers SET full_name = ?, mobile_number = ?, city = ?, address = ?, onboarding_date = ?, status = ? WHERE id = ?",
            [full_name.trim(), mobile_number.trim(), city?.trim() || null, address?.trim() || null, onboarding_date, status, id]
        );
        return res.json({ message: "Customer updated successfully." });
    } catch (error) {
        console.error("Customer update error:", error.code);
        return res.status(500).json({ message: "Could not update customer details." });
    }
});

router.delete("/:id", requirePermission("customers", "delete"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid customer ID." });
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [customers] = await connection.execute("SELECT * FROM customers WHERE id = ? FOR UPDATE", [id]);
        if (!customers.length) {
            await connection.rollback();
            return res.status(404).json({ message: "Customer not found." });
        }
        const [loans] = await connection.execute("SELECT * FROM loans WHERE customer_id = ? FOR UPDATE", [id]);
        await connection.execute(
            "INSERT INTO trash_bin (entity_type, original_id, display_label, record_data, deleted_by) VALUES ('CUSTOMER', ?, ?, ?, ?)",
            [id, `${customers[0].full_name} (${customerCode(id)})`, JSON.stringify({ customer: customers[0], loans }), req.user?.id || null]
        );
        await connection.execute("DELETE FROM loans WHERE customer_id = ?", [id]);
        await connection.execute("DELETE FROM customers WHERE id = ?", [id]);
        await connection.commit();
        const [remaining] = await connection.execute("SELECT COUNT(*) AS customer_count FROM customers");
        if (Number(remaining[0].customer_count) === 0) {
            try {
                await connection.execute("ALTER TABLE customers AUTO_INCREMENT = 1");
            } catch (error) {
                console.error("Customer ID sequence reset error:", error.code);
            }
        }
        return res.json({ message: "Customer deleted successfully." });
    } catch (error) {
        await connection.rollback();
        console.error("Customer delete error:", error.code);
        return res.status(500).json({ message: "Could not delete customer." });
    } finally {
        connection.release();
    }
});

// Add new customer
router.post("/", requirePermission("customers", "edit"), async (req, res) => {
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
            onboarding_date,
            status = "ACTIVE"
        } = req.body || {};

        if (typeof onboarding_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(onboarding_date)) {
            return res.status(400).json({ message: "Enter an onboarding date in DD-MM-YYYY format." });
        }
        const parsedOnboardingDate = new Date(`${onboarding_date}T00:00:00.000Z`);
        if (Number.isNaN(parsedOnboardingDate.getTime()) || parsedOnboardingDate.toISOString().slice(0, 10) !== onboarding_date) {
            return res.status(400).json({ message: "Enter a valid onboarding date." });
        }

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
                onboarding_date,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            full_name.trim(),
            mobile_number.trim(),
            email || null,
            address || null,
            city || null,
            district || null,
            pincode || null,
            occupation || null,
            onboarding_date,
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
            ? "Customer table is missing. Run backend migrations and try again."
            : error.code === "ER_BAD_FIELD_ERROR"
                ? "Customer onboarding date migration is missing. Restart the backend or run backend/migrations/004_add_customer_onboarding_date.sql."
            : "Failed to create customer";

        res.status(500).json({
            message
        });
    }
});

module.exports = router;
