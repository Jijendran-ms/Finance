const modules = [
    "dashboard",
    "customers",
    "loans",
    "loanApproval",
    "loanDisbursements",
    "repaymentSchedules",
    "loanProducts",
    "collections",
    "goldLoans",
    "dues",
    "transactions",
    "expenses",
    "reports",
    "trash"
];
const actions = ["view", "edit", "share", "delete"];

function requireModule(moduleKey) {
    return (req, res, next) => {
        if (req.user?.role === "ADMIN" || req.user?.modules?.includes(moduleKey)) {
            return next();
        }
        return res.status(403).json({ message: "You do not have access to this module." });
    };
}

function requireAnyModule(...moduleKeys) {
    return (req, res, next) => {
        if (req.user?.role === "ADMIN" || moduleKeys.some(key => req.user?.modules?.includes(key))) {
            return next();
        }
        return res.status(403).json({ message: "You do not have access to this module." });
    };
}

function requirePermission(moduleKey, action) {
    return (req, res, next) => {
        if (req.user?.role === "ADMIN" || req.user?.permissions?.[moduleKey]?.includes(action)) return next();
        return res.status(403).json({ message: `You do not have ${action} access to this module.` });
    };
}

function requireAnyPermission(action, ...moduleKeys) {
    return (req, res, next) => {
        if (req.user?.role === "ADMIN" || moduleKeys.some(key => req.user?.permissions?.[key]?.includes(action))) return next();
        return res.status(403).json({ message: `You do not have ${action} access to this module.` });
    };
}

module.exports = { modules, actions, requireModule, requireAnyModule, requirePermission, requireAnyPermission };
