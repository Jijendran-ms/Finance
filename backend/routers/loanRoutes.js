const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();
router.use(requireAuth);

async function listAvailableProducts(req, res, category) {
    try {
        const [rows] = await db.execute(
            "SELECT id, product_code, product_name, category, " +
            "min_amount, max_amount, interest_rate, interest_period, " +
            "interest_method, repayment_frequency, min_tenure, max_tenure, " +
            "tenure_unit, processing_fee_type, processing_fee, status " +
            "FROM loan_products WHERE status = 'ACTIVE' AND category = ? " +
            "ORDER BY product_name",
            [category]
        );

        res.json(rows.map(row => ({ ...row, terms_version: termsVersion(row) })));

    } catch (error) {
        console.error("Available product error:", error.code);

        res.status(500).json({
            message: "Could not load available products."
        });
    }
}

router.get(
    "/available-products",
    requirePermission("loans", "edit"),
    (req, res) => listAvailableProducts(req, res, "LOAN")
);

router.get(
    "/gold/available-products",
    requirePermission("goldLoans", "edit"),
    (req, res) => listAvailableProducts(req, res, "GOLD")
);


const productFields = [
    "id", "product_code", "product_name", "category", "min_amount", "max_amount",
    "interest_rate", "interest_period", "interest_method", "repayment_frequency",
    "min_tenure", "max_tenure", "tenure_unit", "processing_fee_type",
    "processing_fee", "status"
];

function termsVersion(row) {
    return require("node:crypto").createHash("sha256")
        .update(JSON.stringify(productFields.map(key => row[key] == null ? null : String(row[key]))))
        .digest("hex");
}

class LoanInputError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function cents(value) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    const match = String(value).match(/^(\d{1,13})(?:\.(\d{1,2}))?$/);
    return match ? BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0")) : null;
}

function positiveInteger(value) {
    return (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)))
        && Number.isSafeInteger(Number(value)) && Number(value) > 0
        && Number(value) <= 4294967295;
}

function loanCode(loan) {
    return loan.record_code || `SML${String(loan.id).padStart(6, "0")}`;
}

