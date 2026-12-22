const {
    randomBytes,
    createHash,
    scrypt,
    timingSafeEqual
} = require("node:crypto");

const { promisify } = require("node:util");

const db = require("../config/db");
const { modules, actions } = require("./modules");

const derive = promisify(scrypt);

const sessions = new Map();
const attempts = new Map();

const cookieName = "sm_finance_session";

const duration = 8 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;

const cookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.FINANCE_HTTPS === "true",
    path: "/"
};

const tokenHash = (token) =>
    createHash("sha256")
        .update(token)
        .digest("hex");

async function loadModuleAccess(user) {
    try {
        const [rows] = await db.execute(
            "SELECT module_key FROM user_module_access WHERE user_id = ?",
            [user.id]
        );
        const assigned = rows.map(row => row.module_key);
        let permissionRows;
        try {
            [permissionRows] = await db.execute(
                "SELECT module_key, action_key FROM user_module_permissions WHERE user_id = ?",
                [user.id]
            );
        } catch (error) {
            if (error.code !== "ER_NO_SUCH_TABLE") throw error;
            return {
                modules: user.role === "ADMIN" ? modules : assigned,
                permissions: user.role === "ADMIN"
                    ? Object.fromEntries(modules.map(key => [key, actions]))
                    : Object.fromEntries(assigned.map(key => [key, actions]))
            };
        }
        const permissions = {};
        for (const row of permissionRows) {
            (permissions[row.module_key] ||= []).push(row.action_key);
        }
        return {
            modules: user.role === "ADMIN" ? modules : Object.keys(permissions).filter(key => permissions[key].includes("view")),
            permissions: user.role === "ADMIN"
                ? Object.fromEntries(modules.map(key => [key, actions]))
                : permissions,
            moduleAccessReady: true
        };
    } catch (error) {
        if (error.code !== "ER_NO_SUCH_TABLE") throw error;
        return {
            modules: user.role === "ADMIN" ? modules : ["dashboard"],
            permissions: user.role === "ADMIN"
                ? Object.fromEntries(modules.map(key => [key, actions]))
                : { dashboard: actions },
            moduleAccessReady: false
        };
    }
}

// READ SESSION TOKEN

function readToken(req) {
    const raw = (req.headers.cookie || "")
        .split(";")
        .map(item => item.trim())
        .find(item =>
            item.startsWith(cookieName + "=")
        );

    const token = raw?.slice(cookieName.length + 1);

    return /^[a-f0-9]{64}$/.test(token || "")
        ? token
        : null;
}

// GET SESSION

function getSession(req) {
    const token = readToken(req);

    if (!token) return null;

    const key = tokenHash(token);
    const session = sessions.get(key);

    if (!session || session.expires <= Date.now()) {
        sessions.delete(key);
        return null;
    }

    return session;
}

// AUTHENTICATION MIDDLEWARE

async function requireAuth(req, res, next) {
    const session = getSession(req);

    if (!session) {
        return res.status(401).json({
            message: "Sign in required."
        });
    }

    try {
        const [rows] = await db.execute(
            `SELECT id, username, full_name, role, status
             FROM users
             WHERE id = ?`,
            [session.userId]
        );

        const user = rows[0];

        if (!user || user.status !== "ACTIVE") {
            revoke(req);

            res.clearCookie(cookieName, cookieOptions);

            return res.status(401).json({
                message: "Sign in required."
            });
        }

        const moduleAccess = await loadModuleAccess(user);

        req.user = {
            id: user.id,
            username: user.username,
            full_name: user.full_name,
            role: user.role,
            ...moduleAccess
        };

        next();

    } catch (error) {
        console.error("Authentication DB error:", error.code);

        return res.status(503).json({
            message: "Authentication service unavailable."
        });
    }
}

// REMOVE SESSION

function revoke(req) {
    const token = readToken(req);

    if (token) {
        sessions.delete(tokenHash(token));
    }
}

function revokeUserSessions(userId) {
    for (const [key, session] of sessions) {
        if (String(session.userId) === String(userId)) {
            sessions.delete(key);
        }
    }
}

