
// =============================================
// PERFUME STORE - COMPLETE BACKEND SERVER
// Node.js + Express + MySQL
// Admin Login + Sessions + Product Management
// Order Management + Customer Management
// Telebirr & CBE Birr DEMO PAYMENT
// =============================================

const express = require("express");
const path = require("path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");
const multer = require("multer");
const fs = require("fs");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const crypto = require("crypto");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// =============================================
// PAYMENT CONFIGURATION - DEMO ONLY
// =============================================

const PAYMENT_MODE = (
    process.env.PAYMENT_MODE || "DEMO"
).trim().toUpperCase();

const TELEBIRR_ENABLED =
    process.env.TELEBIRR_ENABLED === "true";

const CBE_BIRR_ENABLED =
    process.env.CBE_BIRR_ENABLED === "true";

// Real payment is not integrated yet.
if (PAYMENT_MODE !== "DEMO") {
    throw new Error(
        "LIVE payment mode is not available yet. Use PAYMENT_MODE=DEMO."
    );
}

console.log("-----------------------------------");
console.log("PAYMENT CONFIGURATION");
console.log("Payment Mode:", PAYMENT_MODE);
console.log("Telebirr Live Enabled:", TELEBIRR_ENABLED);
console.log("CBE Birr Live Enabled:", CBE_BIRR_ENABLED);
console.log("-----------------------------------");

// =============================================
// 1. MYSQL DATABASE CONNECTION
// =============================================

const db = mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 3308,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "perfume_db",
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

async function connectDB() {
    try {
        const connection = await db.getConnection();
        console.log("MySQL Database Connected Successfully!");
        connection.release();
    } catch (error) {
        console.error("MySQL Connection Failed:", error.message);
        throw error;
    }
}

// =============================================
// 2. GENERAL MIDDLEWARE
// =============================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// =============================================
// 3. SESSION MIDDLEWARE
// =============================================

app.use(session({
    name: "perfume_admin_session",
    secret: process.env.SESSION_SECRET ||
        "temporary-local-development-secret-change-this",
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        maxAge: 2 * 60 * 60 * 1000
    }
}));

// =============================================
// 4. ADMIN AUTHENTICATION MIDDLEWARE
// =============================================

function requireAdmin(req, res, next) {

    res.set({
        "Cache-Control": "no-store, no-cache, must-revalidate, private",
        "Pragma": "no-cache",
        "Expires": "0"
    });

    if (req.session && req.session.adminId) {
        return next();
    }

    if (req.originalUrl.startsWith("/api/")) {
        return res.status(401).json({
            success: false,
            message: "Please log in as administrator."
        });
    }

    return res.redirect("/admin/login.html");
}
// =============================================
// 5. ADMIN LOGIN - DEBUG VERSION
// =============================================

app.post("/api/admin/login", async (req, res) => {

    console.log("ADMIN LOGIN REQUEST RECEIVED");

    try {

        const { username, password } = req.body || {};

        console.log("Username received:", Boolean(username));
        console.log("Password received:", Boolean(password));

        if (
            typeof username !== "string" ||
            typeof password !== "string" ||
            !username.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter username and password."
            });
        }

        console.log("Checking admin in MySQL...");

        const [admins] = await db.query(
            `SELECT id, username, password
             FROM admins
             WHERE username = ?
             LIMIT 1`,
            [username.trim()]
        );

        console.log("Admin records found:", admins.length);

        if (admins.length === 0) {
            return res.status(401).json({
                success: false,
                message: "Invalid username or password."
            });
        }

        const admin = admins[0];

        const passwordMatches = await bcrypt.compare(
            password,
            admin.password
        );

        if (!passwordMatches) {
            return res.status(401).json({
                success: false,
                message: "Invalid username or password."
            });
        }

        console.log("Password verified. Creating session...");

        req.session.regenerate((error) => {

            if (error) {
                console.error("SESSION REGENERATION ERROR:", error);

                return res.status(500).json({
                    success: false,
                    message: "Could not create login session."
                });
            }

            req.session.adminId = admin.id;
            req.session.adminUsername = admin.username;

            req.session.save((saveError) => {

                if (saveError) {
                    console.error("SESSION SAVE ERROR:", saveError);

                    return res.status(500).json({
                        success: false,
                        message: "Could not save login session."
                    });
                }

                console.log("ADMIN LOGIN SUCCESSFUL");

                return res.status(200).json({
                    success: true,
                    message: "Login successful!",
                    username: admin.username
                });

            });

        });

    } catch (error) {

        console.error("ADMIN LOGIN ERROR:", error);

        if (!res.headersSent) {
            return res.status(500).json({
                success: false,
                message: "Server error during login."
            });
        }

    }

});

