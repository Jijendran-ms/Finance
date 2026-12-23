const express = require("express");
const { createHash } = require("node:crypto");
const db = require("../config/db");
const { requireAuth } = require("../auth/session");
const { requirePermission } = require("../auth/modules");

const router = express.Router();

router.use(requireAuth);
router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

const productFields = [
    "id", "product_code", "product_name", "category", "min_amount", "max_amount",
    "interest_rate", "interest_period", "interest_method", "repayment_frequency",
    "min_tenure", "max_tenure", "tenure_unit", "processing_fee_type",
    "processing_fee", "status"
];

class ApprovalError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function parseTerms(value) {
    try {
        const terms = typeof value === "string" ? JSON.parse(value) : value;
        return terms && typeof terms === "object" && !Array.isArray(terms) ? terms : null;
    } catch {
        return null;
    }
}

function cents(value) {
    const match = String(value ?? "").match(/^(\d{1,13})(?:\.(\d{1,2}))?$/);
    return match ? BigInt(match[1]) * 100n + BigInt((match[2] || "").padEnd(2, "0")) : null;
}

function positiveInteger(value) {
    return /^(\d+)$/.test(String(value ?? "")) &&
        Number.isSafeInteger(Number(value)) && Number(value) > 0 &&
        Number(value) <= 4294967295;
}

function checkTerms(loan) {
    const t = parseTerms(loan.loan_terms);
    if (!t || t.schema_version !== 1 || !positiveInteger(loan.loan_product_id) ||
        !positiveInteger(loan.loan_tenure) || !positiveInteger(t.min_tenure) ||
        !positiveInteger(t.max_tenure) ||
        Number(t.id) !== Number(loan.loan_product_id) ||
        t.category !== loan.code_module || !["LOAN", "GOLD"].includes(t.category) ||
        t.product_name !== loan.product || t.status !== "ACTIVE" ||
        !["DAYS", "WEEKS", "MONTHS"].includes(t.tenure_unit) ||
        t.tenure_unit !== loan.loan_tenure_unit ||
        t.loan_tenure_unit !== loan.loan_tenure_unit ||
        Number(t.loan_tenure) !== Number(loan.loan_tenure) ||
        Number(loan.loan_tenure) < Number(t.min_tenure) ||
        Number(loan.loan_tenure) > Number(t.max_tenure) ||
        !productFields.every(k => t[k] != null && t[k] !== "")) return null;
    const amount = cents(loan.principal_amount), minimum = cents(t.min_amount), maximum = cents(t.max_amount);
    if (amount === null || minimum === null || maximum === null || minimum < 1n ||
        cents(t.principal_amount) !== amount || amount < minimum || amount > maximum ||
        !["DAILY", "WEEKLY", "MONTHLY", "ANNUAL"].includes(t.interest_period) ||
        !["FLAT", "REDUCING_BALANCE"].includes(t.interest_method) ||
        !["DAILY", "WEEKLY", "MONTHLY", "AT_MATURITY"].includes(t.repayment_frequency) ||
        !["FIXED", "PERCENTAGE"].includes(t.processing_fee_type) ||
        !Number.isFinite(Number(t.interest_rate)) || Number(t.interest_rate) < 0 ||
        cents(t.processing_fee) === null ||
        (t.processing_fee_type === "PERCENTAGE" && Number(t.processing_fee) > 100)) return null;
    const fingerprint = createHash("sha256")
        .update(JSON.stringify(productFields.map(k => t[k] == null ? null : String(t[k]))))
        .digest("hex");
    return t.terms_version === fingerprint ? t : null;
}

const listSql = `
SELECT l.id, l.record_code, l.customer_id, c.full_name AS customer_name,
       CONCAT('SMC', LPAD(c.id, 5, '0')) AS customer_code,
       c.status AS customer_status, l.product, l.code_module, l.principal_amount,
       l.loan_product_id, l.loan_tenure, l.loan_tenure_unit, l.loan_terms,
       l.notes, l.status AS loan_status, l.created_at,
       a.decision, a.remarks AS decision_remarks,
       a.decided_by, a.decided_by_name, a.decided_at,
       t.id AS terms_completion_id, t.completed_by_name, t.completed_at, t.verification_notes
FROM loans l
INNER JOIN customers c ON c.id = l.customer_id
LEFT JOIN loan_approval_decisions a ON a.loan_id = l.id
LEFT JOIN loan_terms_completions t ON t.loan_id = l.id
WHERE l.status = 'PENDING' OR a.loan_id IS NOT NULL
ORDER BY l.created_at DESC, l.id DESC`;