router.get("/gold", requirePermission("goldLoans", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT l.id, l.customer_id, l.product, l.principal_amount, l.notes, l.record_code,
                   l.code_module, l.loan_product_id, l.loan_tenure, l.loan_tenure_unit, l.loan_terms,
                   l.status, l.created_at, c.full_name, a.decision AS approval_decision,
                   EXISTS (SELECT 1 FROM loan_terms_completions t WHERE t.loan_id=l.id) AS terms_completed,
                   CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code
            FROM loans l
            INNER JOIN customers c ON c.id = l.customer_id
            LEFT JOIN loan_approval_decisions a ON a.loan_id = l.id
            WHERE l.code_module = 'GOLD'
            ORDER BY l.id ASC
        `);
        return res.json(rows.map(loan => ({ ...loan, loan_code: loanCode(loan) })));
    } catch (error) {
        console.error("Gold loan fetch error:", error.code);
        return res.status(500).json({ message: "Failed to load gold loans." });
    }
});

router.get("/", requirePermission("loans", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(`
            SELECT l.id, l.customer_id, l.product, l.principal_amount, l.notes, l.record_code,
                   l.code_module, l.loan_product_id, l.loan_tenure, l.loan_tenure_unit, l.loan_terms,
                   l.status, l.created_at, c.full_name, a.decision AS approval_decision,
                   EXISTS (SELECT 1 FROM loan_terms_completions t WHERE t.loan_id=l.id) AS terms_completed,
                   CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code
            FROM loans l
            INNER JOIN customers c ON c.id = l.customer_id
            LEFT JOIN loan_approval_decisions a ON a.loan_id = l.id
            WHERE l.code_module = 'LOAN'
            ORDER BY l.id ASC
        `);
        return res.json(rows.map(loan => ({
            ...loan,
            loan_code: loanCode(loan)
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

async function createLoan(req, res, codeModule) {
    const { customer_id, loan_product_id, loan_tenure, terms_version, principal_amount, notes } = req.body || {};
    const amountCents = cents(principal_amount);

    if (!positiveInteger(customer_id)) return res.status(400).json({ message: "Select a valid customer." });
    if (!positiveInteger(loan_product_id)) return res.status(400).json({ message: "Select an active loan product." });
    if (!positiveInteger(loan_tenure)) return res.status(400).json({ message: "Enter a valid whole-number tenure." });
    if (amountCents === null || amountCents < 1n) return res.status(400).json({ message: "Enter a valid principal amount (up to two decimal places)." });
    if (typeof terms_version !== "string" || !/^[a-f0-9]{64}$/.test(terms_version)) {
        return res.status(400).json({ message: "Refresh the form and choose a loan product." });
    }
    if (notes != null && (typeof notes !== "string" || notes.length > 2000)) {
        return res.status(400).json({ message: "Notes must be 2,000 characters or fewer." });
    }
    const amount = (amountCents / 100n).toString() + "." + (amountCents % 100n).toString().padStart(2, "0");

    try {
        const connection = await db.getConnection();
        let result;
        let code;
        let lockHeld = false;
        let transactionStarted = false;
        const prefix = codeModule === "GOLD" ? "SGL" : "SML";
        const lockName = `finance_${codeModule.toLowerCase()}_id_create`;
        try {
            const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 10) AS acquired", [lockName]);
            lockHeld = Number(lockRows[0]?.acquired) === 1;
            if (!lockHeld) throw new Error("Could not reserve an ID. Please try again.");
            await connection.beginTransaction();
            transactionStarted = true;
            const [customers] = await connection.execute(
                "SELECT id, status FROM customers WHERE id = ? FOR UPDATE",
                [Number(customer_id)]
            );
            if (!customers.length) throw new LoanInputError(404, "Customer not found.");
            if (customers[0].status !== "ACTIVE") throw new LoanInputError(400, "Loans can only be created for active customers.");

            const [products] = await connection.execute(
                "SELECT " + productFields.join(", ") + " FROM loan_products WHERE id = ? FOR UPDATE",
                [Number(loan_product_id)]
            );
            const product = products[0];
            if (!product || product.status !== "ACTIVE" || product.category !== codeModule) {
                throw new LoanInputError(400, "Select an active product for this loan module.");
            }
            if (terms_version !== termsVersion(product)) {
                throw new LoanInputError(409, "Product terms have changed. Close and reopen the form to review them.");
            }
            const min = cents(product.min_amount), max = cents(product.max_amount);
            const complete = productFields.every(key => product[key] != null && product[key] !== "");
            if (!complete || min === null || max === null || min < 1n || max < min ||
                !positiveInteger(product.min_tenure) || !positiveInteger(product.max_tenure) ||
                Number(product.max_tenure) < Number(product.min_tenure) ||
                !["DAYS", "WEEKS", "MONTHS"].includes(product.tenure_unit) ||
                !["DAILY", "WEEKLY", "MONTHLY", "ANNUAL"].includes(product.interest_period) ||
                !["FLAT", "REDUCING_BALANCE"].includes(product.interest_method) ||
                !["DAILY", "WEEKLY", "MONTHLY", "AT_MATURITY"].includes(product.repayment_frequency) ||
                !["FIXED", "PERCENTAGE"].includes(product.processing_fee_type) ||
                !Number.isFinite(Number(product.interest_rate)) || Number(product.interest_rate) < 0 ||
                cents(product.processing_fee) === null ||
                typeof product.product_name !== "string" || [...product.product_name].length > 100) {
                throw new LoanInputError(409, "Product terms are incomplete or invalid. Contact the administrator.");
            }
            if (amountCents < min || amountCents > max) {
                throw new LoanInputError(400, "Loan amount must be within the product limits.");
            }
            if (Number(loan_tenure) < Number(product.min_tenure) || Number(loan_tenure) > Number(product.max_tenure)) {
                throw new LoanInputError(400, "Tenure must be within the product limits.");
            }
            const snapshot = {
                schema_version: 1,
                ...Object.fromEntries(productFields.map(key => [key, product[key]])),
                terms_version,
                principal_amount: amount,
                loan_tenure: Number(loan_tenure),
                loan_tenure_unit: product.tenure_unit
            };
            const [activeRows] = await connection.execute("SELECT record_code FROM loans WHERE code_module = ?", [codeModule]);
            const [trashRows] = await connection.execute("SELECT entity_type, display_label, record_data FROM trash_bin");
            const usedIds = new Set(activeRows.map(row => Number(String(row.record_code || '').replace(new RegExp(`^${prefix}`), ''))));
            for (const row of trashRows) {
                const archived = typeof row.record_data === 'string' ? JSON.parse(row.record_data) : row.record_data;
                const archivedLoans = row.entity_type === 'CUSTOMER' ? (archived?.loans || []) : [archived];
                for (const archivedLoan of archivedLoans) {
                    const matchesModule = archivedLoan?.code_module
                        ? archivedLoan.code_module === codeModule
                        : (archivedLoan?.product === 'Gold Loan' ? 'GOLD' : 'LOAN') === codeModule;
                    if (!matchesModule) continue;
                    const savedCode = archivedLoan.record_code || String(row.display_label).match(new RegExp(`${prefix}\\d{6}`))?.[0] || `${prefix}${String(archivedLoan.id).padStart(6, '0')}`;
                    if (savedCode.startsWith(prefix)) usedIds.add(Number(savedCode.slice(prefix.length)));
                }
            }
            let nextNumber = 1;
            while (usedIds.has(nextNumber)) nextNumber++;
            if (nextNumber > 999999) throw new LoanInputError(409, "Loan code range exhausted.");
            code = `${prefix}${String(nextNumber).padStart(6, "0")}`;
            [result] = await connection.execute(
                `INSERT INTO loans (customer_id, product, principal_amount, notes, code_module, record_code, loan_product_id, loan_tenure, loan_tenure_unit, loan_terms)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [Number(customer_id), product.product_name, amount, notes?.trim() || null, codeModule, code, Number(loan_product_id), Number(loan_tenure), product.tenure_unit, JSON.stringify(snapshot)]
            );
            await connection.commit();
            transactionStarted = false;
        } catch (error) {
            if (transactionStarted) await connection.rollback();
            throw error;
        } finally {
            try {
                if (lockHeld) await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
                connection.release();
            } catch (releaseError) {
                console.error("Loan lock release error:", releaseError.code);
                connection.destroy();
            }
        }

        return res.status(201).json({
            message: "Loan created successfully and saved to the database.",
            id: result.insertId,
            loan_code: code,
            status: "PENDING"
        });
    } catch (error) {
        if (error instanceof LoanInputError) return res.status(error.status).json({ message: error.message });
        console.error("Loan create error:", error.code);
        if (error.code === "ER_NO_SUCH_TABLE") {
            return res.status(503).json({
                message: "Loan table is missing. Run backend/migrations/001_create_loans.sql against the sm_finance database using a MySQL administrator account. Opening the file alone does not apply it."
            });
        }
        return res.status(500).json({ message: "Failed to save the loan. Check the database connection and try again." });
    }
}