// =============================================
// 6. CHECK ADMIN SESSION
// =============================================

app.get("/api/admin/me", requireAdmin, (req, res) => {
    res.json({
        success: true,
        username: req.session.adminUsername
    });
});

// =============================================
// 7. ADMIN LOGOUT
// =============================================

app.post("/api/admin/logout", (req, res) => {
    if (!req.session) {
        res.clearCookie("perfume_admin_session", {
            path: "/"
        });

        return res.json({
            success: true,
            message: "Logged out successfully."
        });
    }

    req.session.destroy((error) => {
        if (error) {
            console.error("Logout error:", error);

            return res.status(500).json({
                success: false,
                message: "Could not log out."
            });
        }

        res.clearCookie("perfume_admin_session", {
            path: "/"
        });

        return res.json({
            success: true,
            message: "Logged out successfully."
        });
    });
});

// =============================================
// 8. IMAGE UPLOAD CONFIGURATION
// =============================================

const uploadFolder = path.join(
    __dirname,
    "public",
    "uploads"
);

if (!fs.existsSync(uploadFolder)) {
    fs.mkdirSync(uploadFolder, { recursive: true });
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, uploadFolder);
    },

    filename: function (req, file, cb) {
        const extension = path.extname(file.originalname).toLowerCase();

        const uniqueName =
            Date.now() + "-" +
            Math.round(Math.random() * 1e9) +
            extension;

        cb(null, uniqueName);
    }
});

const upload = multer({
    storage: storage,

    limits: {
        fileSize: 5 * 1024 * 1024
    },

    fileFilter: function (req, file, cb) {
        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error(
                "Only JPG, PNG, and WEBP images are allowed."
            ));
        }
    }
});

// =============================================
// 9. DELETE UPLOADED IMAGE
// =============================================

function deleteUploadedImage(imagePath) {
    if (!imagePath) return;

    const filename = path.basename(imagePath);
    const fullPath = path.join(uploadFolder, filename);

    fs.unlink(fullPath, (error) => {
        if (error && error.code !== "ENOENT") {
            console.error(
                "Image deletion error:",
                error.message
            );
        }
    });
}

// =============================================
// 10. FRONTEND FILES AND ADMIN PROTECTION
// =============================================

// Public admin login page
app.get("/admin/login.html", (req, res) => {
    res.sendFile(
        path.join(__dirname, "public", "admin", "login.html")
    );
});

// Admin home
app.get("/admin", (req, res) => {
    res.redirect("/admin/login.html");
});

// Protect admin pages
app.use(
    "/admin",
    requireAdmin,
    express.static(
        path.join(__dirname, "public", "admin")
    )
);

// Public website files
app.use(
    express.static(path.join(__dirname, "public"))
);

// Home page
app.get("/", (req, res) => {
    res.sendFile(
        path.join(__dirname, "public", "index.html")
    );
});

// =============================================
// 11. TEST API
// =============================================

app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "Perfume Store API is working!"
    });
});