router.get("/", requirePermission("loanApproval", "view"), async (_req, res) => {
    try {
        const [rows] = await db.execute(listSql);
        return res.json(rows.map(row => {
            const terms = checkTerms(row);
            return {
                ...row,
                loan_terms: parseTerms(row.loan_terms),
                can_complete_terms: completionEligible(row),
                approval_status: row.decision || (terms && row.loan_status === "PENDING" ? "PENDING" : "REVIEW_REQUIRED"),
                can_approve: !row.decision && row.loan_status === "PENDING" && Boolean(terms) && row.customer_status === "ACTIVE",
                can_reject: !row.decision && row.loan_status === "PENDING" && Boolean(terms)
            };
        }));
    } catch (error) {
        console.error("Loan approval list error:", error.code);
        return res.status(500).json({ message: "Could not load loan approvals." });
    }
});

router.post("/:id/decision", requirePermission("loanApproval", "edit"), async (req, res) => {
    const id = Number(req.params.id);
    const { decision, remarks, terms_version } = req.body || {};
    if (!positiveInteger(req.params.id)) return res.status(400).json({ message: "Invalid loan ID." });
    if (!["APPROVED", "REJECTED"].includes(decision)) return res.status(400).json({ message: "Choose APPROVED or REJECTED." });
    if (remarks != null && (typeof remarks !== "string" || [...remarks.trim()].length > 500)) {
        return res.status(400).json({ message: "Remarks must be at most 500 characters." });
    }
    const reason = typeof remarks === "string" ? remarks.trim() : "";
    if (decision === "REJECTED" && !reason) return res.status(400).json({ message: "Rejection reason is required." });
    if (typeof terms_version !== "string" || !/^[a-f0-9]{64}$/.test(terms_version)) {
        return res.status(400).json({ message: "Refresh and review the saved loan terms." });
    }

    let connection, transaction = false, discard = false;
    try {
        connection = await db.getConnection();
        await connection.beginTransaction();
        transaction = true;

        // Use the same lock order as customer deletion: customer, then loan.
        const [locators] = await connection.execute("SELECT customer_id FROM loans WHERE id = ?", [id]);
        if (!locators.length) throw new ApprovalError(404, "Loan application not found.");
        const customerId = locators[0].customer_id;
        const [customers] = await connection.execute("SELECT id, status FROM customers WHERE id = ? FOR UPDATE", [customerId]);
        const [loans] = await connection.execute("SELECT * FROM loans WHERE id = ? FOR UPDATE", [id]);
        const loan = loans[0];
        if (!loan) throw new ApprovalError(404, "Loan application not found.");
        if (!customers.length || Number(loan.customer_id) !== Number(customerId)) {
            throw new ApprovalError(409, "Customer details changed. Refresh the application.");
        }
        const [existing] = await connection.execute(
            "SELECT decision FROM loan_approval_decisions WHERE loan_id = ? FOR UPDATE", [id]
        );
        if (existing.length) throw new ApprovalError(409, "This application already has a final decision.");
        if (loan.status !== "PENDING") throw new ApprovalError(409, "Only pending loans can be reviewed.");
        const terms = checkTerms(loan);
        if (!terms) throw new ApprovalError(409, "This loan needs separate review of its saved product terms.");
        if (terms.terms_version !== terms_version) throw new ApprovalError(409, "Saved terms changed. Refresh and review the application.");
        if (decision === "APPROVED" && customers[0].status !== "ACTIVE") {
            throw new ApprovalError(409, "Only loans for active customers can be approved.");
        }

        const [users] = await connection.execute(
            "SELECT id, full_name, role, status FROM users WHERE id = ? FOR UPDATE", [req.user.id]
        );
        const reviewer = users[0];
        if (!reviewer || reviewer.status !== "ACTIVE") {
            throw new ApprovalError(403, "Active user access required.");
        }

        await connection.execute(
            "INSERT INTO loan_approval_decisions (loan_id, decision, remarks, decided_by, decided_by_name) VALUES (?, ?, ?, ?, ?)",
            [id, decision, reason || null, reviewer.id, reviewer.full_name]
        );
        await connection.commit();
        transaction = false;
        return res.status(201).json({
            message: decision === "APPROVED" ? "Loan approved. No funds have been disbursed." : "Loan rejected.",
            loan_id: id, approval_status: decision, loan_status: loan.status
        });
    } catch (error) {
        if (transaction) {
            try { await connection.rollback(); }
            catch (rollbackError) {
                discard = true;
                console.error("Approval rollback error:", rollbackError.code);
            }
        }
        if (error instanceof ApprovalError) return res.status(error.status).json({ message: error.message });
        if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ message: "This application already has a final decision." });
        if (["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code)) {
            return res.status(409).json({ message: "Concurrent update. Refresh and review the application again." });
        }
        console.error("Loan decision error:", error.code);
        return res.status(500).json({ message: "Could not record decision. Refresh the approval list before retrying." });
    } finally {
        if (connection) {
            if (discard) connection.destroy();
            else connection.release();
        }
    }
});