router.post("/", requirePermission("loans", "edit"), (req, res) => createLoan(req, res, "LOAN"));
router.post("/gold", requirePermission("goldLoans", "edit"), (req, res) => createLoan(req, res, "GOLD"));

router.put("/:id", requirePermission("loans", "edit"), async (req, res) => {
    const id = Number(req.params.id);
    const amountCents = cents(req.body?.principal_amount);
    const notes = req.body?.notes;
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid loan ID." });
    if (amountCents === null || amountCents < 1n) return res.status(400).json({ message: "Enter a valid principal amount (up to two decimal places)." });
    if (notes != null && (typeof notes !== "string" || notes.length > 2000)) {
        return res.status(400).json({ message: "Notes must be 2,000 characters or fewer." });
    }
    const amount = (amountCents / 100n).toString() + "." + (amountCents % 100n).toString().padStart(2, "0");
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        const [rows] = await connection.execute("SELECT principal_amount, loan_terms FROM loans WHERE id = ? AND code_module = 'LOAN' FOR UPDATE", [id]);
        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ message: "Loan account not found." });
        }
        const terms = typeof rows[0].loan_terms === "string" ? JSON.parse(rows[0].loan_terms) : rows[0].loan_terms;
        const min = cents(terms?.min_amount), max = cents(terms?.max_amount);
        if (min !== null && max !== null && (amountCents < min || amountCents > max)) {
            await connection.rollback();
            return res.status(400).json({ message: "Principal amount must be within the saved loan product limits." });
        }
        const snapshot = { ...(terms || {}), principal_amount: amount };
        await connection.execute(
            "UPDATE loans SET principal_amount = ?, notes = ?, loan_terms = ? WHERE id = ?",
            [amount, notes?.trim() || null, JSON.stringify(snapshot), id]
        );
        await connection.commit();
        return res.json({ message: "Loan account updated successfully." });
    } catch (error) {
        await connection.rollback();
        console.error("Loan update error:", error.code);
        return res.status(500).json({ message: "Could not update this loan account." });
    } finally {
        connection.release();
    }
});

