const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();
router.use(requireAuth);

function recordData(value) {
    return typeof value === "string" ? JSON.parse(value) : value;
}

function restoreValue(column, value) {
    if (column === "loan_terms" && value != null) {
        const terms = typeof value === "string"
            ? JSON.parse(value)
            : value;

        if (!terms || typeof terms !== "object" || Array.isArray(terms)) {
            throw new Error("Invalid archived loan terms.");
        }

        return JSON.stringify(terms);
    }
    if (typeof value !== "string") return value;
    if (column === "onboarding_date") return value.slice(0, 10);
    if (column === "created_at" || column === "updated_at") {
        return value.replace("T", " ").replace(/\.\d+Z$/, "").replace(/Z$/, "");
    }
    return value;
}

async function insertRecord(connection, table, record, columns, preferredId) {
    const available = columns.filter(column => column !== "id" && record[column] !== undefined);
    if (preferredId && !(await connection.execute(`SELECT id FROM ${table} WHERE id = ?`, [preferredId]))[0].length) {
        available.unshift("id");
        record = { ...record, id: preferredId };
    }
    const values = available.map(column => restoreValue(column, record[column]));
    const placeholders = available.map(() => "?").join(", ");
    const [result] = await connection.execute(
        `INSERT INTO ${table} (${available.join(", ")}) VALUES (${placeholders})`,
        values
    );
    return result.insertId;
}

router.get("/", requirePermission("trash", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(
            "SELECT id, entity_type, original_id, display_label, record_data, deleted_at FROM trash_bin ORDER BY deleted_at DESC, id DESC"
        );
        return res.json(rows.map(row => ({ ...row, record_data: recordData(row.record_data) })));
    } catch (error) {
        console.error("Trash bin fetch error:", error.code);
        return res.status(500).json({ message: "Could not load the Trash bin." });
    }
});

router.post("/:id/restore", requirePermission("trash", "edit"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid Trash bin item." });
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [rows] = await connection.execute("SELECT * FROM trash_bin WHERE id = ? FOR UPDATE", [id]);
        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ message: "Trash bin item not found." });
        }
        const item = rows[0];
        const data = recordData(item.record_data);
        if (item.entity_type === "CUSTOMER") {
            const customer = data.customer;
            const customerId = await insertRecord(connection, "customers", customer,
                ["id", "full_name", "mobile_number", "email", "address", "city", "district", "pincode", "occupation", "status", "onboarding_date", "created_at", "updated_at"], customer.id);
            for (const loan of data.loans || []) {
                if (!loan.code_module) loan.code_module = loan.product === "Gold Loan" ? "GOLD" : "LOAN";
                if (!loan.record_code) loan.record_code = `${loan.product === "Gold Loan" ? "SGL" : "SML"}${String(loan.id).padStart(6, "0")}`;
                await insertRecord(connection, "loans", { ...loan, customer_id: customerId },
                    ["id", "customer_id", "product", "principal_amount", "notes", "status", "created_at", "code_module", "record_code", "loan_product_id", "loan_tenure", "loan_tenure_unit", "loan_terms"], loan.id);
            }
            if (Number(customerId) !== Number(customer.id)) {
                await connection.execute(
                    "UPDATE trash_bin SET record_data = JSON_SET(record_data, '$.customer_id', ?) WHERE entity_type = 'LOAN' AND JSON_UNQUOTE(JSON_EXTRACT(record_data, '$.customer_id')) = ?",
                    [customerId, String(customer.id)]
                );
            }
        } else {
            if (!data.code_module) data.code_module = data.product === "Gold Loan" ? "GOLD" : "LOAN";
            if (!data.record_code) data.record_code = `${data.product === "Gold Loan" ? "SGL" : "SML"}${String(data.id).padStart(6, "0")}`;
            const [customerRows] = await connection.execute("SELECT id FROM customers WHERE id = ?", [data.customer_id]);
            if (!customerRows.length) {
                await connection.rollback();
                return res.status(409).json({ message: "Restore the linked customer first." });
            }
            await insertRecord(connection, "loans", data,
                ["id", "customer_id", "product", "principal_amount", "notes", "status", "created_at", "code_module", "record_code", "loan_product_id", "loan_tenure", "loan_tenure_unit", "loan_terms"], data.id);
        }
        await connection.execute("DELETE FROM trash_bin WHERE id = ?", [id]);
        await connection.commit();
        return res.json({ message: "Item restored successfully." });
    } catch (error) {
        await connection.rollback();
        console.error("Trash restore error:", error.code);
        return res.status(500).json({ message: "Could not restore this item." });
    } finally {
        connection.release();
    }
});

