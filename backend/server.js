const db = require("./config/db");
const { runMigrations } = require("./migrations/runner");
const express = require('express');
const {registerAuth} = require('./auth/session');
const app = express();
const PORT = Number(process.env.PORT || 5057);
app.disable('x-powered-by');
app.use(express.json({limit:'8kb'}));
app.get('/', (req,res)=>res.json({message:'Finance Backend Server is running successfully'}));
app.get('/api/health',(req,res)=>res.json({status:'OK',message:'Server is healthy'}));
registerAuth(app);
const customerRoutes = require("./routers/customerRoutes");
const loanRoutes = require("./routers/loanRoutes");
const loanProductRoutes = require("./routers/loanProductRoutes");
const trashRoutes = require("./routers/trashRoutes");
const userRoutes = require("./routers/userRoutes");
const dashboardRoutes = require("./routers/dashboardRoutes");
app.use("/api/customers", customerRoutes);
app.use("/api/loans", loanRoutes);
app.use("/api/loan-products", loanProductRoutes);
app.use("/api/trash", trashRoutes);
app.use("/api/users", userRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/loan-approvals", require("./routers/loanApprovalRoutes"));
app.use("/api/loan-disbursements", require("./routers/loanDisbursementRoutes"));
app.use("/api/loan-repayment-schedules", require("./routers/loanRepaymentRoutes"));
app.use("/api/loan-collections", require("./routers/loanCollectionRoutes"));
app.use("/api/due-payments", require("./routers/duePaymentRoutes"));
app.use("/api/transactions", require("./routers/transactionRoutes"));
app.use("/api/expenses", require("./routers/expenseRoutes"));
app.use("/api/reports", require("./routers/reportRoutes"));
app.get("/api/db-health", async (req, res) => {
    try {
        await db.query("SELECT 1");
        res.json({ status: "OK", message: "MySQL database connected successfully" });
    } catch (error) {
        console.error("Database error:", error.code);
        res.status(503).json({ status: "ERROR", message: "MySQL database connection failed" });
    }
});
async function startServer() {
    console.log(`Running pending migrations for ${process.env.DB_NAME} before startup...`);
    await runMigrations();

    app.listen(PORT, process.env.HOST || "127.0.0.1", () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });
}

startServer().catch(error => {
    console.error("Backend startup failed:", error.message);
    process.exitCode = 1;
});