function completionEligible(loan) {
    return loan.loan_status === "PENDING" && loan.customer_status === "ACTIVE" &&
        !loan.decision && !loan.terms_completion_id && loan.loan_terms == null &&
        ["LOAN","GOLD"].includes(loan.code_module);
}

function productFingerprint(product) {
    return createHash("sha256").update(JSON.stringify(productFields.map(k =>
        product[k] == null ? null : String(product[k])))).digest("hex");
}

function completionSnapshot(loan, product, tenure) {
    if (!product || product.status !== "ACTIVE" || product.category !== loan.code_module ||
        product.product_name !== loan.product ||
        (loan.loan_product_id != null && Number(loan.loan_product_id) !== Number(product.id)) ||
        (loan.loan_tenure != null && Number(loan.loan_tenure) !== Number(tenure)) ||
        (loan.loan_tenure_unit != null && loan.loan_tenure_unit !== product.tenure_unit)) return null;
    const snapshot = {
        schema_version: 1,
        ...Object.fromEntries(productFields.map(k => [k, product[k]])),
        terms_version: productFingerprint(product),
        principal_amount: String(loan.principal_amount),
        loan_tenure: Number(tenure),
        loan_tenure_unit: product.tenure_unit
    };
    const candidate = {...loan, loan_product_id: product.id, loan_tenure: Number(tenure),
        loan_tenure_unit: product.tenure_unit, loan_terms: snapshot};
    return checkTerms(candidate) ? snapshot : null;
}

router.get("/:id/completion-options", requirePermission("loanApproval", "view"), async (req,res) => {
    if (!positiveInteger(req.params.id)) return res.status(400).json({message:"Invalid loan ID."});
    try {
        const [rows] = await db.execute(
            "SELECT l.*, l.status AS loan_status, c.status AS customer_status, a.decision, t.id AS terms_completion_id " +
            "FROM loans l JOIN customers c ON c.id=l.customer_id LEFT JOIN loan_approval_decisions a ON a.loan_id=l.id " +
            "LEFT JOIN loan_terms_completions t ON t.loan_id=l.id WHERE l.id=?", [Number(req.params.id)]);
        const loan=rows[0];
        if (!loan) return res.status(404).json({message:"Loan application not found."});
        if (!completionEligible(loan)) return res.status(409).json({message:"This loan is not eligible for missing-terms completion."});
        const [products] = await db.execute("SELECT "+productFields.join(", ")+" FROM loan_products WHERE status='ACTIVE' AND category=? AND product_name=? ORDER BY product_code", [loan.code_module,loan.product]);
        const options=products.filter(p=>completionSnapshot(loan,p,loan.loan_tenure ?? p.min_tenure))
            .map(p=>({...p,terms_version:productFingerprint(p)}));
        return res.json({products:options});
    } catch(error) {
        console.error("Loan completion options error:",error.code);
        return res.status(500).json({message:"Could not load matching products."});
    }
});