router.delete("/:id", requirePermission("trash", "delete"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid Trash bin item." });
    const connection = await db.getConnection();
    let lockName = null;
    let lockHeld = false;
    let transactionStarted = false;
    try {
        await connection.beginTransaction();
        transactionStarted = true;
        const [items] = await connection.execute("SELECT * FROM trash_bin WHERE id = ? FOR UPDATE", [id]);
        if (!items.length) {
            await connection.rollback();
            transactionStarted = false;
            return res.status(404).json({ message: "Trash bin item not found." });
        }
        const item = items[0];
        const archived = recordData(item.record_data);
        const codeModule = item.entity_type === "CUSTOMER" ? "customer" : archived?.code_module === "GOLD" ? "gold" : "loan";
        lockName = `finance_${codeModule}_id_create`;
        const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 10) AS acquired", [lockName]);
        lockHeld = Number(lockRows[0]?.acquired) === 1;
        if (!lockHeld) {
            await connection.rollback();
            transactionStarted = false;
            return res.status(503).json({ message: "Could not safely release this ID. Please try again." });
        }
        if (item.entity_type === "CUSTOMER") {
            const customer = archived?.customer;
            const customerId = Number(customer?.id || item.original_id);
            const archivedLoans = recordData(item.record_data)?.loans || [];
            const [activeLoans] = await connection.execute("SELECT id FROM loans WHERE customer_id = ?", [customerId]);
            const [trashedLoans] = await connection.execute("SELECT record_data FROM trash_bin WHERE entity_type = 'LOAN'");
            const linkedTrashLoan = trashedLoans.some(row => Number(recordData(row.record_data)?.customer_id) === customerId);
            if (activeLoans.length || archivedLoans.length || linkedTrashLoan) {
                await connection.rollback();
            transactionStarted = false;
                return res.status(409).json({ message: "This customer has linked loan accounts or gold loans. Permanently delete or restore those loan records first." });
            }
        }
        await connection.execute("DELETE FROM trash_bin WHERE id = ?", [id]);
        await connection.commit();
        transactionStarted = false;
        return res.json({ message: "Item permanently deleted." });
    } catch (error) {
        if (transactionStarted) await connection.rollback();
        console.error("Trash bin delete error:", error.code);
        return res.status(500).json({ message: "Could not permanently delete this item." });
    } finally {
        if (lockHeld) await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
        connection.release();
    }
});

router.delete("/empty/all", requirePermission("trash", "delete"), async (_req, res) => {
    const connection = await db.getConnection();
    const heldLocks = [];
    let transactionStarted = false;
    try {
        for (const lockName of ["finance_customer_id_create", "finance_gold_id_create", "finance_loan_id_create"]) {
            const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 10) AS acquired", [lockName]);
            if (Number(lockRows[0]?.acquired) !== 1) throw new Error("Could not safely release IDs. Please try again.");
            heldLocks.push(lockName);
        }
        await connection.beginTransaction();
        transactionStarted = true;
        const [customers] = await connection.execute("SELECT original_id, record_data FROM trash_bin WHERE entity_type = 'CUSTOMER' FOR UPDATE");
        const customerIds = new Set(customers.map(row => Number(recordData(row.record_data)?.customer?.id || row.original_id)));
        const hasEmbeddedLoans = customers.some(row => (recordData(row.record_data)?.loans || []).length > 0);
        const [loans] = await connection.execute("SELECT record_data FROM trash_bin WHERE entity_type = 'LOAN'");
        const linked = loans.some(row => customerIds.has(Number(recordData(row.record_data)?.customer_id)));
        if (linked || hasEmbeddedLoans) {
            await connection.rollback();
            transactionStarted = false;
            return res.status(409).json({ message: "Trash contains customers with linked loan accounts or gold loans. Permanently delete the linked loans first." });
        }
        await connection.execute("DELETE FROM trash_bin");
        await connection.commit();
        transactionStarted = false;
        return res.json({ message: "Trash bin emptied successfully." });
    } catch (error) {
        if (transactionStarted) await connection.rollback();
        console.error("Empty Trash bin error:", error.code);
        return res.status(500).json({ message: "Could not empty the Trash bin." });
    } finally {
        for (const lockName of heldLocks.reverse()) await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
        connection.release();
    }
});

module.exports = router;