// AUTHENTICATION ROUTES

function registerAuth(app) {

    app.use("/api/auth", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        next();
    });

    // LOGIN API

    app.post("/api/auth/login", async (req, res) => {

        if (!req.is("application/json")) {
            return res.status(415).json({
                message: "JSON required."
            });
        }

        const ip = req.ip;
        const now = Date.now();

        let record = attempts.get(ip);

        if (!record || record.expires <= now) {
            record = {
                count: 0,
                expires: now + attemptWindow
            };

            attempts.set(ip, record);
        }

        if (record.count >= 5) {
            return res.status(429).json({
                message: "Too many attempts. Try again in 15 minutes."
            });
        }

        const { username, password } = req.body || {};

        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            !username.trim() ||
            !password ||
            username.length > 100 ||
            password.length > 256
        ) {
            return res.status(400).json({
                message: "Enter a valid username and password."
            });
        }

        try {

            // GET USER FROM MYSQL

            const [rows] = await db.execute(
                `SELECT
                    id,
                    username,
                    password_hash,
                    password_salt,
                    full_name,
                    role,
                    status
                 FROM users
                 WHERE username = ?
                 LIMIT 1`,
                [username.trim()]
            );

            const user = rows[0];

            const validHash = Boolean(
                user &&
                /^[a-f0-9]{128}$/i.test(user.password_hash) &&
                /^[a-f0-9]{32}$/i.test(user.password_salt)
            );

            // VERIFY PASSWORD

            const actualHash = await derive(
                password,
                validHash
                    ? user.password_salt
                    : "00000000000000000000000000000000",
                64,
                {
                    N: 32768,
                    r: 8,
                    p: 3,
                    maxmem: 64 * 1024 * 1024
                }
            );

            const storedHash = validHash
                ? Buffer.from(user.password_hash, "hex")
                : Buffer.alloc(64);

            const matchingPassword = timingSafeEqual(
                actualHash,
                storedHash
            );

            if (
                !validHash ||
                !matchingPassword ||
                user.status !== "ACTIVE"
            ) {
                record.count++;
                return res.status(401).json({
                    message: "Incorrect username or password."
                });
            }

            const moduleAccess = await loadModuleAccess(user);

            // CREATE LOGIN SESSION

            attempts.delete(ip);
            revoke(req);

            const token = randomBytes(32).toString("hex");

            sessions.set(tokenHash(token), {
                userId: user.id,
                expires: Date.now() + duration
            });

            res.cookie(cookieName, token, {
                ...cookieOptions,
                maxAge: duration
            });

            return res.json({
                id: user.id,
                username: user.username,
                full_name: user.full_name,
                role: user.role,
                ...moduleAccess
            });

        } catch (error) {

            console.error("Login DB error:", error.code);

            const message = error.code === "ER_ACCESS_DENIED_ERROR"
                ? "MySQL rejected the configured account. Check DB_USER, DB_PASSWORD, and local account grants in backend/.env."
                : error.code === "ER_NO_SUCH_TABLE"
                    ? "The users table is missing. Apply the users schema and create the admin account before signing in."
                : "Authentication service unavailable.";

            return res.status(503).json({
                message
            });
        }
    });

    // CURRENT LOGGED-IN USER

    app.get("/api/auth/me", requireAuth, (req, res) => {
        res.json(req.user);
    });

    // LOGOUT API

    app.post("/api/auth/logout", (req, res) => {

        if (!req.is("application/json")) {
            return res.status(415).json({
                message: "JSON required."
            });
        }

        revoke(req);

        res.clearCookie(cookieName, cookieOptions);

        res.json({
            message: "Signed out."
        });
    });
}

// REMOVE EXPIRED SESSIONS

const cleanup = setInterval(() => {

    const now = Date.now();

    for (const [key, value] of sessions) {
        if (value.expires <= now) {
            sessions.delete(key);
        }
    }

    for (const [key, value] of attempts) {
        if (value.expires <= now) {
            attempts.delete(key);
        }
    }

}, 60000);

cleanup.unref();

module.exports = {
    registerAuth,
    requireAuth,
    revokeUserSessions
};