app.get("/api/database", async (req, res) => {
    try {
        await db.query("SELECT 1");

        res.json({
            success: true,
            message: "MySQL Database Connected Successfully!"
        });

    } catch (error) {
        console.error("Database test error:", error);

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// =============================================
// 12 GET ALL PRODUCTS - PUBLIC API
// =============================================

app.get("/api/products", async (req, res) => {
    console.log("GET /api/products REQUEST RECEIVED");

    try {
        const [products] = await db.query(
            "SELECT * FROM products ORDER BY id DESC"
        );

        return res.status(200).json({
            success: true,
            products: products
        });

    } catch (error) {
        console.error("GET PRODUCTS ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to load products."
        });
    }
});

// =============================================
// 13. ADD NEW PRODUCT - ADMIN ONLY
// =============================================

app.post(
    "/api/products",
    requireAdmin,
    upload.single("image"),
    async (req, res) => {
        try {
            const {
                product_name,
                category,
                price30,
                price50,
                price100
            } = req.body;

            if (
                !product_name ||
                !category ||
                price30 === undefined ||
                price50 === undefined ||
                price100 === undefined ||
                !req.file
            ) {
                if (req.file) {
                    deleteUploadedImage(req.file.filename);
                }

                return res.status(400).json({
                    success: false,
                    message: "Please complete all product fields and select an image."
                });
            }

            const prices = [
                Number(price30),
                Number(price50),
                Number(price100)
            ];

            if (
                prices.some(
                    price => !Number.isFinite(price) || price < 0
                )
            ) {
                deleteUploadedImage(req.file.filename);

                return res.status(400).json({
                    success: false,
                    message: "Please enter valid product prices."
                });
            }

            const image = "uploads/" + req.file.filename;

            const [result] = await db.query(
                `INSERT INTO products
                (product_name, category, price30, price50, price100, image)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    product_name.trim(),
                    category,
                    prices[0],
                    prices[1],
                    prices[2],
                    image
                ]
            );

            res.status(201).json({
                success: true,
                message: "Product added successfully!",
                productId: result.insertId
            });

        } catch (error) {
            if (req.file) {
                deleteUploadedImage(req.file.filename);
            }

            console.error("Add product error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to add product."
            });
        }
    }
);

// =============================================
// 14. UPDATE PRODUCT - ADMIN ONLY
// =============================================

app.put(
    "/api/products/:id",
    requireAdmin,
    upload.single("image"),
    async (req, res) => {
        try {
            const id = Number(req.params.id);

            if (!Number.isInteger(id) || id <= 0) {
                if (req.file) {
                    deleteUploadedImage(req.file.filename);
                }

                return res.status(400).json({
                    success: false,
                    message: "Invalid product ID."
                });
            }

            const {
                product_name,
                category,
                price30,
                price50,
                price100
            } = req.body;

            if (
                !product_name ||
                !category ||
                price30 === undefined ||
                price50 === undefined ||
                price100 === undefined
            ) {
                if (req.file) {
                    deleteUploadedImage(req.file.filename);
                }

                return res.status(400).json({
                    success: false,
                    message: "Please complete all product fields."
                });
            }

            const prices = [
                Number(price30),
                Number(price50),
                Number(price100)
            ];

            if (
                prices.some(
                    price => !Number.isFinite(price) || price < 0
                )
            ) {
                if (req.file) {
                    deleteUploadedImage(req.file.filename);
                }

                return res.status(400).json({
                    success: false,
                    message: "Please enter valid product prices."
                });
            }

            const [existing] = await db.query(
                "SELECT * FROM products WHERE id = ?",
                [id]
            );

            if (existing.length === 0) {
                if (req.file) {
                    deleteUploadedImage(req.file.filename);
                }

                return res.status(404).json({
                    success: false,
                    message: "Product not found."
                });
            }

            let image = existing[0].image;

            if (req.file) {
                image = "uploads/" + req.file.filename;
            }

            await db.query(
                `UPDATE products
                 SET product_name = ?,
                     category = ?,
                     price30 = ?,
                     price50 = ?,
                     price100 = ?,
                     image = ?
                 WHERE id = ?`,
                [
                    product_name.trim(),
                    category,
                    prices[0],
                    prices[1],
                    prices[2],
                    image,
                    id
                ]
            );

            if (req.file) {
                deleteUploadedImage(existing[0].image);
            }

            res.json({
                success: true,
                message: "Product updated successfully!"
            });

        } catch (error) {
            if (req.file) {
                deleteUploadedImage(req.file.filename);
            }

            console.error("Update product error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to update product."
            });
        }
    }
);

// =============================================
// 15. DELETE PRODUCT - ADMIN ONLY
// =============================================

app.delete(
    "/api/products/:id",
    requireAdmin,
    async (req, res) => {
        try {
            const id = Number(req.params.id);

            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product ID."
                });
            }

            const [products] = await db.query(
                "SELECT image FROM products WHERE id = ?",
                [id]
            );

            if (products.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found."
                });
            }

            await db.query(
                "DELETE FROM products WHERE id = ?",
                [id]
            );

            deleteUploadedImage(products[0].image);

            res.json({
                success: true,
                message: "Product deleted successfully!"
            });

        } catch (error) {
            console.error("Delete product error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to delete product."
            });
        }
    }
);

// =============================================
// 16. PLACE ORDER WITH DEMO PAYMENT - PUBLIC
// =============================================

app.post("/api/orders", async (req, res) => {
    try {
        // Only DEMO payment is currently supported.
        if (PAYMENT_MODE !== "DEMO") {
            return res.status(503).json({
                success: false,
                message: "Real payment integration is not available yet."
            });
        }

        const {
            customer_name,
            phone,
            address,
            perfume,
            size_ml,
            price,
            payment_method
        } = req.body;

        // Validate customer and order details
        if (
            typeof customer_name !== "string" ||
            typeof phone !== "string" ||
            typeof address !== "string" ||
            typeof perfume !== "string" ||
            !customer_name.trim() ||
            !phone.trim() ||
            !address.trim() ||
            !perfume.trim() ||
            !size_ml ||
            price === undefined
        ) {
            return res.status(400).json({
                success: false,
                message: "Please complete all order fields."
            });
        }

        // Validate payment method
        const allowedPaymentMethods = [
            "Telebirr",
            "CBE Birr"
        ];

        if (!allowedPaymentMethods.includes(payment_method)) {
            return res.status(400).json({
                success: false,
                message: "Please select Telebirr or CBE Birr."
            });
        }

        // Validate perfume size
        const size = String(size_ml)
            .replace(/\s+/g, "")
            .toUpperCase();

        const sizeColumn = {
            "30ML": "price30",
            "50ML": "price50",
            "100ML": "price100"
        }[size];

        if (!sizeColumn) {
            return res.status(400).json({
                success: false,
                message: "Invalid perfume size."
            });
        }

        // Validate submitted price
        const selectedPrice = Number(price);

        if (
            !Number.isFinite(selectedPrice) ||
            selectedPrice <= 0
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid order price."
            });
        }

        // Get actual product price from MySQL
        const [products] = await db.query(
            `SELECT product_name, ${sizeColumn} AS product_price
             FROM products
             WHERE product_name = ?
             LIMIT 1`,
            [perfume.trim()]
        );

        if (products.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Selected perfume was not found."
            });
        }

        const databasePrice = Number(
            products[0].product_price
        );

        // Verify submitted price against database price
        if (
            !Number.isFinite(databasePrice) ||
            databasePrice <= 0 ||
            Math.abs(databasePrice - selectedPrice) > 0.01
        ) {
            return res.status(400).json({
                success: false,
                message: "The selected price does not match the product price."
            });
        }

        // Generate demo transaction reference
        const transactionReference =
            "DEMO-" +
            crypto.randomBytes(6)
                .toString("hex")
                .toUpperCase();

        // Academic demo payment only
        const paymentStatus = "Demo Paid";

        // Save order and demo payment in MySQL
        const [result] = await db.query(
            `INSERT INTO orders
            (
                customer_name,
                phone,
                address,
                perfume,
                size_ml,
                price,
                status,
                payment_method,
                payment_status,
                transaction_reference
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                customer_name.trim(),
                phone.trim(),
                address.trim(),
                perfume.trim(),
                size,
                databasePrice,
                "Pending",
                payment_method,
                paymentStatus,
                transactionReference
            ]
        );

        return res.status(201).json({
            success: true,
            message: "Demo payment successful! Your order has been placed.",
            orderId: result.insertId,
            paymentMode: PAYMENT_MODE,
            paymentMethod: payment_method,
            paymentStatus: paymentStatus,
            transactionReference: transactionReference,
            amount: databasePrice
        });

    } catch (error) {
        console.error("Place order/payment error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to place order and process demo payment."
        });
    }
});

// =============================================
// 17. GET ALL ORDERS - ADMIN ONLY
// =============================================

app.get(
    "/api/orders",
    requireAdmin,
    async (req, res) => {
        try {
            const [orders] = await db.query(
                "SELECT * FROM orders ORDER BY id DESC"
            );

            res.json({
                success: true,
                orders: orders
            });

        } catch (error) {
            console.error("Get orders error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to load orders."
            });
        }
    }
);

