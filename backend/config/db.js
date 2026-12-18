
const mysql = require("mysql2/promise");
require("dotenv").config();

const db = mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 3308,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "Hagi@0012",
    database: process.env.DB_NAME || "perfume_db",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Test MySQL connection
async function connectDB() {
    const connection = await db.getConnection();

    try {
        await connection.ping();
        console.log("MySQL Database Connected Successfully!");
    } finally {
        connection.release();
    }
}

module.exports = { db, connectDB };