router.post("/:id/complete-terms", requirePermission("loanApproval", "edit"), async (req,res) => {
    const {loan_product_id,loan_tenure,terms_version,verification_notes,confirmed_original_terms}=req.body||{};
    if (!positiveInteger(req.params.id) || !positiveInteger(loan_product_id) || !positiveInteger(loan_tenure))
        return res.status(400).json({message:"Select a valid loan product and whole-number tenure."});
    if (typeof terms_version!=="string" || !/^[a-f0-9]{64}$/.test(terms_version))
        return res.status(400).json({message:"Reload the matching product and review its terms."});
    if (confirmed_original_terms!==true || typeof verification_notes!=="string" || !verification_notes.trim() || [...verification_notes.trim()].length>500)
        return res.status(400).json({message:"Confirm the original agreed terms and record verification notes (maximum 500 characters)."});
    const id=Number(req.params.id);
    let connection,transaction=false,discard=false;
    try {
        connection=await db.getConnection();
        await connection.beginTransaction();transaction=true;
        const [locators]=await connection.execute("SELECT customer_id FROM loans WHERE id=?", [id]);
        if (!locators.length) throw new ApprovalError(404,"Loan application not found.");
        const [customers]=await connection.execute("SELECT id,status FROM customers WHERE id=? FOR UPDATE",[locators[0].customer_id]);
        const [loans]=await connection.execute("SELECT * FROM loans WHERE id=? FOR UPDATE",[id]);
        const loan=loans[0];
        if (!loan) throw new ApprovalError(404,"Loan application not found.");
        if (!customers.length || Number(customers[0].id)!==Number(loan.customer_id))
            throw new ApprovalError(409,"Customer changed. Refresh the application.");
        const [decisions]=await connection.execute("SELECT decision FROM loan_approval_decisions WHERE loan_id=? FOR UPDATE",[id]);
        const [completions]=await connection.execute("SELECT id FROM loan_terms_completions WHERE loan_id=? FOR UPDATE",[id]);
        if (!completionEligible({...loan,loan_status:loan.status,customer_status:customers[0].status,decision:decisions[0]?.decision,terms_completion_id:completions[0]?.id}))
            throw new ApprovalError(409,"This loan is no longer eligible for missing-terms completion.");
        const [products]=await connection.execute("SELECT "+productFields.join(", ")+" FROM loan_products WHERE id=? FOR UPDATE",[Number(loan_product_id)]);
        const product=products[0];
        if (!product || productFingerprint(product)!==terms_version)
            throw new ApprovalError(409,"Product terms changed. Reload and verify the original terms again.");
        const snapshot=completionSnapshot(loan,product,loan_tenure);
        if (!snapshot) throw new ApprovalError(409,"Product, amount, tenure or saved fields do not match the original application.");
        const [users]=await connection.execute("SELECT id,full_name,role,status FROM users WHERE id=? FOR UPDATE",[req.user.id]);
        const actor=users[0];
        if (!actor || actor.status!=="ACTIVE")
            throw new ApprovalError(403,"Active user access required.");
        const previous={record_code:loan.record_code,customer_id:loan.customer_id,product:loan.product,principal_amount:loan.principal_amount,
            loan_product_id:loan.loan_product_id,loan_tenure:loan.loan_tenure,loan_tenure_unit:loan.loan_tenure_unit,loan_terms:loan.loan_terms};
        const completed={...previous,loan_product_id:product.id,loan_tenure:Number(loan_tenure),loan_tenure_unit:product.tenure_unit,loan_terms:snapshot};
        await connection.execute("INSERT INTO loan_terms_completions (loan_id,previous_state,completed_state,verification_notes,completed_by,completed_by_name) VALUES (?,?,?,?,?,?)",
            [id,JSON.stringify(previous),JSON.stringify(completed),verification_notes.trim(),actor.id,actor.full_name]);
        const [result]=await connection.execute("UPDATE loans SET loan_product_id=?,loan_tenure=?,loan_tenure_unit=?,loan_terms=? WHERE id=? AND status='PENDING' AND loan_terms IS NULL",
            [product.id,Number(loan_tenure),product.tenure_unit,JSON.stringify(snapshot),id]);
        if(result.affectedRows!==1)throw new ApprovalError(409,"Application changed. Reload before retrying.");
        await connection.commit();transaction=false;
        return res.status(201).json({message:"Verified loan terms saved. Review the application to approve or reject it.",loan_id:id,approval_status:"PENDING"});
    } catch(error) {
        if(transaction)try{await connection.rollback()}catch(rollbackError){discard=true;console.error("Completion rollback error:",rollbackError.code)}
        if(error instanceof ApprovalError)return res.status(error.status).json({message:error.message});
        if(["ER_DUP_ENTRY","ER_LOCK_DEADLOCK","ER_LOCK_WAIT_TIMEOUT"].includes(error.code))return res.status(409).json({message:"Concurrent change or existing completion. Refresh before retrying."});
        console.error("Loan completion error:",error.code);
        return res.status(500).json({message:"Could not confirm completion. Refresh the application before retrying."});
    } finally {
        if(connection){if(discard)connection.destroy();else connection.release()}
    }
});

module.exports = router;
