const { runMigrations } = require("./runner");

runMigrations().catch(error => {
    console.error("Database migration failed:", error.message);
    process.exitCode = 1;
});
