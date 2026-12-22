const express = require("express");
const { randomBytes, scrypt } = require("node:crypto");
const { promisify } = require("node:util");
const db = require("../config/db");
const { requireAuth, revokeUserSessions } = require("../auth/session");
const { modules: validModules, actions: validActions } = require("../auth/modules");

const router = express.Router();
const derive = promisify(scrypt);

function normalizeModuleAccess(moduleInput, permissionInput) {
    if (!Array.isArray(moduleInput) || moduleInput.some(key => !validModules.includes(key))) return null;
    if (permissionInput === undefined) {
        return {
            modules: [...new Set(moduleInput)],
            permissions: Object.fromEntries([...new Set(moduleInput)].map(key => [key, ["view"]]))
        };
    }
    if (!permissionInput || typeof permissionInput !== "object" || Array.isArray(permissionInput)) return null;
    const permissions = {};
    for (const [moduleKey, selectedActions] of Object.entries(permissionInput)) {
        if (!validModules.includes(moduleKey) || !Array.isArray(selectedActions) || selectedActions.some(action => !validActions.includes(action))) return null;
        const uniqueActions = [...new Set(selectedActions)];
        if (uniqueActions.some(action => action !== "view") && !uniqueActions.includes("view")) return null;
        if (uniqueActions.length) permissions[moduleKey] = uniqueActions;
    }
    const permittedModules = Object.keys(permissions).filter(key => permissions[key].includes("view")).sort();
    if (permittedModules.join("|") !== [...new Set(moduleInput)].sort().join("|")) return null;
    return { modules: permittedModules, permissions };
}

async function replaceModuleAccess(connection, userId, modules, permissions) {
    await connection.execute("DELETE FROM user_module_access WHERE user_id = ?", [userId]);
    await connection.execute("DELETE FROM user_module_permissions WHERE user_id = ?", [userId]);
    if (modules.length) {
        const modulePlaceholders = modules.map(() => "(?, ?)").join(", ");
        await connection.execute(
            `INSERT INTO user_module_access (user_id, module_key) VALUES ${modulePlaceholders}`,
            modules.flatMap(key => [userId, key])
        );
    }
    const permissionValues = Object.entries(permissions).flatMap(([moduleKey, selectedActions]) =>
        selectedActions.map(action => [userId, moduleKey, action])
    );
    if (permissionValues.length) {
        await connection.execute(
            `INSERT INTO user_module_permissions (user_id, module_key, action_key) VALUES ${permissionValues.map(() => "(?, ?, ?)").join(", ")}`,
            permissionValues.flat()
        );
    }
}

router.use(requireAuth, (req, res, next) => {
    if (req.user.role !== "ADMIN") {
        return res.status(403).json({ message: "Admin access required." });
    }
    next();
});

router.get("/", async (_req, res) => {
    try {
        const [users] = await db.execute(
            `SELECT id, username, full_name, role, status, created_at
             FROM users ORDER BY id DESC`
        );
        let moduleRows = [];
        let permissionRows = [];
        try {
            [moduleRows] = await db.execute("SELECT user_id, module_key FROM user_module_access");
            [permissionRows] = await db.execute("SELECT user_id, module_key, action_key FROM user_module_permissions");
        } catch (error) {
            if (error.code !== "ER_NO_SUCH_TABLE") throw error;
            console.warn("User module access migration is pending; returning existing accounts with safe fallback access.");
        }
        const accessByUser = new Map();
        for (const row of moduleRows) {
            const assigned = accessByUser.get(String(row.user_id)) || [];
            assigned.push(row.module_key);
            accessByUser.set(String(row.user_id), assigned);
        }
        const permissionsByUser = new Map();
        for (const row of permissionRows) {
            const permissions = permissionsByUser.get(String(row.user_id)) || {};
            (permissions[row.module_key] ||= []).push(row.action_key);
            permissionsByUser.set(String(row.user_id), permissions);
        }
        res.json(users.map(user => ({
            ...user,
            modules: user.role === "ADMIN" ? validModules : accessByUser.get(String(user.id)) || ["dashboard"],
            permissions: user.role === "ADMIN"
                ? Object.fromEntries(validModules.map(key => [key, [...validActions]]))
                : permissionsByUser.get(String(user.id)) || {}
        })));
    } catch (error) {
        console.error("User fetch error:", error.code);
        const message = "Could not load users from the database.";
        res.status(500).json({ message });
    }
});

