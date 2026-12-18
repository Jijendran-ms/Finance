const modules = [
    "dashboard",
    "customers",
    "loans",
    "collections",
    "goldLoans",
    "dues",
    "transactions",
    "expenses",
    "reports"
];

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

module.exports = { modules, requireModule, requireAnyModule };
