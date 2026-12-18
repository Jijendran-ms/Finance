const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const db = require("../config/db");

const migrationsDirectory = __dirname;

async function runMigrations() {
    const databaseName = process.env.DB_NAME;
    if (!databaseName) throw new Error("DB_NAME must be set before running migrations.");

    let connection;
    try {
        connection = await db.createMigrationConnection();
    } catch (error) {
        if (error.code === "ER_ACCESS_DENIED_ERROR") {
            throw new Error("The configured DB_USER account was rejected by MySQL. Check DB_USER, DB_PASSWORD, and its database grants.");
        }
        throw error;
    }
    const lockName = `finance_migrations_${createHash("sha256").update(databaseName).digest("hex").slice(0, 32)}`;
    let lockAcquired = false;

    try {
        const [lockRows] = await connection.query("SELECT GET_LOCK(?, 60) AS acquired", [lockName]);
        if (Number(lockRows[0]?.acquired) !== 1) {
            throw new Error("Could not acquire the database migration lock.");
        }
        lockAcquired = true;

        try {
            await connection.query(`
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    migration_id VARCHAR(255) NOT NULL PRIMARY KEY,
                    checksum CHAR(64) NOT NULL,
                    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            `);
        } catch (error) {
            const permissionError = [
                "ER_TABLEACCESS_DENIED_ERROR",
                "ER_DBACCESS_DENIED_ERROR",
                "ER_SPECIFIC_ACCESS_DENIED_ERROR"
            ].includes(error.code);
            if (permissionError) {
                throw new Error("DB_USER needs schema privileges. Run backend/scripts/mysql-access.sql in MySQL Workbench as a MySQL administrator, then restart the backend.");
            }
            throw error;
        }

        const filenames = (await fs.readdir(migrationsDirectory))
            .filter(filename => /^\d+_[\w.-]+\.sql$/.test(filename))
            .sort();

        for (const filename of filenames) {
            const filePath = path.join(migrationsDirectory, filename);
            const contents = await fs.readFile(filePath, "utf8");
            const checksum = createHash("sha256").update(contents).digest("hex");
            const [appliedRows] = await connection.execute(
                "SELECT checksum FROM schema_migrations WHERE migration_id = ?",
                [filename]
            );

            if (appliedRows.length) {
                if (appliedRows[0].checksum !== checksum) {
                    throw new Error(`Applied migration ${filename} was modified. Add a new migration file instead.`);
                }
                continue;
            }

            console.log(`Applying database migration ${filename}...`);
            try {
                await connection.query(contents);
            } catch (error) {
                const permissionError = [
                    "ER_TABLEACCESS_DENIED_ERROR",
                    "ER_DBACCESS_DENIED_ERROR",
                    "ER_SPECIFIC_ACCESS_DENIED_ERROR"
                ].includes(error.code);
                const detail = permissionError
                    ? "Check CREATE, ALTER, INDEX, REFERENCES, and data privileges for DB_USER."
                    : error.message;
                throw new Error(`Migration ${filename} failed (${error.code || "SQL error"}). ${detail}`);
            }
            await connection.execute(
                "INSERT INTO schema_migrations (migration_id, checksum) VALUES (?, ?)",
                [filename, checksum]
            );
            console.log(`Applied database migration ${filename}.`);
        }
    } finally {
        if (lockAcquired) {
            try {
                await connection.query("SELECT RELEASE_LOCK(?)", [lockName]);
            } catch (error) {
                console.error("Could not release database migration lock:", error.code);
            }
        }
        await connection.end();
    }
}

module.exports = { runMigrations };
