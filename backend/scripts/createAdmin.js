const db = require("../config/db");
const account = require("../auth/local-account.json");

async function createAdmin() {
    try {
        const [users] = await db.execute(
            "SELECT id FROM users WHERE username = ?",
            [account.username]
        );

        if (users.length > 0) {
            console.log("User already exists.");
            return;
        }

        await db.execute(
            `INSERT INTO users
            (
                username,
                password_hash,
                password_salt,
                full_name,
                role,
                status
            )
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                account.username,
                account.hash,
                account.salt,
                "Jijendran",
                "ADMIN",
                "ACTIVE"
            ]
        );

        console.log("Admin user created successfully.");

    } catch (error) {
        console.error("Error:", error.code || error.message);
        process.exitCode = 1;

    } finally {
        await db.end();
    }
}

createAdmin();