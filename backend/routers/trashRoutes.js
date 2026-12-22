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
                await insertRecord(connection, "loans", { ...loan, customer_id: customerId },
                    ["id", "customer_id", "product", "principal_amount", "notes", "status", "created_at"], loan.id);
            }
            if (Number(customerId) !== Number(customer.id)) {
                await connection.execute(
                    "UPDATE trash_bin SET record_data = JSON_SET(record_data, '$.customer_id', ?) WHERE entity_type = 'LOAN' AND JSON_UNQUOTE(JSON_EXTRACT(record_data, '$.customer_id')) = ?",
                    [customerId, String(customer.id)]
                );
            }
        } else {
            const [customerRows] = await connection.execute("SELECT id FROM customers WHERE id = ?", [data.customer_id]);
            if (!customerRows.length) {
                await connection.rollback();
                return res.status(409).json({ message: "Restore the linked customer first." });
            }
            await insertRecord(connection, "loans", data,
                ["id", "customer_id", "product", "principal_amount", "notes", "status", "created_at"], data.id);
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
    try {
        const [result] = await db.execute("DELETE FROM trash_bin WHERE id = ?", [id]);
        if (!result.affectedRows) return res.status(404).json({ message: "Trash bin item not found." });
        return res.json({ message: "Item permanently deleted." });
    } catch (error) {
        console.error("Trash bin delete error:", error.code);
        return res.status(500).json({ message: "Could not permanently delete this item." });
    }
});

module.exports = router;