// =============================================
// 18. UPDATE ORDER STATUS - ADMIN ONLY
// =============================================

app.put(
    "/api/orders/:id/status",
    requireAdmin,
    async (req, res) => {
        try {
            const id = Number(req.params.id);
            const { status } = req.body;

            const allowedStatuses = [
                "Pending",
                "Processing",
                "Delivered",
                "Cancelled"
            ];

            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order ID."
                });
            }

            if (!allowedStatuses.includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order status."
                });
            }

            const [result] = await db.query(
                "UPDATE orders SET status = ? WHERE id = ?",
                [status, id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Order not found."
                });
            }

            res.json({
                success: true,
                message: "Order status updated successfully!",
                status: status
            });

        } catch (error) {
            console.error("Update order status error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to update order status."
            });
        }
    }
);

// =============================================
// 19. DELETE ORDER - ADMIN ONLY
// =============================================

app.delete(
    "/api/orders/:id",
    requireAdmin,
    async (req, res) => {
        try {
            const id = Number(req.params.id);

            if (!Number.isInteger(id) || id <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid order ID."
                });
            }

            const [result] = await db.query(
                "DELETE FROM orders WHERE id = ?",
                [id]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Order not found."
                });
            }

            res.json({
                success: true,
                message: "Order deleted successfully!"
            });

        } catch (error) {
            console.error("Delete order error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to delete order."
            });
        }
    }
);

