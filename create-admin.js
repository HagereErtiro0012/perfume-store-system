
require("dotenv").config();

const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const readline = require("readline/promises");

async function main() {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    let connection;

    try {
        const username = (
            await rl.question("Enter admin username: ")
        ).trim();

        const password = await rl.question("Enter admin password: ");

        if (!username || password.length < 8) {
            throw new Error("Username is required. Password must be at least 8 characters.");
        }

        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME
        });

        const hashedPassword = await bcrypt.hash(password, 12);

        await connection.execute(
            `INSERT INTO admins (username, password)
             VALUES (?, ?)
             ON DUPLICATE KEY UPDATE password = VALUES(password)`,
            [username, hashedPassword]
        );

        console.log("\nAdmin account created successfully!");

    } catch (error) {
        console.error("\nError:", error.message);
    } finally {
        if (connection) await connection.end();
        rl.close();
    }
}

main();
