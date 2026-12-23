const express = require("express");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();

router.use(requireAuth);

function invalid(message) {
    const error = new Error(message);
    error.status = 400;
    throw error;
}

function text(value, max, label, required = false) {
    if (value == null || value === "") {
        if (required) invalid(`${label} is required.`);
        return null;
    }

    if (typeof value !== "string") {
        invalid(`Invalid ${label}.`);
    }

    const result = value.trim();

    if (!result && required) invalid(`${label} is required.`);
    if (result.length > max) invalid(`${label} is too long.`);

    return result || null;
}

function choice(value, options, label, required = false) {
    if (value == null || value === "") {
        if (required) invalid(`${label} is required.`);
        return null;
    }

    if (!options.includes(value)) {
        invalid(`Invalid ${label}.`);
    }

    return value;
}

function decimal(value, digits = 13, scale = 2) {
    if (value == null || value === "") return null;

    if (!["string", "number"].includes(typeof value)) {
        invalid("Invalid numeric value.");
    }

    const result = String(value).trim();

    const pattern = new RegExp(
        `^\\d{1,${digits}}(?:\\.\\d{1,${scale}})?$`
    );

    if (!pattern.test(result)) {
        invalid("Invalid numeric value.");
    }

    return result;
}

function tenure(value) {
    if (value == null || value === "") return null;

    if (!["string", "number"].includes(typeof value)) {
        invalid("Invalid tenure.");
    }

    if (!/^\d+$/.test(String(value))) {
        invalid("Invalid tenure.");
    }

    const result = Number(value);

    if (!Number.isInteger(result) ||
        result < 1 ||
        result > 4294967295) {
        invalid("Invalid tenure.");
    }

    return result;
}

function validate(body) {
    const product = {
        product_code: text(
            body.product_code, 20, "Product code", true
        ).toUpperCase(),

        product_name: text(
            body.product_name, 100, "Product name", true
        ),

        category: choice(
            body.category, ["LOAN", "GOLD"], "category", true
        ),

        description: text(body.description, 255, "Description"),

        min_amount: decimal(body.min_amount),
        max_amount: decimal(body.max_amount),
        interest_rate: decimal(body.interest_rate, 5, 4),

        interest_period: choice(
            body.interest_period,
            ["DAILY", "WEEKLY", "MONTHLY", "ANNUAL"],
            "interest period"
        ),

        interest_method: choice(
            body.interest_method,
            ["FLAT", "REDUCING_BALANCE"],
            "interest method"
        ),

        repayment_frequency: choice(
            body.repayment_frequency,
            ["DAILY", "WEEKLY", "MONTHLY", "AT_MATURITY"],
            "repayment frequency"
        ),

        min_tenure: tenure(body.min_tenure),
        max_tenure: tenure(body.max_tenure),

        tenure_unit: choice(
            body.tenure_unit,
            ["DAYS", "WEEKS", "MONTHS"],
            "tenure unit"
        ),

        processing_fee_type: choice(
            body.processing_fee_type,
            ["FIXED", "PERCENTAGE"],
            "processing fee type"
        ),

        processing_fee: decimal(body.processing_fee),

        status: choice(
            body.status ?? "DRAFT",
            ["DRAFT", "ACTIVE", "INACTIVE"],
            "status",
            true
        )
    };

    if (!/^[A-Z0-9_-]+$/.test(product.product_code)) {
        invalid("Invalid product code.");
    }

    if (product.min_amount !== null &&
        product.max_amount !== null &&
        Number(product.max_amount) < Number(product.min_amount)) {
        invalid("Maximum amount must not be below minimum amount.");
    }

    if (product.min_tenure !== null &&
        product.max_tenure !== null &&
        product.max_tenure < product.min_tenure) {
        invalid("Invalid tenure range.");
    }

    if (product.processing_fee_type === "PERCENTAGE" &&
        Number(product.processing_fee) > 100) {
        invalid("Percentage fee cannot exceed 100.");
    }

    if (product.status === "ACTIVE") {
        const fields = [
            "min_amount", "max_amount", "interest_rate",
            "interest_period", "interest_method",
            "repayment_frequency", "min_tenure",
            "max_tenure", "tenure_unit",
            "processing_fee_type", "processing_fee"
        ];

        if (fields.some(key => product[key] === null)) {
            invalid("Complete all loan terms before activation.");
        }

        if (Number(product.min_amount) <= 0) {
            invalid("Minimum loan amount must be greater than zero.");
        }
    }

    return product;
}

function getId(value) {
    const id = Number(value);

    if (!Number.isSafeInteger(id) || id < 1) {
        invalid("Invalid product ID.");
    }

    return id;
}

function handleError(res, error) {
    if (error.status === 400) {
        return res.status(400).json({
            message: error.message
        });
    }

    if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).json({
            message: "Product code or name already exists."
        });
    }

    console.error("Loan product error:", error.code);

    res.status(500).json({
        message: "Loan product operation failed."
    });
}

// GET ALL PRODUCTS
router.get("/", requirePermission("loanProducts", "view"), async (req, res) => {
    try {
        const [rows] = await db.execute(
            "SELECT * FROM loan_products ORDER BY id ASC"
        );

        res.json(rows);
    } catch (error) {
        handleError(res, error);
    }
});

// GET SINGLE PRODUCT
router.get("/:id", requirePermission("loanProducts", "view"), async (req, res) => {
    try {
        const id = getId(req.params.id);

        const [rows] = await db.execute(
            "SELECT * FROM loan_products WHERE id = ?",
            [id]
        );

        if (!rows.length) {
            return res.status(404).json({
                message: "Loan product not found."
            });
        }

        res.json(rows[0]);
    } catch (error) {
        handleError(res, error);
    }
});

// CREATE PRODUCT
router.post("/", requirePermission("loanProducts", "edit"), async (req, res) => {
    try {
        const product = validate(req.body || {});
        const columns = Object.keys(product);
        const values = Object.values(product);

        const placeholders = columns.map(() => "?").join(", ");

        const [result] = await db.execute(
            `INSERT INTO loan_products
             (${columns.join(", ")})
             VALUES (${placeholders})`,
            values
        );

        res.status(201).json({
            message: "Loan product created successfully.",
            id: result.insertId
        });
    } catch (error) {
        handleError(res, error);
    }
});

// UPDATE PRODUCT
router.put("/:id", requirePermission("loanProducts", "edit"), async (req, res) => {
    try {
        const id = getId(req.params.id);
        const product = validate(req.body || {});

        const [rows] = await db.execute(
            `SELECT product_code, category
             FROM loan_products WHERE id = ?`,
            [id]
        );

        if (!rows.length) {
            return res.status(404).json({
                message: "Loan product not found."
            });
        }

        if (rows[0].product_code !== product.product_code ||
            rows[0].category !== product.category) {
            invalid("Product code and category cannot be changed.");
        }

        const columns = Object.keys(product).filter(
            key => !["product_code", "category"].includes(key)
        );

        const values = columns.map(key => product[key]);
        const assignments = columns.map(key => `${key} = ?`).join(", ");

        await db.execute(
            `UPDATE loan_products
             SET ${assignments}
             WHERE id = ?`,
            [...values, id]
        );

        res.json({
            message: "Loan product updated successfully.",
            id
        });
    } catch (error) {
        handleError(res, error);
    }
});

module.exports = router;