// =============================================
// 20. GET ALL CUSTOMERS - ADMIN ONLY
// =============================================

app.get(
    "/api/customers",
    requireAdmin,
    async (req, res) => {
        try {
            const [customers] = await db.query(`
                SELECT
                    customer_name,
                    phone,
                    address,
                    COUNT(*) AS total_orders
                FROM orders
                GROUP BY customer_name, phone, address
                ORDER BY customer_name ASC
            `);

            res.json({
                success: true,
                customers: customers
            });

        } catch (error) {
            console.error("Customers error:", error);

            res.status(500).json({
                success: false,
                message: "Failed to load customers."
            });
        }
    }
);

// =============================================
// 21. ADMIN DASHBOARD STATISTICS
// =============================================

app.get(
    "/api/dashboard",
    requireAdmin,
    async (req, res) => {
        try {
            const [productResult] = await db.query(`
                SELECT COUNT(*) AS totalProducts
                FROM products
            `);

            const [orderResult] = await db.query(`
                SELECT COUNT(*) AS totalOrders
                FROM orders
            `);

            const [customerResult] = await db.query(`
                SELECT COUNT(*) AS totalCustomers
                FROM (
                    SELECT customer_name, phone, address
                    FROM orders
                    GROUP BY customer_name, phone, address
                ) AS customers
            `);

            const [salesResult] = await db.query(`
                SELECT COALESCE(SUM(price), 0) AS totalSales
                FROM orders
                WHERE status = 'Delivered'
            `);

            res.json({
                success: true,
                statistics: {
                    totalProducts: Number(
                        productResult[0].totalProducts
                    ),
                    totalOrders: Number(
                        orderResult[0].totalOrders
                    ),
                    totalCustomers: Number(
                        customerResult[0].totalCustomers
                    ),
                    totalSales: Number(
                        salesResult[0].totalSales
                    )
                }
            });

        } catch (error) {
            console.error(
                "Dashboard statistics error:",
                error
            );

            res.status(500).json({
                success: false,
                message: "Failed to load dashboard statistics."
            });
        }
    }
);

// =============================================
// 22. 404 HANDLER
// =============================================

app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: "API or page not found."
    });
});

// =============================================
// 23. ERROR HANDLER
// =============================================

app.use((error, req, res, next) => {
    console.error("Server error:", error);

    if (error instanceof multer.MulterError) {
        return res.status(400).json({
            success: false,
            message: error.message
        });
    }

    res.status(500).json({
        success: false,
        message: error.message ||
            "Internal server error."
    });
});

// =============================================
// 24. START SERVER
// =============================================

async function startServer() {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log("-----------------------------------");
            console.log("PERFUME STORE SERVER STARTED");
            console.log("-----------------------------------");
            console.log(`Home: http://localhost:${PORT}`);
            console.log(`Products: http://localhost:${PORT}/products.html`);
            console.log(`Admin: http://localhost:${PORT}/admin/login.html`);
            console.log(`Database: http://localhost:${PORT}/api/database`);
            console.log("-----------------------------------");
        });

    } catch (error) {
        console.error(
            "Server could not start:",
            error.message
        );

        process.exit(1);
    }
}

startServer();
