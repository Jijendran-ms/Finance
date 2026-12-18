const path = require("node:path");
const fs = require("node:fs");

require("dotenv").config({
    path: path.join(__dirname, "../.env")
});

const mysql = require("mysql2/promise");

const sslEnabled = /^(1|true|yes)$/i.test(process.env.DB_SSL || "false");
const caPath = process.env.DB_SSL_CA
    ? path.resolve(__dirname, process.env.DB_SSL_CA)
    : path.join(__dirname, "../certificates/ca.pem");

if (sslEnabled && !process.env.DB_SSL_CA && !fs.existsSync(caPath)) {
    throw new Error("DB_SSL=true requires backend/certificates/ca.pem or DB_SSL_CA");
}

const ssl = sslEnabled
    ? {
        ca: fs.readFileSync(caPath, "utf8"),
        rejectUnauthorized: true
    }
    : undefined;

// MySQL's sha256_password and caching_sha2_password plugins need either TLS,
// a pinned server key, or explicit public-key retrieval. Limit retrieval to
// loopback MySQL so this convenience cannot silently weaken remote connections.
const localDbHost = ["localhost", "127.0.0.1", "::1"].includes(
    (process.env.DB_HOST || "").toLowerCase()
);

const connectionOptions = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME,
    ssl,
    allowPublicKeyRetrieval: !sslEnabled && localDbHost,
    connectTimeout: 10000
};

const pool = mysql.createPool({
    ...connectionOptions,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

pool.createMigrationConnection = () => mysql.createConnection({
    ...connectionOptions,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true
});

module.exports = pool;