router.post("/", async (req, res) => {
    const { username, full_name, password, role = "STAFF", status = "ACTIVE" } = req.body || {};
    const access = normalizeModuleAccess(req.body?.modules === undefined ? ["dashboard"] : req.body.modules, req.body?.permissions);
    if (!access) {
        return res.status(400).json({ message: "Choose valid module access options." });
    }
    const { modules: assignedModules, permissions } = access;
    if (role === "STAFF" && assignedModules.length === 0) {
        return res.status(400).json({ message: "Choose at least one module for a staff account." });
    }
    if (
        typeof username !== "string" || !/^[A-Za-z0-9._-]{3,100}$/.test(username.trim()) ||
        typeof full_name !== "string" || !full_name.trim() || full_name.trim().length > 150 ||
        typeof password !== "string" || password.length < 8 || password.length > 256 ||
        !["ADMIN", "STAFF"].includes(role) ||
        !["ACTIVE", "INACTIVE"].includes(status)
    ) {
        return res.status(400).json({ message: "Enter a valid name, username, role, and password (8–256 characters)." });
    }

    try {
        const salt = randomBytes(16).toString("hex");
        const hash = await derive(password, salt, 64, {
            N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024
        });
        const connection = await db.getConnection();
        let result;
        try {
            await connection.beginTransaction();
            const [inserted] = await connection.execute(
                `INSERT INTO users (username, password_hash, password_salt, full_name, role, status)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [username.trim(), hash.toString("hex"), salt, full_name.trim(), role, status]
            );
            result = inserted;
            await replaceModuleAccess(connection, inserted.insertId, assignedModules, permissions);
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        res.status(201).json({ id: result.insertId, username: username.trim(), full_name: full_name.trim(), role, status });
    } catch (error) {
        console.error("User create error:", error.code);
        const missingModules = error.code === "ER_NO_SUCH_TABLE";
        res.status(error.code === "ER_DUP_ENTRY" ? 409 : missingModules ? 503 : 500).json({
            message: error.code === "ER_DUP_ENTRY"
                ? "That username is already in use."
                : missingModules
                    ? "User module access table is missing. Apply backend/migrations/003_create_user_module_access.sql as a MySQL administrator. No user was saved."
                    : "Could not create user."
        });
    }
});

router.put("/:id", async (req, res) => {
    const id = Number(req.params.id);
    const { username, full_name, role, status, password } = req.body || {};
    const access = normalizeModuleAccess(req.body?.modules === undefined ? ["dashboard"] : req.body.modules, req.body?.permissions);
    if (!access) {
        return res.status(400).json({ message: "Choose valid module access options." });
    }
    const { modules: assignedModules, permissions } = access;
    if (role === "STAFF" && assignedModules.length === 0) {
        return res.status(400).json({ message: "Choose at least one module for a staff account." });
    }
    if (
        !Number.isSafeInteger(id) || id < 1 ||
        typeof username !== "string" || !/^[A-Za-z0-9._-]{3,100}$/.test(username.trim()) ||
        typeof full_name !== "string" || !full_name.trim() || full_name.trim().length > 150 ||
        !["ADMIN", "STAFF"].includes(role) ||
        !["ACTIVE", "INACTIVE"].includes(status) ||
        (password !== undefined && (typeof password !== "string" || password.length < 8 || password.length > 256))
    ) {
        return res.status(400).json({ message: "Enter a valid name, username, and role." });
    }
    if (id === Number(req.user.id) && (role !== "ADMIN" || status !== "ACTIVE")) {
        return res.status(400).json({ message: "You cannot remove your own admin access or deactivate your account." });
    }
    try {
        const [targets] = await db.execute("SELECT id, role, status FROM users WHERE id = ?", [id]);
        const target = targets[0];
        if (!target) return res.status(404).json({ message: "User not found." });
        if (target.status === "ACTIVE" && target.role === "ADMIN" && (role !== "ADMIN" || status !== "ACTIVE")) {
            const [admins] = await db.execute("SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
            if (Number(admins[0].total) <= 1) {
                return res.status(400).json({ message: "Keep at least one active admin account." });
            }
        }
        let salt;
        let hash;
        if (password) {
            salt = randomBytes(16).toString("hex");
            hash = await derive(password, salt, 64, {
                N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024
            });
        }
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            if (password) {
                await connection.execute(
                    "UPDATE users SET username = ?, full_name = ?, role = ?, status = ?, password_hash = ?, password_salt = ? WHERE id = ?",
                    [username.trim(), full_name.trim(), role, status, hash.toString("hex"), salt, id]
                );
            } else {
                await connection.execute("UPDATE users SET username = ?, full_name = ?, role = ?, status = ? WHERE id = ?", [username.trim(), full_name.trim(), role, status, id]);
            }
            await replaceModuleAccess(connection, id, assignedModules, permissions);
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        if (password || target.role !== "ADMIN") revokeUserSessions(id);
        if (target.status === "ACTIVE" && status === "INACTIVE") {
            revokeUserSessions(id);
        }
        res.json({ id, username: username.trim(), full_name: full_name.trim(), role, status, modules: role === "ADMIN" ? validModules : assignedModules });
    } catch (error) {
        console.error("User update error:", error.code);
        const missingModules = error.code === "ER_NO_SUCH_TABLE";
        res.status(error.code === "ER_DUP_ENTRY" ? 409 : missingModules ? 503 : 500).json({
            message: error.code === "ER_DUP_ENTRY"
                ? "That username is already in use."
                : missingModules
                    ? "User module access table is missing. Apply backend/migrations/003_create_user_module_access.sql as a MySQL administrator. No changes were saved."
                    : "Could not update user."
        });
    }
});

router.delete("/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
        return res.status(400).json({ message: "Choose a valid user." });
    }
    if (id === Number(req.user.id)) {
        return res.status(400).json({ message: "You cannot delete your own account." });
    }
    try {
        const [targets] = await db.execute("SELECT id, role, status FROM users WHERE id = ?", [id]);
        const target = targets[0];
        if (!target) return res.status(404).json({ message: "User not found." });
        if (target.role === "ADMIN" && target.status === "ACTIVE") {
            const [admins] = await db.execute("SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'");
            if (Number(admins[0].total) <= 1) {
                return res.status(400).json({ message: "Keep at least one active admin account." });
            }
        }
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            await connection.execute("DELETE FROM user_module_access WHERE user_id = ?", [id]);
            const [result] = await connection.execute("DELETE FROM users WHERE id = ?", [id]);
            if (!result.affectedRows) {
                await connection.rollback();
                return res.status(404).json({ message: "User not found." });
            }
            await connection.commit();
        } catch (error) {
            await connection.rollback();
            throw error;
        } finally {
            connection.release();
        }
        revokeUserSessions(id);
        res.json({ id, message: "User deleted." });
    } catch (error) {
        console.error("User delete error:", error.code);
        res.status(error.code === "ER_ROW_IS_REFERENCED_2" ? 409 : 500).json({
            message: error.code === "ER_ROW_IS_REFERENCED_2"
                ? "This user is linked to other records and cannot be deleted. Deactivate the account instead."
                : "Could not delete user."
        });
    }
});

module.exports = router;