router.delete("/gold/:id", requirePermission("goldLoans", "delete"), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ message: "Invalid loan ID." });
    try {
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [rows] = await connection.execute("SELECT * FROM loans WHERE id = ? AND code_module = 'GOLD' FOR UPDATE", [id]);
            if (!rows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Gold loan not found." });
            }
            const loan = rows[0];
            const [decisions] = await connection.execute(
                "SELECT loan_id FROM loan_approval_decisions WHERE loan_id = ? FOR UPDATE", [id]
            );
            const [completedTerms] = await connection.execute("SELECT id FROM loan_terms_completions WHERE loan_id = ? FOR UPDATE", [id]);
            if (decisions.length || completedTerms.length) {
                await connection.rollback();
                return res.status(409).json({ message: "Loans with approval or completed-terms history cannot be deleted." });
            }
            await connection.execute("INSERT INTO trash_bin (entity_type, original_id, display_label, record_data, deleted_by) VALUES ('LOAN', ?, ?, ?, ?)", [id, `Gold loan ${loanCode(loan)}`, JSON.stringify(loan), req.user?.id || null]);
            await connection.execute("DELETE FROM loans WHERE id = ?", [id]);
            await connection.commit();
        } catch (error) {
            try { await connection.rollback(); } catch { connection.destroy(); }
            throw error;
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
            const [rows] = await connection.execute("SELECT * FROM loans WHERE id = ? AND code_module = 'LOAN' FOR UPDATE", [id]);
            if (!rows.length) {
                await connection.rollback();
                return res.status(404).json({ message: "Loan not found." });
            }
            const loan = rows[0];
            const [decisions] = await connection.execute(
                "SELECT loan_id FROM loan_approval_decisions WHERE loan_id = ? FOR UPDATE", [id]
            );
            const [completedTerms] = await connection.execute("SELECT id FROM loan_terms_completions WHERE loan_id = ? FOR UPDATE", [id]);
            if (decisions.length || completedTerms.length) {
                await connection.rollback();
                return res.status(409).json({ message: "Loans with approval or completed-terms history cannot be deleted." });
            }
            await connection.execute("INSERT INTO trash_bin (entity_type, original_id, display_label, record_data, deleted_by) VALUES ('LOAN', ?, ?, ?, ?)", [id, `Loan ${loanCode(loan)}`, JSON.stringify(loan), req.user?.id || null]);
            await connection.execute("DELETE FROM loans WHERE id = ?", [id]);
            await connection.commit();
        } catch (error) {
            try { await connection.rollback(); } catch { connection.destroy(); }
            throw error;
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
