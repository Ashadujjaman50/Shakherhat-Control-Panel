var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server.ts
var import_express10 = __toESM(require("express"), 1);
var import_path3 = __toESM(require("path"), 1);
var import_fs5 = __toESM(require("fs"), 1);
var import_cookie_parser = __toESM(require("cookie-parser"), 1);

// src/server/db.ts
var import_promise = __toESM(require("mysql2/promise"), 1);
var import_dotenv = __toESM(require("dotenv"), 1);

// src/server/utils/appPaths.ts
var import_fs = __toESM(require("fs"), 1);
var import_path = __toESM(require("path"), 1);
function uniqueDirs(dirs) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const dir of dirs) {
    if (!dir) continue;
    const resolved = import_path.default.resolve(dir);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      out.push(resolved);
    }
  }
  return out;
}
function getAppRootCandidates() {
  const currentDir = typeof __dirname !== "undefined" ? __dirname : process.cwd();
  const mainDir = typeof require !== "undefined" && require.main?.filename ? import_path.default.dirname(require.main.filename) : null;
  return uniqueDirs([
    process.cwd(),
    import_path.default.resolve(currentDir, ".."),
    mainDir,
    currentDir
  ]);
}
function resolveAppRoot() {
  const candidates = getAppRootCandidates();
  const markerMatch = candidates.find(
    (dir) => import_fs.default.existsSync(import_path.default.join(dir, "management_logs.sqlite")) || import_fs.default.existsSync(import_path.default.join(dir, ".env")) || import_fs.default.existsSync(import_path.default.join(dir, "app.cjs")) || import_fs.default.existsSync(import_path.default.join(dir, "package.json"))
  );
  return markerMatch || candidates[0] || process.cwd();
}
function resolveAppFile(fileName) {
  const candidates = getAppRootCandidates();
  const existing = candidates.find((dir) => import_fs.default.existsSync(import_path.default.join(dir, fileName)));
  if (existing) {
    return import_path.default.join(existing, fileName);
  }
  return import_path.default.join(resolveAppRoot(), fileName);
}

// src/server/db.ts
import_dotenv.default.config({ path: resolveAppFile(".env") });
var pool = import_promise.default.createPool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 3306,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  timezone: "+06:00",
  connectTimeout: 8e3,
  enableKeepAlive: true,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});
var mysqlState = {
  ok: null,
  error: null,
  latencyMs: null,
  lastCheckedAt: null
};
pool.on("connection", (connection) => {
  connection.query("SET time_zone = '+00:00'");
});
async function initDb() {
  const startedAt = Date.now();
  try {
    const connection = await pool.getConnection();
    try {
      await connection.ping();
      mysqlState.ok = true;
      mysqlState.error = null;
      mysqlState.latencyMs = Date.now() - startedAt;
      mysqlState.lastCheckedAt = (/* @__PURE__ */ new Date()).toISOString();
    } finally {
      connection.release();
    }
  } catch (error) {
    mysqlState.ok = false;
    mysqlState.error = error?.code ? `${error.code}: ${error.message}` : error?.message || String(error);
    mysqlState.latencyMs = Date.now() - startedAt;
    mysqlState.lastCheckedAt = (/* @__PURE__ */ new Date()).toISOString();
    console.warn("MySQL database initialization notice:", mysqlState.error);
  }
}
function getMysqlDiagnostics() {
  return { ...mysqlState };
}
var db_default = pool;

// src/server/sqlite.ts
var import_fs2 = __toESM(require("fs"), 1);
var import_node_module = require("node:module");
var import_path2 = __toESM(require("path"), 1);
var dbPath = resolveAppFile("management_logs.sqlite");
var dynamicRequire = typeof require === "function" ? require : (0, import_node_module.createRequire)(import_path2.default.resolve(resolveAppRoot(), "package.json"));
var dbInstance = null;
var sqliteState = {
  driver: "none",
  dbPath,
  betterSqliteError: null,
  nodeSqliteError: null,
  initialized: false
};
function sanitizeSqlParams(params) {
  return params.map((p) => {
    if (p === void 0) return null;
    if (typeof p === "boolean") return p ? 1 : 0;
    return p;
  });
}
function wrapNodeSqlite(syncDb) {
  return {
    exec(sql) {
      return syncDb.exec(sql);
    },
    prepare(sql) {
      const stmt = syncDb.prepare(sql);
      return {
        run(...params) {
          const info = stmt.run(...sanitizeSqlParams(params));
          return {
            changes: Number(info?.changes ?? 0),
            lastInsertRowid: Number(info?.lastInsertRowid ?? 0)
          };
        },
        get(...params) {
          const row = stmt.get(...sanitizeSqlParams(params));
          return row ? { ...row } : void 0;
        },
        all(...params) {
          const rows = stmt.all(...sanitizeSqlParams(params)) || [];
          return rows.map((r) => ({ ...r }));
        }
      };
    },
    close() {
      syncDb.close();
    }
  };
}
function getDb() {
  if (dbInstance) {
    return dbInstance;
  }
  const tryNodeSqlite = () => {
    try {
      const nodeSqlite = dynamicRequire("node:sqlite");
      if (nodeSqlite && typeof nodeSqlite.DatabaseSync === "function") {
        const syncDb = new nodeSqlite.DatabaseSync(dbPath);
        syncDb.exec("PRAGMA busy_timeout = 5000;");
        syncDb.prepare("SELECT 1").get();
        dbInstance = wrapNodeSqlite(syncDb);
        sqliteState.driver = "node:sqlite";
        sqliteState.nodeSqliteError = null;
        return dbInstance;
      }
      sqliteState.nodeSqliteError = "node:sqlite DatabaseSync is not available on this Node version.";
    } catch (err) {
      sqliteState.nodeSqliteError = err?.message || String(err);
      console.error("Failed to open SQLite with node:sqlite:", sqliteState.nodeSqliteError);
    }
    return null;
  };
  const tryBetterSqlite = () => {
    try {
      const BetterSqlite3 = dynamicRequire("better-sqlite3");
      const candidate = new BetterSqlite3(dbPath);
      candidate.exec("PRAGMA busy_timeout = 5000;");
      candidate.prepare("SELECT 1").get();
      dbInstance = candidate;
      sqliteState.driver = "better-sqlite3";
      sqliteState.betterSqliteError = null;
      return dbInstance;
    } catch (err) {
      sqliteState.betterSqliteError = err?.message || String(err);
      console.warn("better-sqlite3 unavailable, trying built-in node:sqlite:", sqliteState.betterSqliteError);
    }
    return null;
  };
  const opened = process.platform === "linux" ? tryNodeSqlite() || tryBetterSqlite() : tryBetterSqlite() || tryNodeSqlite();
  if (opened) {
    return opened;
  }
  throw new Error(
    `SQLite unavailable (better-sqlite3: ${sqliteState.betterSqliteError || "n/a"}; node:sqlite: ${sqliteState.nodeSqliteError || "n/a"})`
  );
}
function getSqliteDiagnostics() {
  const exists = import_fs2.default.existsSync(dbPath);
  const sizeBytes = exists ? import_fs2.default.statSync(dbPath).size : 0;
  let logsCount = null;
  let suppliersCount = null;
  let queryError = null;
  try {
    const db = getDb();
    const logsRow = db.prepare("SELECT COUNT(*) as c FROM pathao_api_logs").get();
    const supRow = db.prepare("SELECT COUNT(*) as c FROM suppliers").get();
    logsCount = Number(logsRow?.c ?? 0);
    suppliersCount = Number(supRow?.c ?? 0);
  } catch (err) {
    queryError = err?.message || String(err);
  }
  return {
    ok: queryError === null && sqliteState.driver !== "none",
    driver: sqliteState.driver,
    initialized: sqliteState.initialized,
    dbExists: exists,
    dbSizeBytes: sizeBytes,
    dbPath,
    appRoot: resolveAppRoot(),
    cwd: process.cwd(),
    nodeVersion: process.version,
    logsCount,
    suppliersCount,
    betterSqliteError: sqliteState.betterSqliteError,
    nodeSqliteError: sqliteState.nodeSqliteError,
    queryError
  };
}
function initSqliteDb() {
  try {
    const db = getDb();
    if (!db || typeof db.exec !== "function") return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS pathao_api_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        details TEXT,
        is_read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS pathao_credentials (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        is_sandbox BOOLEAN DEFAULT 1,
        client_id TEXT,
        secret_key TEXT,
        username TEXT,
        password TEXT,
        store_id TEXT,
        sandbox_client_id TEXT,
        sandbox_secret_key TEXT,
        sandbox_username TEXT,
        sandbox_password TEXT,
        sandbox_store_id TEXT,
        access_token TEXT,
        refresh_token TEXT,
        sandbox_access_token TEXT,
        sandbox_refresh_token TEXT
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        theme TEXT DEFAULT 'dark',
        marketing_cost_pct REAL NOT NULL DEFAULT 25,
        profit_margin_1_pct REAL NOT NULL DEFAULT 25,
        profit_margin_2_pct REAL NOT NULL DEFAULT 28,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS theme_settings (
        theme_mode TEXT PRIMARY KEY,
        primary_color TEXT,
        secondary_color TEXT,
        sidebar_color TEXT,
        header_color TEXT,
        background_color TEXT,
        surface_color TEXT,
        card_border_color TEXT,
        sidebar_border_color TEXT,
        header_border_color TEXT,
        text_color TEXT,
        success_color TEXT,
        warning_color TEXT,
        danger_color TEXT,
        info_color TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        name TEXT NOT NULL,
        expires_at DATETIME NOT NULL
      );

      CREATE TABLE IF NOT EXISTS courier_configs (
        provider TEXT PRIMARY KEY,
        api_key TEXT,
        secret_key TEXT,
        base_url TEXT,
        default_packaging_cost REAL DEFAULT 0,
        sender_id TEXT,
        extra_json TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_stock_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        items_json TEXT,
        note TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_item_edit_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        action TEXT NOT NULL,
        old_items_json TEXT,
        new_items_json TEXT,
        old_total REAL DEFAULT 0,
        new_total REAL DEFAULT 0,
        edited_by TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_exchanges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        order_code TEXT DEFAULT '',
        customer_name TEXT DEFAULT '',
        customer_phone TEXT DEFAULT '',
        previous_items_json TEXT NOT NULL DEFAULT '[]',
        new_items_json TEXT NOT NULL DEFAULT '[]',
        stock_adjustments_json TEXT NOT NULL DEFAULT '[]',
        previous_subtotal REAL NOT NULL DEFAULT 0,
        new_subtotal REAL NOT NULL DEFAULT 0,
        previous_discount REAL NOT NULL DEFAULT 0,
        new_discount REAL NOT NULL DEFAULT 0,
        shipping_cost REAL NOT NULL DEFAULT 0,
        previous_total REAL NOT NULL DEFAULT 0,
        new_total REAL NOT NULL DEFAULT 0,
        extra_payable REAL NOT NULL DEFAULT 0,
        extra_collected REAL NOT NULL DEFAULT 0,
        extra_payment_method TEXT DEFAULT '',
        extra_collected_at DATETIME,
        payment_status_snapshot TEXT DEFAULT '',
        exchange_note TEXT DEFAULT '',
        courier_provider TEXT DEFAULT '',
        courier_consignment_id TEXT DEFAULT '',
        courier_tracking_code TEXT DEFAULT '',
        courier_status TEXT DEFAULT '',
        courier_delivery_fee REAL DEFAULT 0,
        courier_booked_at DATETIME,
        created_by TEXT DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        order_code TEXT DEFAULT '',
        amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT DEFAULT 'cash',
        payment_date TEXT NOT NULL,
        note TEXT DEFAULT '',
        source TEXT DEFAULT 'manual',
        created_by TEXT DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_expenses (
        order_id TEXT PRIMARY KEY,
        courier_provider TEXT,
        delivery_fee REAL DEFAULT 0,
        return_fee REAL DEFAULT 0,
        packaging_cost REAL DEFAULT 0,
        other_cost REAL DEFAULT 0,
        is_return_loss INTEGER DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS operating_expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        expense_date TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        email TEXT DEFAULT '',
        address TEXT DEFAULT '',
        market TEXT DEFAULT '',
        note TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS purchase_orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        po_code TEXT DEFAULT '',
        supplier_name TEXT NOT NULL DEFAULT '',
        purchase_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ordered',
        note TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS product_purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        po_id INTEGER,
        order_code TEXT DEFAULT '',
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        variation TEXT DEFAULT '',
        items_json TEXT DEFAULT '[]',
        ordered_items_json TEXT DEFAULT '[]',
        supplier TEXT DEFAULT '',
        qty INTEGER NOT NULL DEFAULT 1,
        ordered_qty INTEGER NOT NULL DEFAULT 0,
        rate_per_pcs REAL NOT NULL DEFAULT 0,
        product_price_total REAL NOT NULL DEFAULT 0,
        discount_amount REAL NOT NULL DEFAULT 0,
        cn_courier_cost REAL NOT NULL DEFAULT 0,
        weight REAL NOT NULL DEFAULT 0,
        shipping_rate REAL NOT NULL DEFAULT 0,
        shipping_cost_total REAL NOT NULL DEFAULT 0,
        shipping_cost_per_product REAL NOT NULL DEFAULT 0,
        bd_transport_per_pc REAL NOT NULL DEFAULT 0,
        bd_transport_total REAL NOT NULL DEFAULT 0,
        packaging_per_pc REAL NOT NULL DEFAULT 0,
        packaging_total REAL NOT NULL DEFAULT 0,
        platform_charge_per_pc REAL NOT NULL DEFAULT 0,
        demurrage_charge_per_pc REAL NOT NULL DEFAULT 0,
        marketing_cost_per_product REAL NOT NULL DEFAULT 0,
        marketing_total REAL NOT NULL DEFAULT 0,
        sub_total REAL NOT NULL DEFAULT 0,
        final_per_product_cost REAL NOT NULL DEFAULT 0,
        profit_margin_25 REAL NOT NULL DEFAULT 0,
        profit_margin_28 REAL NOT NULL DEFAULT 0,
        final_price REAL NOT NULL DEFAULT 0,
        unit_cost REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        supplier_bill_amount REAL,
        supplier_bill_mode TEXT NOT NULL DEFAULT 'full_logistics',
        status TEXT NOT NULL DEFAULT 'active',
        order_status TEXT NOT NULL DEFAULT 'received',
        received_at DATETIME,
        qty_adjustment_note TEXT DEFAULT '',
        cancelled_at DATETIME,
        cancel_reason TEXT DEFAULT '',
        refund_amount REAL NOT NULL DEFAULT 0,
        purchase_date TEXT NOT NULL,
        synced_to_mysql INTEGER DEFAULT 1,
        note TEXT DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS purchase_qty_adjustments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        purchase_id INTEGER NOT NULL,
        previous_qty INTEGER NOT NULL DEFAULT 0,
        new_qty INTEGER NOT NULL DEFAULT 0,
        delta_qty INTEGER NOT NULL DEFAULT 0,
        previous_items_json TEXT DEFAULT '[]',
        new_items_json TEXT DEFAULT '[]',
        previous_total REAL NOT NULL DEFAULT 0,
        new_total REAL NOT NULL DEFAULT 0,
        stock_synced INTEGER DEFAULT 1,
        reason TEXT DEFAULT '',
        created_by TEXT DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS supplier_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        supplier_name TEXT NOT NULL DEFAULT '',
        po_id INTEGER,
        purchase_id INTEGER,
        order_code TEXT DEFAULT '',
        entry_type TEXT NOT NULL DEFAULT 'payment',
        amount REAL NOT NULL DEFAULT 0,
        payment_method TEXT DEFAULT 'cash',
        payment_date TEXT NOT NULL,
        note TEXT DEFAULT '',
        created_by TEXT DEFAULT 'admin',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS sms_campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        segment TEXT NOT NULL,
        message_template TEXT NOT NULL,
        recipient_count INTEGER NOT NULL DEFAULT 0,
        recipients_json TEXT,
        status TEXT DEFAULT 'queued',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS print_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        thermal_width_inch REAL NOT NULL DEFAULT 3.15,
        business_name TEXT DEFAULT '',
        address TEXT DEFAULT 'Ashuganj, Brahmanbaria',
        phone TEXT DEFAULT '01318140147',
        email TEXT DEFAULT 'shakherhat2024@gmail.com',
        footer_note TEXT DEFAULT 'Thank you for shopping with Shakherhat!',
        logo_data_url TEXT DEFAULT '',
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      INSERT OR IGNORE INTO print_settings (
        id, thermal_width_inch, business_name, address, phone, email, footer_note, logo_data_url
      ) VALUES (
        1, 3.15, '', 'Ashuganj, Brahmanbaria', '01318140147', 'shakherhat2024@gmail.com', 'Thank you for shopping with Shakherhat!', ''
      );
    `);
    const allThemeCols = [
      "primary_color",
      "secondary_color",
      "sidebar_color",
      "header_color",
      "background_color",
      "surface_color",
      "card_border_color",
      "sidebar_border_color",
      "header_border_color",
      "text_color",
      "success_color",
      "warning_color",
      "danger_color",
      "info_color"
    ];
    for (const col of allThemeCols) {
      try {
        db.exec(`ALTER TABLE theme_settings ADD COLUMN ${col} TEXT`);
      } catch {
      }
    }
    const orderExpenseCols = [
      "cod_commission REAL DEFAULT 0",
      "cod_commission_manual INTEGER DEFAULT 0",
      "customer_paid_delivery_fee REAL DEFAULT 0",
      "is_manual INTEGER DEFAULT 0",
      "pathao_store_id TEXT DEFAULT ''"
    ];
    for (const colDef of orderExpenseCols) {
      try {
        db.exec(`ALTER TABLE order_expenses ADD COLUMN ${colDef}`);
      } catch {
      }
    }
    const appCourierFeeCols = [
      "default_steadfast_delivery_fee REAL NOT NULL DEFAULT 115",
      "default_pathao_delivery_fee REAL NOT NULL DEFAULT 110",
      "default_pathao_return_fee REAL NOT NULL DEFAULT 60",
      "default_steadfast_return_fee REAL NOT NULL DEFAULT 0",
      "default_cod_commission_pct REAL NOT NULL DEFAULT 1"
    ];
    for (const colDef of appCourierFeeCols) {
      try {
        db.exec(`ALTER TABLE app_settings ADD COLUMN ${colDef}`);
      } catch {
      }
    }
    try {
      db.exec(`ALTER TABLE pathao_api_logs ADD COLUMN is_read INTEGER DEFAULT 0`);
    } catch {
    }
    const purchaseAlterCols = [
      ["order_code", "TEXT DEFAULT ''"],
      ["items_json", "TEXT DEFAULT '[]'"],
      ["rate_per_pcs", "REAL NOT NULL DEFAULT 0"],
      ["product_price_total", "REAL NOT NULL DEFAULT 0"],
      ["cn_courier_cost", "REAL NOT NULL DEFAULT 0"],
      ["weight", "REAL NOT NULL DEFAULT 0"],
      ["shipping_rate", "REAL NOT NULL DEFAULT 0"],
      ["shipping_cost_total", "REAL NOT NULL DEFAULT 0"],
      ["shipping_cost_per_product", "REAL NOT NULL DEFAULT 0"],
      ["bd_transport_per_pc", "REAL NOT NULL DEFAULT 0"],
      ["bd_transport_total", "REAL NOT NULL DEFAULT 0"],
      ["packaging_per_pc", "REAL NOT NULL DEFAULT 0"],
      ["packaging_total", "REAL NOT NULL DEFAULT 0"],
      ["platform_charge_per_pc", "REAL NOT NULL DEFAULT 0"],
      ["demurrage_charge_per_pc", "REAL NOT NULL DEFAULT 0"],
      ["marketing_cost_per_product", "REAL NOT NULL DEFAULT 0"],
      ["marketing_total", "REAL NOT NULL DEFAULT 0"],
      ["sub_total", "REAL NOT NULL DEFAULT 0"],
      ["final_per_product_cost", "REAL NOT NULL DEFAULT 0"],
      ["profit_margin_25", "REAL NOT NULL DEFAULT 0"],
      ["profit_margin_28", "REAL NOT NULL DEFAULT 0"],
      ["marketing_pct", "REAL NOT NULL DEFAULT 25"],
      ["profit_margin_1_pct", "REAL NOT NULL DEFAULT 25"],
      ["profit_margin_2_pct", "REAL NOT NULL DEFAULT 28"],
      ["final_price", "REAL NOT NULL DEFAULT 0"],
      ["po_id", "INTEGER"],
      ["ordered_qty", "INTEGER NOT NULL DEFAULT 0"],
      ["ordered_items_json", "TEXT DEFAULT '[]'"],
      ["supplier_bill_amount", "REAL"],
      ["discount_amount", "REAL NOT NULL DEFAULT 0"],
      ["supplier_bill_mode", "TEXT NOT NULL DEFAULT 'full_logistics'"],
      ["status", "TEXT NOT NULL DEFAULT 'active'"],
      ["order_status", "TEXT NOT NULL DEFAULT 'received'"],
      ["received_at", "DATETIME"],
      ["qty_adjustment_note", "TEXT DEFAULT ''"],
      ["cancelled_at", "DATETIME"],
      ["cancel_reason", "TEXT DEFAULT ''"],
      ["refund_amount", "REAL NOT NULL DEFAULT 0"],
      ["updated_at", "DATETIME"]
    ];
    for (const [col, def] of purchaseAlterCols) {
      try {
        db.exec(`ALTER TABLE product_purchases ADD COLUMN ${col} ${def}`);
      } catch {
      }
    }
    try {
      db.exec("ALTER TABLE supplier_payments ADD COLUMN po_id INTEGER");
    } catch {
    }
    try {
      db.exec(`
        UPDATE product_purchases
        SET ordered_qty = qty
        WHERE ordered_qty = 0 AND qty > 0;
        UPDATE product_purchases
        SET ordered_items_json = items_json
        WHERE (ordered_items_json IS NULL OR ordered_items_json = '' OR ordered_items_json = '[]')
          AND items_json IS NOT NULL AND items_json != '' AND items_json != '[]';
        UPDATE product_purchases
        SET order_status = 'cancelled'
        WHERE LOWER(COALESCE(status, 'active')) = 'cancelled' AND LOWER(COALESCE(order_status, 'received')) != 'cancelled';
      `);
    } catch {
    }
    const appSettingsAlterCols = [
      ["marketing_cost_pct", "REAL NOT NULL DEFAULT 25"],
      ["profit_margin_1_pct", "REAL NOT NULL DEFAULT 25"],
      ["profit_margin_2_pct", "REAL NOT NULL DEFAULT 28"],
      ["updated_at", "DATETIME"]
    ];
    for (const [col, def] of appSettingsAlterCols) {
      try {
        db.exec(`ALTER TABLE app_settings ADD COLUMN ${col} ${def}`);
      } catch {
      }
    }
    const exchangeAlterCols = [
      ["extra_payable", "REAL NOT NULL DEFAULT 0"],
      ["extra_collected", "REAL NOT NULL DEFAULT 0"],
      ["extra_payment_method", "TEXT DEFAULT ''"],
      ["extra_collected_at", "DATETIME"],
      ["payment_status_snapshot", "TEXT DEFAULT ''"]
    ];
    for (const [col, def] of exchangeAlterCols) {
      try {
        db.exec(`ALTER TABLE order_exchanges ADD COLUMN ${col} ${def}`);
      } catch {
      }
    }
    const count = db.prepare("SELECT COUNT(*) as count FROM pathao_credentials").get();
    if (count.count === 0) {
      db.prepare(`
        INSERT INTO pathao_credentials (
          id, is_sandbox,
          client_id, secret_key, username, password, store_id,
          sandbox_client_id, sandbox_secret_key, sandbox_username, sandbox_password, sandbox_store_id
        ) VALUES (
          1, 1,
          '', '', '', '', '',
          '', '', '', '', ''
        )
      `).run();
    }
    const settingsCount = db.prepare("SELECT COUNT(*) as count FROM app_settings").get();
    if (settingsCount.count === 0) {
      db.prepare(`INSERT INTO app_settings (id, theme) VALUES (1, 'dark')`).run();
    }
    const lightCount = db.prepare("SELECT COUNT(*) as count FROM theme_settings WHERE theme_mode = 'light'").get();
    if (lightCount.count === 0) {
      db.prepare(`
        INSERT INTO theme_settings (
          theme_mode, primary_color, secondary_color, sidebar_color, header_color,
          background_color, surface_color, card_border_color, sidebar_border_color, header_border_color,
          text_color, success_color, warning_color, danger_color, info_color
        ) VALUES (
          'light', '#6F3E9E', '#FF6B0B', '#FFFFFF', '#FFFFFF',
          '#F7F5FA', '#FFFFFF', '#E8E2ED', '#E8E2ED', '#E8E2ED',
          '#211A27', '#15803D', '#B45309', '#DC2626', '#2563EB'
        )
      `).run();
    }
    const darkCount = db.prepare("SELECT COUNT(*) as count FROM theme_settings WHERE theme_mode = 'dark'").get();
    if (darkCount.count === 0) {
      db.prepare(`
        INSERT INTO theme_settings (
          theme_mode, primary_color, secondary_color, sidebar_color, header_color,
          background_color, surface_color, card_border_color, sidebar_border_color, header_border_color,
          text_color, success_color, warning_color, danger_color, info_color
        ) VALUES (
          'dark', '#7C49AE', '#FF6B0B', '#1E293B', '#1E293B',
          '#0F172A', '#1E293B', '#334155', '#334155', '#334155',
          '#F8FAFC', '#34D399', '#F59E0B', '#F87171', '#60A5FA'
        )
      `).run();
    } else {
      db.prepare(`
        UPDATE theme_settings SET
          sidebar_color = '#1E293B',
          header_color = '#1E293B',
          background_color = '#0F172A',
          surface_color = '#1E293B',
          card_border_color = '#334155',
          sidebar_border_color = '#334155',
          header_border_color = '#334155',
          text_color = '#F8FAFC',
          success_color = '#34D399',
          warning_color = '#F59E0B',
          updated_at = CURRENT_TIMESTAMP
        WHERE theme_mode = 'dark' AND background_color = '#17141C' AND surface_color = '#211D27'
      `).run();
    }
    db.prepare(`
      INSERT OR IGNORE INTO courier_configs (provider, api_key, secret_key, base_url, default_packaging_cost, sender_id)
      VALUES ('steadfast', '', '', 'https://portal.packzy.com/api/v1', 0, '')
    `).run();
    db.prepare(`
      INSERT OR IGNORE INTO courier_configs (provider, api_key, secret_key, base_url, default_packaging_cost, sender_id)
      VALUES ('defaults', '', '', '', 0, 'SHAKHERHAT')
    `).run();
    sqliteState.initialized = true;
    return db;
  } catch (e) {
    console.error("SQLite initialization notice:", e);
  }
}
var DEFAULT_PURCHASE_PRICING = {
  marketing_cost_pct: 25,
  profit_margin_1_pct: 25,
  profit_margin_2_pct: 28
};
function sanitizePct(val, fallback) {
  if (val === void 0 || val === null || val === "") return fallback;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : fallback;
}
function getPurchasePricingConfig(dbInstance2) {
  const db = dbInstance2 || getDb();
  const row = db.prepare("SELECT marketing_cost_pct, profit_margin_1_pct, profit_margin_2_pct FROM app_settings WHERE id = 1").get();
  if (!row) return { ...DEFAULT_PURCHASE_PRICING };
  return {
    marketing_cost_pct: sanitizePct(row.marketing_cost_pct, DEFAULT_PURCHASE_PRICING.marketing_cost_pct),
    profit_margin_1_pct: sanitizePct(row.profit_margin_1_pct, DEFAULT_PURCHASE_PRICING.profit_margin_1_pct),
    profit_margin_2_pct: sanitizePct(row.profit_margin_2_pct, DEFAULT_PURCHASE_PRICING.profit_margin_2_pct)
  };
}
function getCourierFeeDefaults(dbInstance2) {
  const db = dbInstance2 || getDb();
  const appRow = db.prepare(
    `SELECT default_steadfast_delivery_fee, default_pathao_delivery_fee, default_pathao_return_fee,
              default_steadfast_return_fee, default_cod_commission_pct
       FROM app_settings WHERE id = 1`
  ).get();
  const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get();
  return {
    steadfast_delivery_fee: sanitizePct(appRow?.default_steadfast_delivery_fee, 115),
    pathao_delivery_fee: sanitizePct(appRow?.default_pathao_delivery_fee, 110),
    pathao_return_fee: sanitizePct(appRow?.default_pathao_return_fee, 60),
    steadfast_return_fee: sanitizePct(appRow?.default_steadfast_return_fee, 0),
    cod_commission_pct: sanitizePct(appRow?.default_cod_commission_pct, 1),
    packaging_cost: sanitizePct(def?.default_packaging_cost, 0)
  };
}

// src/server/api/orders.ts
var import_express = __toESM(require("express"), 1);

// src/server/utils/courierFinance.ts
function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
function detectOrderCourierProvider(order, savedExp) {
  const fromSaved = String(savedExp?.courier_provider || "").trim().toLowerCase();
  if (fromSaved === "pathao" || fromSaved === "steadfast" || fromSaved === "manual") {
    return fromSaved;
  }
  const sm = String(order?.shipping_method || "").trim().toLowerCase();
  if (sm === "pathao" || order?.pathao_consignment_id || order?.pathao_status) return "pathao";
  if (sm === "steadfast" || order?.steadfast_consignment_id || order?.steadfast_status) return "steadfast";
  return "manual";
}
function classifyOrderOutcome(order) {
  const ds = String(order?.delivery_status || "").trim().toLowerCase();
  const ps = String(order?.pathao_status || "").trim().toLowerCase();
  const ss = String(order?.steadfast_status || "").trim().toLowerCase();
  const isReturned = ["cancel", "cancelled"].includes(ds) || ["return", "returned", "paid return"].includes(ps) || ["return", "returned", "cancelled"].includes(ss) || ss.includes("partial") && ss.includes("return");
  if (isReturned) return "returned";
  const isDelivered = ds === "delivered" || ps === "delivered" || ps === "partial delivery" || ss === "delivered" || ss.startsWith("partial delivered") && !ss.includes("return");
  if (isDelivered) return "delivered";
  return "active";
}
function computeAutoCodCommission(params) {
  const rate = Math.max(0, Number(params.commissionPct) || 0) / 100;
  if (rate <= 0 || params.provider === "manual") return 0;
  const collected = params.outcome === "returned" ? Math.max(0, Number(params.customerPaidDeliveryFee) || 0) : Math.max(0, Number(params.grandTotal) || 0);
  if (collected <= 0) return 0;
  if (params.provider === "pathao") {
    return round2(collected * rate);
  }
  if (params.provider === "steadfast") {
    return round2(Math.max(0, collected - Math.max(0, Number(params.deliveryFee) || 0)) * rate);
  }
  return 0;
}
function computeDefaultPathaoReturnFee(deliveryFee, ashuganjDefaultReturnFee = 60) {
  const fee = Math.max(0, Number(deliveryFee) || 0);
  if (fee <= 0) return ashuganjDefaultReturnFee;
  const half = Math.round(fee * 0.5 * 100) / 100;
  return fee < 110 ? half : Math.max(ashuganjDefaultReturnFee, half);
}
function calculateOrderFinance(params) {
  const { order, savedExp, defaults, cogs = 0 } = params;
  const provider = detectOrderCourierProvider(order, savedExp);
  const outcome = classifyOrderOutcome(order);
  const ds = String(order?.delivery_status || "").trim().toLowerCase();
  const grandTotal = Math.max(0, Number(order?.grand_total) || 0);
  const hasSaved = Boolean(savedExp);
  const pathaoApiFee = Math.max(0, Number(order?.pathao_delivery_fee) || 0);
  const deliveryFee = hasSaved ? Math.max(0, Number(savedExp.delivery_fee) || 0) : provider === "pathao" ? pathaoApiFee > 0 ? pathaoApiFee : defaults.pathao_delivery_fee : provider === "steadfast" ? defaults.steadfast_delivery_fee : 0;
  const returnFee = hasSaved ? Math.max(0, Number(savedExp.return_fee) || 0) : outcome === "returned" ? provider === "pathao" ? computeDefaultPathaoReturnFee(deliveryFee, defaults.pathao_return_fee) : provider === "steadfast" ? defaults.steadfast_return_fee : 0 : 0;
  const customerPaidDeliveryFee = hasSaved ? Math.max(0, Number(savedExp.customer_paid_delivery_fee) || 0) : 0;
  const codManual = Boolean(hasSaved && Number(savedExp.cod_commission_manual) === 1);
  const codCommission = codManual ? Math.max(0, Number(savedExp.cod_commission) || 0) : computeAutoCodCommission({
    provider,
    outcome,
    grandTotal,
    deliveryFee,
    customerPaidDeliveryFee,
    commissionPct: defaults.cod_commission_pct
  });
  const packagingCost = hasSaved ? Math.max(0, Number(savedExp.packaging_cost) || 0) : ds !== "pending" ? Math.max(0, Number(defaults.packaging_cost) || 0) : 0;
  const otherCost = hasSaved ? Math.max(0, Number(savedExp.other_cost) || 0) : 0;
  const totalCourierCharge = round2(deliveryFee + returnFee + codCommission);
  const netPayout = outcome === "returned" ? round2(customerPaidDeliveryFee - totalCourierCharge) : round2(grandTotal - totalCourierCharge);
  const courierNetLoss = outcome === "returned" ? round2(totalCourierCharge - customerPaidDeliveryFee) : 0;
  const totalReturnLoss = outcome === "returned" ? round2(courierNetLoss + packagingCost + otherCost) : 0;
  const netProfit = outcome === "delivered" ? round2(netPayout - cogs - packagingCost - otherCost) : outcome === "returned" ? round2(-totalReturnLoss) : 0;
  return {
    provider,
    outcome,
    grand_total: grandTotal,
    delivery_fee: deliveryFee,
    return_fee: returnFee,
    cod_commission: codCommission,
    cod_commission_manual: codManual,
    customer_paid_delivery_fee: customerPaidDeliveryFee,
    packaging_cost: packagingCost,
    other_cost: otherCost,
    total_courier_charge: totalCourierCharge,
    net_payout: netPayout,
    courier_net_loss: courierNetLoss,
    total_return_loss: totalReturnLoss,
    cogs: round2(cogs),
    net_profit: netProfit,
    is_manual_saved: hasSaved
  };
}

// src/server/utils/orderParsers.ts
function pad2(n) {
  return String(n).padStart(2, "0");
}
var DHAKA_OFFSET_MS = 6 * 60 * 60 * 1e3;
function getDhakaParts(date = /* @__PURE__ */ new Date()) {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds()
  };
}
function getLocalDateString(date = /* @__PURE__ */ new Date()) {
  const p = getDhakaParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}
function getCurrentDateTime(date = /* @__PURE__ */ new Date()) {
  const p = getDhakaParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hours)}:${pad2(p.minutes)}:${pad2(p.seconds)}`;
}
function encodePhpJson(value) {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`).replace(/\//g, "\\/");
}
function parseLocalDateInput(dateStr, endOfDay = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    return endOfDay ? new Date(year, month, day, 23, 59, 59, 999) : new Date(year, month, day, 0, 0, 0, 0);
  }
  const parsed = new Date(dateStr);
  if (endOfDay && !Number.isNaN(parsed.getTime())) {
    parsed.setHours(23, 59, 59, 999);
  }
  return parsed;
}
function parseShippingJson(shippingAddress) {
  let name = "";
  let phone = "";
  let email = "";
  let address = "";
  let city = "";
  let state = "";
  if (shippingAddress) {
    try {
      const parsed = typeof shippingAddress === "string" ? JSON.parse(shippingAddress) : shippingAddress;
      if (parsed && typeof parsed === "object") {
        name = String(parsed.name || "").trim();
        phone = String(parsed.phone || "").trim();
        email = String(parsed.email || "").trim();
        address = String(parsed.address || "").trim();
        city = String(parsed.city || "").trim();
        state = String(parsed.state || "").trim();
      } else {
        address = String(shippingAddress);
      }
    } catch {
      address = String(shippingAddress);
    }
  }
  return { name, phone, email, address, city, state };
}
function mergeDeliveryHistory(currentJson, newKeys) {
  let dates = {};
  try {
    if (currentJson) {
      dates = typeof currentJson === "string" ? JSON.parse(currentJson) : currentJson;
    }
  } catch {
    dates = {};
  }
  for (const [k, v] of Object.entries(newKeys)) {
    dates[k] = dates[k] || v;
  }
  return JSON.stringify(dates);
}
function normalizePhone(raw) {
  return String(raw || "").replace(/[\s\-()]/g, "").trim();
}
var UPLOAD_PUBLIC_PREFIX = "https://shakherhat.com/public/";
function buildUploadUrl(fileName) {
  const raw = String(fileName || "").trim();
  if (!raw) return null;
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    return raw;
  }
  return `${UPLOAD_PUBLIC_PREFIX}${raw.replace(/^\/+/, "")}`;
}

// src/server/utils/steadfastConfig.ts
var import_fs3 = __toESM(require("fs"), 1);
var import_dotenv2 = __toESM(require("dotenv"), 1);
function readCurrentEnv() {
  const envPath = resolveAppFile(".env");
  let currentEnv = { ...process.env };
  if (import_fs3.default.existsSync(envPath)) {
    const parsed = import_dotenv2.default.parse(import_fs3.default.readFileSync(envPath));
    currentEnv = { ...currentEnv, ...parsed };
  }
  return currentEnv;
}
function getSteadfastCredentials() {
  const env = readCurrentEnv();
  const db = getDb();
  const sf = db.prepare("SELECT * FROM courier_configs WHERE provider = 'steadfast'").get();
  const apiKey = String(env.STEADFAST_API_KEY || sf?.api_key || "").trim();
  const secretKey = String(env.STEADFAST_SECRET_KEY || sf?.secret_key || "").trim();
  const baseUrl = String(env.STEADFAST_BASE_URL || sf?.base_url || "https://portal.packzy.com/api/v1").trim().replace(/\/+$/, "");
  return { apiKey, secretKey, baseUrl };
}
function getSmsGatewayCredentials() {
  const env = readCurrentEnv();
  const db = getDb();
  const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get();
  const apiKey = String(env.SMS_API_KEY || def?.api_key || "").trim();
  const baseUrl = String(env.SMS_GATEWAY_URL || def?.base_url || "https://api.shakherhat.com").trim().replace(/\/+$/, "");
  const senderId = String(def?.sender_id || "SHAKHERHAT").trim();
  return { apiKey, baseUrl, senderId };
}

// src/server/utils/pathaoClient.ts
function getPathaoEnvConfig() {
  const env = readCurrentEnv();
  const isSandbox = env.PATHAO_IS_SANDBOX === "true";
  const baseUrl = (isSandbox ? env.PATHAO_SANDBOX_BASE_URL || "https://courier-api-sandbox.pathao.com" : env.PATHAO_BASE_URL || "https://api-hermes.pathao.com").replace(/\/+$/, "");
  return {
    isSandbox,
    baseUrl,
    clientId: String((isSandbox ? env.PATHAO_SANDBOX_CLIENT_ID : env.PATHAO_CLIENT_ID) || "").trim(),
    clientSecret: String((isSandbox ? env.PATHAO_SANDBOX_SECRET_KEY : env.PATHAO_SECRET_KEY) || "").trim(),
    username: String((isSandbox ? env.PATHAO_SANDBOX_USERNAME : env.PATHAO_USERNAME) || "").trim(),
    password: String((isSandbox ? env.PATHAO_SANDBOX_PASSWORD : env.PATHAO_PASSWORD) || "").trim(),
    storeId: String((isSandbox ? env.PATHAO_SANDBOX_STORE_ID : env.PATHAO_STORE_ID) || env.PATHAO_STORE_ID || "").trim()
  };
}
async function issuePathaoToken() {
  const cfg = getPathaoEnvConfig();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.username || !cfg.password) {
    throw new Error("Missing Pathao API credentials. Please save them first.");
  }
  const response = await fetch(`${cfg.baseUrl}/aladdin/api/v1/issue-token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      username: cfg.username,
      password: cfg.password,
      grant_type: "password"
    })
  });
  const data = await response.json();
  if (!response.ok || !data?.access_token) {
    throw new Error(data?.message || data?.error || "Failed to authenticate with Pathao API");
  }
  const db = getDb();
  if (cfg.isSandbox) {
    db.prepare(
      "UPDATE pathao_credentials SET sandbox_access_token = ?, sandbox_refresh_token = ? WHERE id = 1"
    ).run(data.access_token, data.refresh_token || "");
  } else {
    db.prepare(
      "UPDATE pathao_credentials SET access_token = ?, refresh_token = ? WHERE id = 1"
    ).run(data.access_token, data.refresh_token || "");
  }
  return {
    ...cfg,
    accessToken: String(data.access_token),
    refreshToken: String(data.refresh_token || ""),
    data
  };
}
async function getAccessToken(forceRefresh = false) {
  const cfg = getPathaoEnvConfig();
  if (!forceRefresh) {
    const db = getDb();
    const creds = db.prepare("SELECT * FROM pathao_credentials WHERE id = 1").get();
    const cached = creds ? cfg.isSandbox ? creds.sandbox_access_token : creds.access_token : null;
    if (cached) {
      return { cfg, accessToken: String(cached) };
    }
  }
  const issued = await issuePathaoToken();
  return { cfg, accessToken: issued.accessToken };
}
async function pathaoRequest(endpointPath, init = {}) {
  let { cfg, accessToken } = await getAccessToken(false);
  const doFetch = async (token) => {
    const res2 = await fetch(`${cfg.baseUrl}${endpointPath}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...init.headers || {}
      }
    });
    const data2 = await res2.json();
    return { res: res2, data: data2 };
  };
  let { res, data } = await doFetch(accessToken);
  if (res.status === 401 || String(data?.message || "").toLowerCase().includes("unauthorized")) {
    const refreshed = await getAccessToken(true);
    accessToken = refreshed.accessToken;
    ({ res, data } = await doFetch(accessToken));
  }
  if (!res.ok) {
    let fieldErrors = "";
    if (data?.errors && typeof data.errors === "object" && !Array.isArray(data.errors)) {
      fieldErrors = Object.values(data.errors).flat().filter(Boolean).map((m) => String(m)).join(" ");
    } else if (Array.isArray(data?.errors)) {
      fieldErrors = data.errors.map((e) => e?.message || String(e)).filter(Boolean).join(" ");
    }
    throw new Error(
      fieldErrors || data?.message || data?.error?.description || "Pathao API request failed"
    );
  }
  return data;
}

// src/server/api/orders.ts
var router = import_express.default.Router();
var STATUS_MAP = {
  "pending": { delivery_status: "pending", pathao_status: "Pending", history_key: "pending" },
  "confirmed": { delivery_status: "confirmed", pathao_status: "Pending", history_key: "confirmed" },
  "picked": { delivery_status: "picked_up", pathao_status: "Picked", history_key: "picked_up" },
  "picked up": { delivery_status: "picked_up", pathao_status: "Picked Up", history_key: "picked_up" },
  "on the way to delivery hub": { delivery_status: "on_the_way", pathao_status: "On the Way To Delivery Hub", history_key: "in_transit" },
  "in transit": { delivery_status: "on_the_way", pathao_status: "In Transit", history_key: "in_transit" },
  "on the way": { delivery_status: "on_the_way", pathao_status: "On The Way", history_key: "on_the_way" },
  "assigned for delivery": { delivery_status: "on_the_way", pathao_status: "Assigned for Delivery", history_key: "assigned_for_delivery" },
  "at delivery hub": { delivery_status: "on_the_way", pathao_status: "At Delivery Hub", history_key: "at_delivery_hub" },
  "on hold": { delivery_status: "on_the_way", pathao_status: "On Hold", history_key: "on_hold" },
  "paid return": { delivery_status: "cancelled", pathao_status: "Paid Return", history_key: "paid_return" },
  "return": { delivery_status: "cancelled", pathao_status: "Return", history_key: "return" },
  "partial delivery": { delivery_status: "delivered", pathao_status: "Partial Delivery", history_key: "partial_delivery" },
  "delivered": { delivery_status: "delivered", pathao_status: "Delivered", history_key: "delivered" }
};
var ORDER_COLUMNS = "`id`, `combined_order_id`, `user_id`, `guest_id`, `seller_id`, `assign_delivery_boy`, `shipping_address`, `billing_address`, `additional_info`, `shipping_type`, `shipping_method`, `order_from`, `order_source`, `operator`, `pickup_point_id`, `carrier_id`, `delivery_status`, `delivery_status_update_datetime`, `payment_type`, `payment_status`, `payment_details`, `grand_total`, `coupon_discount`, `code`, `invoice_number`, `order_note`, `tracking_code`, `shiprocket_order_id`, `shiprocket_shipment_id`, `shiprocket_status`, `shiprocket_order_status`, `shiprocket_status_code`, `pickup_address_id`, `shiprocket_awb`, `shiprocket_courier_id`, `shiprocket_courier_name`, `awb_assigned_at`, `shiprocket_label_url`, `shiprocket_manifest_url`, `pickup_scheduled_at`, `pickup_token`, `steadfast_consignment_id`, `steadfast_tracking_code`, `steadfast_status`, `pathao_consignment_id`, `pathao_status`, `redx_tracking_id`, `redx_status`, `redx_charge`, `pathao_delivery_fee`, `date`, `viewed`, `delivery_viewed`, `cancel_request`, `cancel_request_at`, `payment_status_viewed`, `commission_calculated`, `delivery_history_date`, `notified`, `delivered_date`, `created_at`, `updated_at`";
async function fetchPathaoStatusBackend(consignment_id) {
  return pathaoRequest(`/aladdin/api/v1/orders/${encodeURIComponent(consignment_id)}/info`, {
    method: "GET"
  });
}
function formatBdPhoneForCourier(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length >= 13) {
    return digits.slice(2, 13);
  }
  if (digits.startsWith("01") && digits.length >= 11) {
    return digits.slice(0, 11);
  }
  if (digits.startsWith("1") && digits.length === 10) {
    return `0${digits}`;
  }
  return digits || "01700000000";
}
function computeOrderPaymentLedger(order, dbInstance2) {
  const db = dbInstance2 || getDb();
  const orderIdStr = String(order?.id || "");
  const grandTotal = Math.max(0, Number(order?.grand_total) || 0);
  const isPaid = String(order?.payment_status || "").trim().toLowerCase() === "paid";
  let payments = [];
  let exchanges = [];
  try {
    payments = db.prepare("SELECT * FROM order_payments WHERE order_id = ? ORDER BY payment_date DESC, id DESC").all(orderIdStr);
    exchanges = db.prepare("SELECT id, previous_total, new_total, extra_payable, extra_collected FROM order_exchanges WHERE order_id = ? ORDER BY id ASC").all(orderIdStr);
  } catch {
  }
  const ledgerPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);
  if (!isPaid) {
    const exchangeExtraCollected = exchanges.reduce((sum, ex) => sum + Math.max(0, Number(ex.extra_collected) || 0), 0);
    const hasExchangeLedgerRows = payments.some((p) => p.source === "exchange");
    const totalPaid2 = Math.round((ledgerPaid + (hasExchangeLedgerRows ? 0 : exchangeExtraCollected)) * 100) / 100;
    const remainingDue2 = Math.max(0, Math.round((grandTotal - totalPaid2) * 100) / 100);
    return {
      grand_total: grandTotal,
      total_paid: totalPaid2,
      remaining_due: remainingDue2,
      is_partial: totalPaid2 > 0 && remainingDue2 > 0,
      payments
    };
  }
  if (ledgerPaid >= grandTotal && grandTotal > 0) {
    return {
      grand_total: grandTotal,
      total_paid: ledgerPaid,
      remaining_due: 0,
      is_partial: false,
      payments
    };
  }
  const extraDueFromExchange = exchanges.length > 0 ? Math.max(0, grandTotal - (Number(exchanges[0].previous_total) || 0)) : 0;
  const remainingDue = Math.max(0, Math.round((extraDueFromExchange - ledgerPaid) * 100) / 100);
  const totalPaid = Math.max(0, Math.round((grandTotal - remainingDue) * 100) / 100);
  return {
    grand_total: grandTotal,
    total_paid: totalPaid,
    remaining_due: remainingDue,
    is_partial: remainingDue > 0,
    payments
  };
}
function computeDefaultOrderCodAmount(order, exchangeRow) {
  const isPaid = String(order?.payment_status || "").trim().toLowerCase() === "paid";
  const ledger = computeOrderPaymentLedger(order);
  if (exchangeRow) {
    if (isPaid) {
      const extraPayable = Math.max(0, (Number(exchangeRow.new_total) || 0) - (Number(exchangeRow.previous_total) || 0));
      const extraCollected = Math.max(0, Number(exchangeRow.extra_collected) || 0);
      return Math.max(0, Math.round(Math.min(extraPayable - extraCollected, ledger.remaining_due)));
    }
    const baseRemaining = Math.max(0, Number(exchangeRow.new_total ?? order?.grand_total) || 0);
    return Math.max(0, Math.round(Math.min(baseRemaining, ledger.remaining_due)));
  }
  return Math.max(0, Math.round(ledger.remaining_due));
}
async function createPathaoOrderBackend(order, storeIdOverride, options) {
  const cfg = getPathaoEnvConfig();
  const resolvedStoreId = Number(storeIdOverride || cfg.storeId);
  if (!resolvedStoreId) {
    throw new Error("Missing Pathao Store ID. Please select a store or configure it in Settings.");
  }
  const shipping = parseShippingJson(order.shipping_address);
  const rawName = String(shipping.name || "").trim();
  const recipientName = rawName.length >= 3 ? rawName.slice(0, 100) : `${rawName || "Customer"} Customer`.slice(0, 100);
  const recipientPhone = formatBdPhoneForCourier(shipping.phone);
  const addrParts = [
    shipping.address && shipping.address !== "N/A" ? shipping.address : "",
    shipping.city,
    shipping.state
  ].map((p) => String(p || "").trim()).filter(Boolean);
  const dedupedAddr = addrParts.filter(
    (p, idx, arr) => arr.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx
  );
  let recipientAddress = dedupedAddr.join(", ");
  if (recipientAddress.length < 10) {
    recipientAddress = [recipientAddress || "Customer Address", "Bangladesh"].filter(Boolean).join(", ");
  }
  const defaultCod = computeDefaultOrderCodAmount(order);
  const resolvedCod = options?.amountToCollect !== void 0 ? Math.max(0, Math.round(Number(options.amountToCollect) || 0)) : defaultCod;
  const payload = {
    store_id: resolvedStoreId,
    merchant_order_id: String(options?.merchantOrderId || order.code || order.id),
    recipient_name: recipientName,
    recipient_phone: recipientPhone,
    recipient_address: recipientAddress.slice(0, 220),
    delivery_type: 48,
    item_type: 2,
    special_instruction: String(options?.specialInstruction || order.order_note || "Standard Delivery").slice(0, 500),
    item_quantity: 1,
    item_weight: 0.5,
    amount_to_collect: resolvedCod
  };
  const data = await pathaoRequest("/aladdin/api/v1/orders", {
    method: "POST",
    body: JSON.stringify(payload)
  });
  return data.data;
}
function getSteadfastConfig() {
  const { apiKey, secretKey, baseUrl } = getSteadfastCredentials();
  if (!apiKey || !secretKey) {
    throw new Error("Missing STEADFAST_API_KEY or STEADFAST_SECRET_KEY in .env.");
  }
  return { apiKey, secretKey, baseUrl };
}
function sanitizeSteadfastText(value, maxLen) {
  return String(value || "").replace(/[{};<>$]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}
function isSteadfastPartialReturnStatus(rawStatus) {
  const norm = String(rawStatus || "").trim().replace(/[\s_()-]+/g, " ").toLowerCase();
  return norm.includes("partial");
}
function mapSteadfastStatus(rawStatus) {
  const s = String(rawStatus || "").trim().toLowerCase();
  const norm = s.replace(/[\s_]+/g, " ");
  if (s === "delivered") {
    return { delivery_status: "delivered", steadfast_status: "Delivered", payment_status: "paid" };
  }
  if (s === "delivered_approval_pending" || s === "delivered (pending approval)") {
    return { delivery_status: "delivered", steadfast_status: "Delivered (Pending Approval)" };
  }
  if (s === "partial_delivered") {
    return { delivery_status: "delivered", steadfast_status: "Partial Delivered" };
  }
  if (s === "partial_delivered_approval_pending") {
    return { delivery_status: "delivered", steadfast_status: "Partial Delivered (Pending Approval)" };
  }
  if (s === "cancelled") {
    return { delivery_status: "cancelled", steadfast_status: "Cancelled" };
  }
  if (s === "cancelled_approval_pending") {
    return { delivery_status: "on_the_way", steadfast_status: "Cancelled (Pending Approval)" };
  }
  if (s === "unknown_approval_pending") {
    return { delivery_status: "on_the_way", steadfast_status: "Pending Approval" };
  }
  if (s === "hold") {
    return { delivery_status: "on_the_way", steadfast_status: "On Hold" };
  }
  if (norm === "in review") {
    return { delivery_status: "confirmed", steadfast_status: "In Review" };
  }
  if (s === "pending") {
    return { delivery_status: "on_the_way", steadfast_status: "Pending" };
  }
  if (norm === "partial delivered return proccessing" || norm === "partial delivered return processing") {
    return { delivery_status: "cancelled", steadfast_status: "Partial Delivered (Return Processing)" };
  }
  if (norm === "partial delivered return rider assigned") {
    return { delivery_status: "cancelled", steadfast_status: "Partial Delivered (Rider Returning)" };
  }
  if (norm === "partial delivered return received") {
    return { delivery_status: "cancelled", steadfast_status: "Partial Delivered (Return Received)" };
  }
  if (norm.startsWith("partial delivered return")) {
    return { delivery_status: "cancelled", steadfast_status: rawStatus };
  }
  if (norm === "cancelled return proccessing" || norm === "cancelled return processing") {
    return { delivery_status: "cancelled", steadfast_status: "Cancelled (Return Processing)" };
  }
  if (norm === "cancelled return rider assigned") {
    return { delivery_status: "cancelled", steadfast_status: "Cancelled (Rider Returning)" };
  }
  if (norm === "cancelled return received") {
    return { delivery_status: "cancelled", steadfast_status: "Cancelled (Return Received)" };
  }
  if (norm.startsWith("cancelled return")) {
    return { delivery_status: "cancelled", steadfast_status: rawStatus };
  }
  if (s === "exceptional") {
    return { delivery_status: "on_the_way", steadfast_status: "Exceptional" };
  }
  if (s === "unknown") {
    return { delivery_status: "on_the_way", steadfast_status: "Unknown" };
  }
  return { delivery_status: "on_the_way", steadfast_status: rawStatus || "In Transit" };
}
async function fetchOrder(connection, orderId) {
  const [rows] = await connection.query(
    `SELECT ${ORDER_COLUMNS} FROM \`orders\` WHERE \`id\` = ? OR \`code\` = ? OR \`pathao_consignment_id\` = ? OR \`steadfast_consignment_id\` = ?`,
    [orderId, orderId, orderId, orderId]
  );
  if (!rows || rows.length === 0) {
    throw new Error(`Order not found for identifier: ${orderId}`);
  }
  return rows[0];
}
function normalizeApiResponse(responseData) {
  const src = responseData?.data && typeof responseData.data === "object" ? responseData.data : responseData;
  let order_status = src?.order_status ?? src?.order_status_slug ?? src?.status ?? "";
  if (order_status === null || order_status === void 0 || order_status === "null" || order_status === "undefined") {
    order_status = "";
  }
  let payment_status = src?.payment_status ?? "";
  if (payment_status === null || payment_status === void 0 || payment_status === "null" || payment_status === "undefined") {
    payment_status = "";
  }
  return {
    raw_status: String(order_status).trim(),
    lower_status: String(order_status).trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase(),
    payment_status: String(payment_status).trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase()
  };
}
async function updateDatabase(connection, id, updates) {
  const keys = Object.keys(updates);
  if (keys.length === 0) return;
  updates["updated_at"] = getCurrentDateTime();
  const setClause = keys.concat("updated_at").map((k) => `\`${k}\` = ?`).join(", ");
  const values = keys.map((k) => updates[k]).concat([updates["updated_at"], id]);
  const sql = `UPDATE \`orders\` SET ${setClause} WHERE \`id\` = ?`;
  console.log(`[SQL DEBUG] Params:`, JSON.stringify(values));
  await connection.query(sql, values);
}
async function verifyDatabase(connection, id) {
  const [rows] = await connection.query(
    `SELECT ${ORDER_COLUMNS} FROM \`orders\` WHERE \`id\` = ?`,
    [id]
  );
  const row = rows[0] || {};
  console.log(`[MYSQL VERIFIED ROW] Order ID ${id}:`, JSON.stringify({
    delivery_status: row.delivery_status,
    payment_status: row.payment_status,
    pathao_status: row.pathao_status,
    pathao_consignment_id: row.pathao_consignment_id
  }));
  return row;
}
function mapCourierStatus(currentOrder, apiResponse) {
  const now = getCurrentDateTime();
  const normalized = normalizeApiResponse(apiResponse);
  console.log(`[DEBUG] Incoming API Response:`, JSON.stringify(apiResponse));
  console.log(`[DEBUG] Normalized Status:`, normalized);
  let newDeliveryStatus = currentOrder.delivery_status;
  let newPathaoStatus = currentOrder.pathao_status;
  let newPaymentStatus = currentOrder.payment_status;
  let finalDeliveredDate = currentOrder.delivered_date;
  const historyUpdates = {};
  if (normalized.lower_status && STATUS_MAP[normalized.lower_status]) {
    const mapping = STATUS_MAP[normalized.lower_status];
    newDeliveryStatus = mapping.delivery_status;
    newPathaoStatus = mapping.pathao_status;
    historyUpdates[mapping.history_key] = now;
    if (mapping.history_key === "delivered" || mapping.history_key === "partial_delivery") {
      if (!finalDeliveredDate || finalDeliveredDate === "" || finalDeliveredDate === "null") {
        finalDeliveredDate = now;
      }
    }
  }
  if (normalized.payment_status === "paid") {
    newPaymentStatus = "paid";
    historyUpdates["paid"] = now;
  }
  const isReturnStatus = ["return", "returned", "paid return"].includes(normalized.lower_status);
  const isPaidPayment = normalized.payment_status === "paid";
  if (isReturnStatus && isPaidPayment) {
    newPathaoStatus = "Paid Return";
    newPaymentStatus = "unpaid";
    newDeliveryStatus = "cancelled";
    historyUpdates["paid_return"] = now;
  }
  if (!newPathaoStatus || newPathaoStatus === "Pending") {
    newPathaoStatus = currentOrder.pathao_status;
  }
  return {
    delivery_status: newDeliveryStatus,
    pathao_status: newPathaoStatus,
    payment_status: newPaymentStatus,
    delivered_date: finalDeliveredDate,
    historyUpdates
  };
}
router.get("/", async (req, res) => {
  try {
    const [rows] = await db_default.query(`SELECT ${ORDER_COLUMNS} FROM \`orders\` ORDER BY id DESC`);
    return res.json({ data: rows, total: rows.length });
  } catch (error) {
    console.error("Error fetching orders from MySQL database:", error);
    res.status(500).json({ error: error.message || "Database Error" });
  }
});
async function getSiteCustomerOrderHistory(normalizedPhone) {
  const core10 = normalizedPhone.slice(-10);
  const [rows] = await db_default.query(
    `SELECT o.id, o.code, o.delivery_status, o.payment_status, o.grand_total, o.pathao_status, o.steadfast_status, o.shipping_address, o.created_at, u.phone AS user_phone
     FROM \`orders\` o
     LEFT JOIN \`users\` u ON u.id = o.user_id
     WHERE o.shipping_address LIKE ? OR u.phone LIKE ?
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT 200`,
    [`%${core10}%`, `%${core10}%`]
  );
  const matched = (rows || []).filter((r) => {
    const shipPhone = formatBdPhoneForCourier(parseShippingJson(r.shipping_address).phone || "");
    const usrPhone = formatBdPhoneForCourier(r.user_phone || "");
    return shipPhone === normalizedPhone || usrPhone === normalizedPhone;
  });
  let delivered = 0;
  let cancelled = 0;
  let active = 0;
  let totalSpent = 0;
  for (const r of matched) {
    const ds = String(r.delivery_status || "pending").toLowerCase().trim();
    const ps = String(r.pathao_status || "").toLowerCase().trim();
    const ss = String(r.steadfast_status || "").toLowerCase().trim();
    if (["cancel", "cancelled"].includes(ds) || ["return", "returned", "paid return"].includes(ps) || ["return", "returned", "cancelled"].includes(ss) || ss.includes("return")) {
      cancelled += 1;
    } else if (ds === "delivered" || ps === "delivered" || ps === "partial delivery" || ss === "delivered" || ss.startsWith("partial delivered") && !ss.includes("return")) {
      delivered += 1;
      totalSpent += Number(r.grand_total) || 0;
    } else {
      active += 1;
      totalSpent += Number(r.grand_total) || 0;
    }
  }
  return {
    total: matched.length,
    delivered,
    active,
    cancelled,
    total_spent: Math.round(totalSpent * 100) / 100,
    recent_orders: matched.slice(0, 5).map((r) => ({
      id: r.id,
      code: r.code,
      delivery_status: r.delivery_status,
      payment_status: r.payment_status,
      grand_total: Number(r.grand_total) || 0,
      created_at: r.created_at
    }))
  };
}
router.get("/customer-history/:phone", async (req, res) => {
  try {
    const normalizedPhone = formatBdPhoneForCourier(String(req.params.phone || ""));
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return res.json({ success: true, site_orders: { total: 0, delivered: 0, active: 0, cancelled: 0, total_spent: 0, recent_orders: [] } });
    }
    const siteOrders = await getSiteCustomerOrderHistory(normalizedPhone);
    res.json({ success: true, site_orders: siteOrders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get("/fraud-check/:phone", async (req, res) => {
  try {
    const sf = getSteadfastConfig();
    const normalizedPhone = formatBdPhoneForCourier(String(req.params.phone || ""));
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: "Valid 11-digit BD mobile number (013\u2013019) is required." });
    }
    const [sfRes, siteOrders] = await Promise.all([
      fetch(`${sf.baseUrl}/fraud_check/score/${encodeURIComponent(normalizedPhone)}`, {
        method: "GET",
        headers: {
          "Api-Key": sf.apiKey,
          "Secret-Key": sf.secretKey,
          "Content-Type": "application/json"
        }
      }),
      getSiteCustomerOrderHistory(normalizedPhone)
    ]);
    const data = await sfRes.json();
    if (sfRes.status === 429) {
      return res.status(429).json({
        error: "Steadfast fraud-check rate limit reached. Please try again shortly.",
        site_orders: siteOrders
      });
    }
    if (!sfRes.ok || data?.status === 401 || data?.status === 403) {
      throw new Error(data?.message || "Fraud check failed");
    }
    res.json({
      success: true,
      data: {
        phone: data.phone || normalizedPhone,
        delivery_ratio: data.delivery_ratio ?? null,
        cancellation_ratio: data.cancellation_ratio ?? null,
        volume_band: data.volume_band ?? null,
        volume_range: data.volume_range ?? null,
        delivered_count: data.delivered_count ?? null,
        cancelled_count: data.cancelled_count ?? null,
        total_reports: Number(data.total_reports) || 0,
        fraud_categories: data.fraud_categories && !Array.isArray(data.fraud_categories) ? data.fraud_categories : {},
        doubtful_reports: Boolean(data.doubtful_reports),
        scoring_disabled: Boolean(data.scoring_disabled ?? true),
        site_orders: siteOrders
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.get("/pathao/stores", async (_req, res) => {
  try {
    const data = await pathaoRequest("/aladdin/api/v1/stores", { method: "GET" });
    const stores = Array.isArray(data?.data?.data) ? data.data.data : [];
    res.json({ success: true, stores });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to fetch Pathao stores" });
  }
});
router.get("/proxy-image", async (req, res) => {
  try {
    const rawUrl = String(req.query.url || "").trim();
    const parsed = new URL(rawUrl);
    if (!["https:", "http:"].includes(parsed.protocol) || parsed.hostname !== "shakherhat.com") {
      return res.status(400).json({ error: "Invalid image host" });
    }
    const upstream = await fetch(parsed.toString());
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(buf);
  } catch (err) {
    res.status(400).json({ error: err.message || "Image fetch failed" });
  }
});
router.get("/:id", async (req, res) => {
  try {
    const orderId = req.params.id;
    const row = await fetchOrder(db_default, orderId);
    return res.json(row);
  } catch (error) {
    console.error("Error fetching order by ID from MySQL database:", error);
    res.status(404).json({ error: error.message || "Order not found in database" });
  }
});
router.post("/:id/mark-viewed", async (req, res) => {
  try {
    const orderId = req.params.id;
    const order = await fetchOrder(db_default, orderId);
    if (Number(order.viewed) !== 1) {
      await db_default.query("UPDATE `orders` SET `viewed` = 1 WHERE `id` = ?", [order.id]);
    }
    res.json({ success: true, id: order.id, viewed: 1 });
  } catch (error) {
    res.status(404).json({ error: error.message || "Order not found in database" });
  }
});
async function restoreOrderStockIfNeeded(connection, orderId) {
  const db = getDb();
  const alreadyRestored = db.prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')").get(String(orderId));
  if (alreadyRestored) {
    return { restored: false, alreadyRestored: true, restoredItems: [] };
  }
  const [detailRows] = await connection.query(
    "SELECT product_id, variation, quantity FROM `order_details` WHERE `order_id` = ?",
    [orderId]
  );
  const qtyMap = /* @__PURE__ */ new Map();
  const variantMap = /* @__PURE__ */ new Map();
  for (const d of detailRows) {
    const pid = Number(d.product_id);
    const qty = Number(d.quantity) || 0;
    const variantName = String(d.variation || "").trim();
    if (pid && qty > 0) {
      qtyMap.set(pid, (qtyMap.get(pid) || 0) + qty);
      const vKey = `${pid}::${variantName.toLowerCase()}`;
      const existing = variantMap.get(vKey);
      if (existing) {
        existing.qty += qty;
      } else {
        variantMap.set(vKey, { product_id: pid, variant: variantName, qty });
      }
    }
  }
  const now = getCurrentDateTime();
  const restoredItems = [];
  for (const [pid, qty] of qtyMap.entries()) {
    await connection.query(
      "UPDATE `products` SET `current_stock` = `current_stock` + ?, `updated_at` = ? WHERE `id` = ?",
      [qty, now, pid]
    );
    restoredItems.push({ product_id: pid, qty });
  }
  for (const v of variantMap.values()) {
    await adjustProductStockVariant(connection, v.product_id, v.variant, v.qty, now);
  }
  return { restored: true, alreadyRestored: false, restoredItems };
}
async function adjustProductStockVariant(connection, productId, variation, delta, now) {
  if (!productId || !delta) return;
  const variantStr = String(variation || "").trim();
  if (variantStr && variantStr !== "Standard") {
    await connection.query(
      "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?",
      [delta, now, productId, variantStr]
    );
  } else {
    await connection.query(
      "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
      [delta, now, productId]
    );
  }
}
function recordStockRestoredEvent(orderId, restoredItems, note, eventType = "restored") {
  const db = getDb();
  db.prepare(
    "INSERT INTO order_stock_events (order_id, event_type, items_json, note) VALUES (?, ?, ?, ?)"
  ).run(String(orderId), eventType, JSON.stringify(restoredItems), note);
}
router.post("/:id/sync-pathao", async (req, res) => {
  try {
    const consignment_id = req.body.consignment_id;
    if (!consignment_id) {
      return res.status(400).json({ error: "Missing consignment_id" });
    }
    const order = await fetchOrder(db_default, req.params.id);
    const data = await fetchPathaoStatusBackend(consignment_id);
    const mapped = mapCourierStatus(order, data?.data || data);
    return res.json({ ...data, mapped_delivery_status: mapped.delivery_status });
  } catch (error) {
    console.error("Sync Pathao Error:", error);
    res.status(500).json({ error: error.message });
  }
});
function extractServerLocalCalendarDate(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m) return m[1];
  }
  const d = raw instanceof Date ? raw : new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return getLocalDateString(d);
}
function getOrderItemEditEligibility(order) {
  const ds = String(order?.delivery_status || "").toLowerCase().trim();
  const isCourierBooked = Boolean(
    String(order?.pathao_consignment_id || "").trim() || String(order?.steadfast_consignment_id || "").trim() || String(order?.steadfast_tracking_code || "").trim()
  );
  let bookedRaw = order?.created_at;
  try {
    const history = typeof order?.delivery_status_update_datetime === "string" && order.delivery_status_update_datetime.trim() ? JSON.parse(order.delivery_status_update_datetime) : order?.delivery_status_update_datetime;
    if (history && typeof history === "object" && history.courier_booked) {
      bookedRaw = history.courier_booked;
    }
  } catch {
  }
  const bookedDate = extractServerLocalCalendarDate(bookedRaw);
  const todayDate = getLocalDateString(/* @__PURE__ */ new Date());
  if (["delivered", "cancelled"].includes(ds)) {
    return { allowed: false, reason: `Order is already ${ds}. Item editing is locked \u2014 use Exchange instead.` };
  }
  if (isCourierBooked && bookedDate && bookedDate !== todayDate) {
    return {
      allowed: false,
      reason: `Order was booked with courier on ${bookedDate}. Items can only be edited before booking or on the same day \u2014 please use Exchange instead.`
    };
  }
  return { allowed: true };
}
router.post("/:id/manual-consignment", async (req, res) => {
  const orderId = req.params.id;
  const { consignment_id } = req.body;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });
    await updateDatabase(connection, order.id, {
      pathao_consignment_id: consignment_id,
      shipping_method: "pathao",
      delivery_status_update_datetime: newDatesJson
    });
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, updated_dates: JSON.parse(newDatesJson), order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Manual Consignment Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.post("/:id/send-pathao", async (req, res) => {
  const orderId = req.params.id;
  const requestedStoreId = req.body?.store_id;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    if (String(order.delivery_status || "").trim().toLowerCase() === "delivered") {
      await connection.rollback();
      return res.status(400).json({ error: "Order is delivered and cannot be booked to Pathao." });
    }
    const pathaoData = await createPathaoOrderBackend(order, requestedStoreId);
    const consignmentId = pathaoData.consignment_id;
    const deliveryFee = Number(pathaoData.delivery_fee) || 0;
    const pathaoStatus = String(pathaoData.order_status || "Pending");
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });
    await updateDatabase(connection, order.id, {
      pathao_consignment_id: consignmentId,
      shipping_method: "pathao",
      delivery_status: "confirmed",
      pathao_status: pathaoStatus,
      pathao_delivery_fee: deliveryFee,
      delivery_status_update_datetime: newDatesJson
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    try {
      const cfg = getPathaoEnvConfig();
      const savedStoreId = String(requestedStoreId || cfg.storeId || "");
      const db2 = getDb();
      const feeDefaults = getCourierFeeDefaults(db2);
      const autoCod = computeAutoCodCommission({
        provider: "pathao",
        outcome: "active",
        grandTotal: Number(order.grand_total) || 0,
        deliveryFee,
        customerPaidDeliveryFee: 0,
        commissionPct: feeDefaults.cod_commission_pct
      });
      db2.prepare(`
        INSERT INTO order_expenses (
          order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
          customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, pathao_store_id, updated_at
        )
        VALUES (?, 'pathao', ?, 0, ?, 0, 0, ?, 0, 0, 0, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(order_id) DO UPDATE SET
          courier_provider = 'pathao',
          delivery_fee = CASE WHEN excluded.delivery_fee > 0 THEN excluded.delivery_fee ELSE order_expenses.delivery_fee END,
          pathao_store_id = CASE WHEN excluded.pathao_store_id != '' THEN excluded.pathao_store_id ELSE order_expenses.pathao_store_id END,
          updated_at = CURRENT_TIMESTAMP
      `).run(String(order.id), deliveryFee, autoCod, feeDefaults.packaging_cost, savedStoreId);
    } catch {
    }
    stampLatestExchangeCourierBooking(order.id, {
      provider: "pathao",
      consignmentId: String(consignmentId || ""),
      trackingCode: String(verifiedOrder?.tracking_code || ""),
      status: pathaoStatus,
      deliveryFee
    });
    const db = getDb();
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "SEND_PATHAO",
      "SUCCESS",
      `Order #${order.code} (Store ${requestedStoreId || "default"}) -> CID: ${consignmentId}`
    );
    res.json({
      success: true,
      consignment_id: verifiedOrder.pathao_consignment_id,
      delivery_fee: verifiedOrder.pathao_delivery_fee,
      updated_dates: JSON.parse(newDatesJson),
      order: verifiedOrder
    });
  } catch (err) {
    if (connection) await connection.rollback();
    try {
      getDb().prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
        "SEND_PATHAO",
        "ERROR",
        err.message
      );
    } catch {
    }
    console.error("Send To Pathao Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.put("/:id/payment-status", async (req, res) => {
  const orderId = req.params.id;
  const paymentStatus = req.body.payment_status || "paid";
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const currentPayment = String(order.payment_status || "").trim().toLowerCase();
    const nextPayment = String(paymentStatus || "").trim().toLowerCase();
    if (currentPayment === "paid" && nextPayment !== "paid") {
      await connection.rollback();
      return res.status(400).json({ error: "Payment status is already paid and cannot be changed." });
    }
    await updateDatabase(connection, order.id, {
      payment_status: paymentStatus
    });
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, message: "payment_status updated successfully in MySQL database", payment_status: verifiedOrder.payment_status });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Error updating payment_status:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.put("/:id/pathao-status", async (req, res) => {
  const orderId = req.params.id;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    if (!order.pathao_consignment_id) {
      throw new Error("Order does not have a pathao_consignment_id");
    }
    let pathaoResponseData = req.body.pathao_data;
    if (!pathaoResponseData || Object.keys(pathaoResponseData).length === 0) {
      pathaoResponseData = await fetchPathaoStatusBackend(order.pathao_consignment_id);
    }
    const mapped = mapCourierStatus(order, pathaoResponseData);
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, mapped.historyUpdates);
    const restoreStock = req.body.restore_stock === true;
    await updateDatabase(connection, order.id, {
      pathao_status: mapped.pathao_status,
      delivery_status: mapped.delivery_status,
      payment_status: mapped.payment_status,
      delivered_date: mapped.delivered_date,
      delivery_status_update_datetime: newDatesJson
    });
    const now = getCurrentDateTime();
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = ?, `payment_status` = ?, `updated_at` = ? WHERE `order_id` = ?",
      [mapped.delivery_status, mapped.payment_status, now, order.id]
    );
    let stockResult = { restored: false, alreadyRestored: false, restoredItems: [] };
    if (mapped.delivery_status === "cancelled" && restoreStock) {
      stockResult = await restoreOrderStockIfNeeded(connection, order.id);
    }
    const returnRes = req.body.return_resolution;
    const hasPathaoReturnRes = mapped.delivery_status === "cancelled" && returnRes && typeof returnRes === "object";
    if (hasPathaoReturnRes && returnRes.customer_paid_delivery_fee !== void 0 && Number(returnRes.customer_paid_delivery_fee) > 0) {
      await syncCancelledOrderShippingInMysql(connection, order, Math.max(0, Number(returnRes.customer_paid_delivery_fee) || 0), now);
    }
    await connection.commit();
    if (hasPathaoReturnRes) {
      const db = getDb();
      const feeDefaults = getCourierFeeDefaults(db);
      const existingExp = db.prepare("SELECT * FROM order_expenses WHERE order_id = ?").get(String(order.id));
      const pDelivery = Math.max(
        0,
        Number(returnRes.delivery_fee ?? pathaoResponseData?.delivery_fee ?? order.pathao_delivery_fee ?? existingExp?.delivery_fee) || 0
      );
      const pReturn = Math.max(
        0,
        returnRes.return_fee !== void 0 && returnRes.return_fee !== null && String(returnRes.return_fee).trim() !== "" ? Number(returnRes.return_fee) || 0 : pDelivery > 0 && pDelivery < 110 ? Math.round(pDelivery * 0.5 * 100) / 100 : Math.max(feeDefaults.pathao_return_fee, Math.round(pDelivery * 0.5 * 100) / 100)
      );
      const pCustomerPaid = Math.max(0, Number(returnRes.customer_paid_delivery_fee) || 0);
      const pPackaging = Math.max(0, Number(returnRes.packaging_cost ?? existingExp?.packaging_cost) || 0);
      const pCod = computeAutoCodCommission({
        provider: "pathao",
        outcome: "returned",
        grandTotal: Number(order.grand_total) || 0,
        deliveryFee: pDelivery,
        customerPaidDeliveryFee: pCustomerPaid,
        commissionPct: feeDefaults.cod_commission_pct
      });
      db.prepare(`
        INSERT INTO order_expenses (
          order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
          customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, pathao_store_id, updated_at
        )
        VALUES (?, 'pathao', ?, ?, ?, 0, ?, ?, ?, 1, 1, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(order_id) DO UPDATE SET
          courier_provider = 'pathao',
          delivery_fee = excluded.delivery_fee,
          return_fee = excluded.return_fee,
          cod_commission = excluded.cod_commission,
          cod_commission_manual = 0,
          customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
          packaging_cost = excluded.packaging_cost,
          is_return_loss = 1,
          is_manual = 1,
          updated_at = CURRENT_TIMESTAMP
      `).run(
        String(order.id),
        pDelivery,
        pReturn,
        pCod,
        pCustomerPaid,
        pPackaging,
        Number(existingExp?.other_cost) || 0,
        String(existingExp?.pathao_store_id || "")
      );
    }
    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Pathao sync (${mapped.pathao_status}) restored stock.`);
    }
    const verifiedOrder = await verifyDatabase(connection, order.id);
    return res.json({
      success: true,
      message: "Order status and payment_status updated successfully in database.",
      order: verifiedOrder,
      updated_dates: JSON.parse(newDatesJson),
      delivery_status: verifiedOrder.delivery_status,
      payment_status: verifiedOrder.payment_status,
      pathao_status: verifiedOrder.pathao_status,
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Order Transaction Error:", err);
    return res.status(err.message.includes("not have a pathao_consignment_id") ? 400 : 500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.get("/:id/items", async (req, res) => {
  try {
    const order = await fetchOrder(db_default, req.params.id);
    const [items] = await db_default.query(
      `SELECT od.*, p.name AS product_name, p.barcode AS product_barcode, p.unit_price AS catalog_price, p.purchase_price, p.current_stock, p.variations AS product_variations,
              u.file_name AS thumbnail_file_name
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       WHERE od.order_id = ?
       ORDER BY od.id ASC`,
      [order.id]
    );
    const productIds = Array.from(new Set(items.map((i) => i.product_id).filter(Boolean)));
    const stocksByProduct = {};
    const stockMetaByProduct = {};
    if (productIds.length > 0) {
      const placeholders = productIds.map(() => "?").join(",");
      const [stockRows] = await db_default.query(
        `SELECT ps.product_id, ps.variant, ps.sku, ps.qty, ps_u.file_name AS variant_image_file_name
         FROM \`product_stocks\` ps
         LEFT JOIN \`uploads\` ps_u ON ps_u.id = ps.image
         WHERE ps.product_id IN (${placeholders})`,
        productIds
      );
      for (const s of stockRows) {
        if (!stocksByProduct[s.product_id]) stocksByProduct[s.product_id] = [];
        if (!stockMetaByProduct[s.product_id]) stockMetaByProduct[s.product_id] = [];
        if (s.variant) stocksByProduct[s.product_id].push(s.variant);
        stockMetaByProduct[s.product_id].push({
          variant: String(s.variant || "").trim(),
          sku: String(s.sku || "").trim(),
          qty: Number(s.qty) || 0,
          variant_image_file_name: s.variant_image_file_name || null
        });
      }
    }
    const enriched = items.map((item) => {
      const metaList = stockMetaByProduct[item.product_id] || [];
      const itemVar = String(item.variation || "").trim().toLowerCase();
      const matchedStock = metaList.find((m) => m.variant.toLowerCase() === itemVar) || (metaList.length === 1 ? metaList[0] : void 0);
      const imageFile = matchedStock?.variant_image_file_name || item.thumbnail_file_name;
      return {
        ...item,
        sku: matchedStock?.sku || item.product_barcode || "",
        thumbnail_url: buildUploadUrl(imageFile),
        available_stock: matchedStock ? matchedStock.qty : Number(item.current_stock) || 0,
        available_variation_stocks: metaList.length > 0 ? metaList.map((m) => ({ variant: m.variant || "Standard", qty: m.qty })) : [{ variant: item.variation || "Standard", qty: Number(item.current_stock) || 0 }],
        available_variations: stocksByProduct[item.product_id]?.length ? stocksByProduct[item.product_id] : item.variation ? [item.variation] : ["Standard"]
      };
    });
    const db = getDb();
    const editHistory = db.prepare("SELECT * FROM order_item_edit_history WHERE order_id = ? ORDER BY created_at DESC LIMIT 10").all(String(order.id));
    const alreadyStockRestored = Boolean(
      db.prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')").get(String(order.id))
    );
    res.json({
      success: true,
      order_id: order.id,
      items: enriched,
      edit_history: editHistory,
      already_stock_restored: alreadyStockRestored
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.put("/:id/items", async (req, res) => {
  const orderId = req.params.id;
  const incomingItems = Array.isArray(req.body.items) ? req.body.items : [];
  if (incomingItems.length === 0) {
    return res.status(400).json({ error: "Order must contain at least one item." });
  }
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const eligibility = getOrderItemEditEligibility(order);
    if (!eligibility.allowed) {
      await connection.rollback();
      return res.status(403).json({ error: eligibility.reason || "Order items cannot be edited; please use Exchange." });
    }
    const [existingRows] = await connection.query(
      "SELECT * FROM `order_details` WHERE `order_id` = ?",
      [order.id]
    );
    const stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, incomingItems, getCurrentDateTime());
    const previousShipping = existingRows.reduce((sum, r) => sum + (Number(r.shipping_cost) || 0), 0);
    const hasExplicitShippingTotal = req.body?.shipping_total !== void 0 && req.body?.shipping_total !== null;
    const hasPerItemShipping = incomingItems.some((it) => it.shipping_cost !== void 0);
    const orderShippingTotal = hasExplicitShippingTotal ? Math.max(0, Number(req.body.shipping_total) || 0) : hasPerItemShipping ? incomingItems.reduce((sum, it) => sum + (Number(it.shipping_cost) || 0), 0) : previousShipping;
    const existingById = new Map(existingRows.map((r) => [Number(r.id), r]));
    const keptIds = /* @__PURE__ */ new Set();
    const now = getCurrentDateTime();
    let newGrossTotal = 0;
    let itemCouponTotal = 0;
    for (let idx = 0; idx < incomingItems.length; idx++) {
      const item = incomingItems[idx];
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Math.max(0, Number(item.price) || 0);
      const lineTotal = unitPrice * qty;
      const existingId = item.order_detail_id ? Number(item.order_detail_id) : null;
      const existingRow = existingId ? existingById.get(existingId) : null;
      const shippingCost = hasExplicitShippingTotal ? idx === 0 ? orderShippingTotal : 0 : item.shipping_cost !== void 0 ? Math.max(0, Number(item.shipping_cost) || 0) : idx === 0 ? orderShippingTotal : 0;
      const tax = item.tax !== void 0 ? Number(item.tax) || 0 : Number(existingRow?.tax) || 0;
      const couponDiscount = item.coupon_discount !== void 0 ? Number(item.coupon_discount) || 0 : Number(existingRow?.coupon_discount) || 0;
      newGrossTotal += lineTotal + shippingCost + tax;
      itemCouponTotal += couponDiscount;
      if (existingId && existingRow) {
        keptIds.add(existingId);
        await connection.query(
          `UPDATE \`order_details\`
           SET \`product_id\` = ?, \`variation\` = ?, \`price\` = ?, \`shipping_cost\` = ?, \`tax\` = ?, \`coupon_discount\` = ?, \`quantity\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ? AND \`order_id\` = ?`,
          [Number(item.product_id), item.variation || null, lineTotal, shippingCost, tax, couponDiscount, qty, now, existingId, order.id]
        );
      } else {
        await connection.query(
          `INSERT INTO \`order_details\`
           (\`order_id\`, \`seller_id\`, \`product_id\`, \`variation\`, \`price\`, \`coupon_discount\`, \`tax\`, \`shipping_cost\`, \`quantity\`, \`payment_status\`, \`delivery_status\`, \`shipping_type\`, \`created_at\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.id,
            order.seller_id || 9,
            Number(item.product_id),
            item.variation || null,
            lineTotal,
            couponDiscount,
            tax,
            shippingCost,
            qty,
            order.payment_status || "unpaid",
            order.delivery_status || "pending",
            order.shipping_type || "home_delivery",
            now,
            now
          ]
        );
      }
    }
    for (const row of existingRows) {
      if (!keptIds.has(Number(row.id))) {
        await connection.query("DELETE FROM `order_details` WHERE `id` = ? AND `order_id` = ?", [row.id, order.id]);
      }
    }
    const orderCoupon = Number(order.coupon_discount) || 0;
    const effectiveDiscount = orderCoupon > 0 && itemCouponTotal > 0 ? Math.max(orderCoupon, itemCouponTotal) : orderCoupon + itemCouponTotal;
    const newGrandTotal = Math.max(0, newGrossTotal - effectiveDiscount);
    await updateDatabase(connection, order.id, { grand_total: newGrandTotal });
    await connection.commit();
    const db = getDb();
    db.prepare(
      `INSERT INTO order_item_edit_history (order_id, action, old_items_json, new_items_json, old_total, new_total, edited_by)
       VALUES (?, 'edit_items', ?, ?, ?, ?, ?)`
    ).run(
      String(order.id),
      JSON.stringify(existingRows),
      JSON.stringify(incomingItems),
      Number(order.grand_total) || 0,
      newGrandTotal,
      "admin"
    );
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder, grand_total: newGrandTotal });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Edit Order Items Error:", err);
    res.status(err?.message?.includes("Insufficient stock") ? 400 : 500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.delete("/:id", async (req, res) => {
  const orderId = req.params.id;
  const restoreStock = req.body?.restore_stock !== false;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const stockResult = restoreStock ? await restoreOrderStockIfNeeded(connection, order.id) : { restored: false, alreadyRestored: false, restoredItems: [] };
    await connection.query("DELETE FROM `order_details` WHERE `order_id` = ?", [order.id]);
    await connection.query("DELETE FROM `orders` WHERE `id` = ?", [order.id]);
    await connection.commit();
    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Order #${order.code} deleted; stock restored.`);
    }
    res.json({
      success: true,
      deleted_id: order.id,
      stock_restored: stockResult.restored
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Delete Order Error:", err);
    res.status(err.message?.includes("not found") ? 404 : 500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.put("/:id/status", async (req, res) => {
  const orderId = req.params.id;
  const nextStatus = String(req.body.delivery_status || "").trim().toLowerCase();
  if (!nextStatus) {
    return res.status(400).json({ error: "Missing delivery_status" });
  }
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const currentDelivery = String(order.delivery_status || "").trim().toLowerCase();
    if ((currentDelivery === "delivered" || currentDelivery === "cancelled") && nextStatus !== currentDelivery) {
      await connection.rollback();
      return res.status(400).json({ error: `Delivery status is ${currentDelivery} and cannot be changed.` });
    }
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { [nextStatus]: now });
    const updates = {
      delivery_status: nextStatus,
      delivery_status_update_datetime: newDatesJson
    };
    if (nextStatus === "delivered" && (!order.delivered_date || order.delivered_date === "null")) {
      updates.delivered_date = now;
    }
    await updateDatabase(connection, order.id, updates);
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?",
      [nextStatus, now, order.id]
    );
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.put("/:id/details", async (req, res) => {
  const orderId = req.params.id;
  const { payment_status, delivery_status, shipping_method, tracking_code } = req.body || {};
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const currentDelivery = String(order.delivery_status || "").trim().toLowerCase();
    const currentPayment = String(order.payment_status || "").trim().toLowerCase();
    const now = getCurrentDateTime();
    const updates = {};
    let normalizedDelivery = null;
    if (typeof delivery_status === "string" && delivery_status.trim()) {
      normalizedDelivery = delivery_status.trim().toLowerCase();
      if ((currentDelivery === "delivered" || currentDelivery === "cancelled") && normalizedDelivery !== currentDelivery) {
        await connection.rollback();
        return res.status(400).json({ error: `Delivery status is ${currentDelivery} and cannot be changed.` });
      }
      updates.delivery_status = normalizedDelivery;
      updates.delivery_status_update_datetime = mergeDeliveryHistory(order.delivery_status_update_datetime, {
        [normalizedDelivery]: now
      });
      if (normalizedDelivery === "delivered" && (!order.delivered_date || order.delivered_date === "null")) {
        updates.delivered_date = now;
      }
    }
    let normalizedPayment = null;
    if (typeof payment_status === "string" && payment_status.trim()) {
      normalizedPayment = payment_status.trim().toLowerCase() === "paid" ? "paid" : "unpaid";
      if (currentPayment === "paid" && normalizedPayment !== "paid") {
        await connection.rollback();
        return res.status(400).json({ error: "Payment status is already paid and cannot be changed." });
      }
      updates.payment_status = normalizedPayment;
    }
    if (shipping_method !== void 0) {
      const cleanedMethod = String(shipping_method || "").trim();
      if (currentDelivery === "delivered" && cleanedMethod !== String(order.shipping_method || "").trim()) {
        await connection.rollback();
        return res.status(400).json({ error: "Order is delivered and shipping system cannot be changed." });
      }
      updates.shipping_method = cleanedMethod || null;
    }
    if (tracking_code !== void 0) {
      const cleanedTracking = String(tracking_code || "").trim();
      if (currentDelivery === "delivered" && cleanedTracking !== String(order.tracking_code || "").trim()) {
        await connection.rollback();
        return res.status(400).json({ error: "Order is delivered and tracking code cannot be changed." });
      }
      updates.tracking_code = cleanedTracking || null;
    }
    if (Object.keys(updates).length > 0) {
      await updateDatabase(connection, order.id, updates);
    }
    if (normalizedDelivery || normalizedPayment) {
      const detailSets = [];
      const detailVals = [];
      if (normalizedDelivery) {
        detailSets.push("`delivery_status` = ?");
        detailVals.push(normalizedDelivery);
      }
      if (normalizedPayment) {
        detailSets.push("`payment_status` = ?");
        detailVals.push(normalizedPayment);
      }
      detailSets.push("`updated_at` = ?");
      detailVals.push(now, order.id);
      await connection.query(
        `UPDATE \`order_details\` SET ${detailSets.join(", ")} WHERE \`order_id\` = ?`,
        detailVals
      );
    }
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.post("/:id/cancel", async (req, res) => {
  const orderId = req.params.id;
  const restoreStock = req.body.restore_stock !== false;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const currentDelivery = String(order.delivery_status || "").trim().toLowerCase();
    if (currentDelivery === "delivered") {
      await connection.rollback();
      return res.status(400).json({ error: "Delivered order status cannot be changed." });
    }
    const now = getCurrentDateTime();
    const stockResult = restoreStock ? await restoreOrderStockIfNeeded(connection, order.id) : { restored: false, alreadyRestored: false, restoredItems: [] };
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { cancelled: now });
    await updateDatabase(connection, order.id, {
      delivery_status: "cancelled",
      delivery_status_update_datetime: newDatesJson
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'cancelled', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );
    await connection.commit();
    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, "Order cancelled without deletion; stock restored.");
    }
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      order: verifiedOrder,
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Cancel Order Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
async function createSteadfastOrderBackend(order, options) {
  const sf = getSteadfastConfig();
  const shipping = parseShippingJson(order.shipping_address);
  const defaultCod = computeDefaultOrderCodAmount(order);
  const resolvedCod = options?.codAmount !== void 0 ? Math.max(0, Math.round(Number(options.codAmount) || 0)) : defaultCod;
  let itemDescription = options?.itemDescription ? String(options.itemDescription).trim() : "";
  let totalLot = options?.totalLot !== void 0 ? Math.max(1, Number(options.totalLot) || 1) : 0;
  if ((!itemDescription || !totalLot) && order?.id) {
    try {
      const [detailRows] = await db_default.query(
        `SELECT od.variation, od.quantity, p.name AS product_name
         FROM \`order_details\` od
         LEFT JOIN \`products\` p ON p.id = od.product_id
         WHERE od.order_id = ?`,
        [order.id]
      );
      if (Array.isArray(detailRows) && detailRows.length > 0) {
        if (!totalLot) {
          totalLot = Math.max(1, detailRows.reduce((s, r) => s + (Number(r.quantity) || 0), 0));
        }
        if (!itemDescription) {
          itemDescription = detailRows.map((r) => `${r.product_name || "Item"}${r.variation ? ` (${r.variation})` : ""} x${Number(r.quantity) || 1}`).join(", ");
        }
      }
    } catch {
    }
  }
  const rawInvoice = String(options?.invoice || order.code || order.id).replace(/[^a-zA-Z0-9_-]/g, "-");
  const phone = formatBdPhoneForCourier(shipping.phone || "");
  const altPhoneRaw = String(options?.alternativePhone || "").trim();
  const altPhone = /^01[3-9]\d{8}$/.test(formatBdPhoneForCourier(altPhoneRaw)) && altPhoneRaw ? formatBdPhoneForCourier(altPhoneRaw) : "";
  const emailRaw = String(options?.recipientEmail || shipping.email || "").trim();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : "";
  const payload = {
    invoice: sanitizeSteadfastText(rawInvoice, 100),
    recipient_name: sanitizeSteadfastText(shipping.name || "Customer", 100),
    recipient_phone: sanitizeSteadfastText(phone, 40),
    recipient_address: sanitizeSteadfastText(shipping.address || "Dhaka, Bangladesh", 490),
    cod_amount: Math.min(1e6, Math.max(0, resolvedCod)),
    note: sanitizeSteadfastText(options?.note || order.order_note || "", 480),
    total_lot: totalLot || 1
  };
  if (itemDescription) {
    payload.item_description = sanitizeSteadfastText(itemDescription, 255);
  }
  if (options?.exchange) {
    payload.exchange = true;
  }
  if (altPhone && altPhone !== phone) {
    payload.alternative_phone = altPhone;
  }
  if (validEmail) {
    payload.recipient_email = validEmail;
  }
  const sfRes = await fetch(`${sf.baseUrl}/create_order`, {
    method: "POST",
    headers: {
      "Api-Key": sf.apiKey,
      "Secret-Key": sf.secretKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  const sfData = await sfRes.json();
  if (!sfRes.ok || sfData?.status !== 200) {
    if (sfData?.code === "SERVICE_TEMPORARILY_SUSPENDED") {
      throw new Error(`Steadfast delivery temporarily suspended to destination: ${sfData?.message || "Service disruption"}`);
    }
    if (sfData?.errors && typeof sfData.errors === "object") {
      const errList = Object.values(sfData.errors).flat().map((v) => String(v || "").trim()).filter(Boolean);
      if (errList.length > 0) throw new Error(errList.join(" "));
    }
    throw new Error(sfData?.message || "Failed to create Steadfast consignment");
  }
  return {
    ...sfData.consignment || {},
    service_alert: sfData.service_alert || null
  };
}
router.post("/:id/send-steadfast", async (req, res) => {
  const orderId = req.params.id;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    if (String(order.delivery_status || "").trim().toLowerCase() === "delivered") {
      await connection.rollback();
      return res.status(400).json({ error: "Order is delivered and cannot be booked to Steadfast." });
    }
    const consignment = await createSteadfastOrderBackend(order);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });
    await updateDatabase(connection, order.id, {
      steadfast_consignment_id: String(consignment.consignment_id || ""),
      steadfast_tracking_code: String(consignment.tracking_code || ""),
      steadfast_status: String(consignment.status || "in_review"),
      shipping_method: "steadfast",
      delivery_status: "confirmed",
      delivery_status_update_datetime: newDatesJson
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    stampLatestExchangeCourierBooking(order.id, {
      provider: "steadfast",
      consignmentId: String(consignment.consignment_id || ""),
      trackingCode: String(consignment.tracking_code || ""),
      status: String(consignment.status || "in_review"),
      deliveryFee: 0
    });
    const db = getDb();
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "SEND_STEADFAST",
      "SUCCESS",
      `Order #${order.code} -> CID: ${consignment.consignment_id}`
    );
    res.json({ success: true, consignment, service_alert: consignment.service_alert || null, order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    const db = getDb();
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "SEND_STEADFAST",
      "ERROR",
      err.message
    );
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.get("/:id/steadfast-trackings", async (req, res) => {
  try {
    const sf = getSteadfastConfig();
    const order = await fetchOrder(db_default, req.params.id);
    const invoice = String(req.query.invoice || order.code || order.id).trim();
    const sfRes = await fetch(`${sf.baseUrl}/trackings_by_invoice/${encodeURIComponent(invoice)}`, {
      method: "GET",
      headers: {
        "Api-Key": sf.apiKey,
        "Secret-Key": sf.secretKey,
        "Content-Type": "application/json"
      }
    });
    const rawText = await sfRes.text();
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = { message: rawText };
    }
    if (!sfRes.ok || data?.status === 401 || data?.status === 403 || !data || typeof data.tracking === "undefined") {
      const msg = String(data?.message || rawText || "Tracking timeline not found for this invoice.");
      return res.status(sfRes.status >= 400 ? sfRes.status : 404).json({
        error: msg.includes("Unauthorized") ? `Steadfast tracking unavailable for invoice ${invoice} (booked outside this API key or invoice mismatch).` : msg
      });
    }
    res.json({
      success: true,
      invoice,
      tracking: Array.isArray(data?.tracking) ? data.tracking : []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
async function fetchSteadfastLiveStatus(order, inputCid, inputTracking) {
  const sf = getSteadfastConfig();
  const cid = String(inputCid || order.steadfast_consignment_id || "").trim();
  const trackingCode = String(inputTracking || order.steadfast_tracking_code || "").trim();
  const invoiceCode = String(order.code || "").trim();
  if (!cid && !trackingCode && !invoiceCode) {
    throw new Error("Provide a Steadfast Consignment ID, Tracking Code, or Order Invoice.");
  }
  const endpoint = cid ? `${sf.baseUrl}/status_with_return_status_by_cid/${encodeURIComponent(cid)}` : trackingCode ? `${sf.baseUrl}/status_by_trackingcode/${encodeURIComponent(trackingCode)}` : `${sf.baseUrl}/status_by_invoice/${encodeURIComponent(invoiceCode)}`;
  const sfRes = await fetch(endpoint, {
    method: "GET",
    headers: {
      "Api-Key": sf.apiKey,
      "Secret-Key": sf.secretKey,
      "Content-Type": "application/json"
    }
  });
  const sfData = await sfRes.json();
  if (!sfRes.ok || sfData?.status !== 200) {
    throw new Error(sfData?.message || "Failed to fetch Steadfast delivery status");
  }
  const rawStatus = String(sfData.return_status || sfData.delivery_status || "");
  const mapped = mapSteadfastStatus(rawStatus);
  return {
    rawStatus,
    mapped,
    consignmentId: cid || (sfData.consignment_id ? String(sfData.consignment_id) : order.steadfast_consignment_id || ""),
    trackingCode: trackingCode || (sfData.tracking_code ? String(sfData.tracking_code) : order.steadfast_tracking_code || ""),
    sfData
  };
}
async function commitSteadfastStatusUpdate(connection, order, rawStatus, consignmentId, trackingCode) {
  const mapped = mapSteadfastStatus(rawStatus);
  const now = getCurrentDateTime();
  const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, {
    [mapped.delivery_status]: now
  });
  const updates = {
    steadfast_consignment_id: consignmentId || order.steadfast_consignment_id,
    steadfast_tracking_code: trackingCode || order.steadfast_tracking_code,
    steadfast_status: mapped.steadfast_status,
    shipping_method: "steadfast",
    delivery_status: mapped.delivery_status,
    delivery_status_update_datetime: newDatesJson
  };
  if (mapped.payment_status === "paid") {
    updates.payment_status = "paid";
  }
  if (mapped.delivery_status === "delivered" && (!order.delivered_date || order.delivered_date === "null")) {
    updates.delivered_date = now;
  }
  await updateDatabase(connection, order.id, updates);
  if (mapped.payment_status === "paid") {
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = ?, `payment_status` = 'paid', `updated_at` = ? WHERE `order_id` = ?",
      [mapped.delivery_status, now, order.id]
    );
  } else {
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?",
      [mapped.delivery_status, now, order.id]
    );
  }
  return { mapped, newDatesJson };
}
router.post("/:id/steadfast-consignment", async (req, res) => {
  const orderId = req.params.id;
  const consignmentId = String(req.body.consignment_id || "").trim();
  if (!consignmentId) {
    return res.status(400).json({ error: "Missing consignment_id" });
  }
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });
    await updateDatabase(connection, order.id, {
      steadfast_consignment_id: consignmentId,
      shipping_method: "steadfast",
      delivery_status_update_datetime: newDatesJson
    });
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.post("/:id/sync-steadfast", async (req, res) => {
  const orderId = req.params.id;
  const previewOnly = Boolean(req.body.preview_only);
  const connection = await db_default.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const live = await fetchSteadfastLiveStatus(order, req.body.consignment_id, req.body.tracking_code);
    const requiresPartialResolution = isSteadfastPartialReturnStatus(live.rawStatus);
    if (previewOnly || requiresPartialResolution && req.body.auto_commit !== true) {
      return res.json({
        success: true,
        preview_only: true,
        requires_partial_resolution: requiresPartialResolution,
        live_status: live.rawStatus,
        mapped: live.mapped,
        consignment_id: live.consignmentId,
        tracking_code: live.trackingCode
      });
    }
    await connection.beginTransaction();
    await commitSteadfastStatusUpdate(connection, order, live.rawStatus, live.consignmentId, live.trackingCode);
    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, live_status: live.rawStatus, order: verifiedOrder });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.put("/:id/steadfast-status", async (req, res) => {
  const orderId = req.params.id;
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const incoming = req.body.steadfast_data;
    let rawStatus = incoming?.live_status;
    let cid = incoming?.consignment_id;
    let tracking = incoming?.tracking_code;
    if (!rawStatus) {
      const live = await fetchSteadfastLiveStatus(order);
      rawStatus = live.rawStatus;
      cid = live.consignmentId;
      tracking = live.trackingCode;
    }
    const restoreStock = req.body.restore_stock === true;
    const partialResolution = req.body.partial_resolution;
    if (isSteadfastPartialReturnStatus(rawStatus) && partialResolution && typeof partialResolution === "object") {
      const [existingRows] = await connection.query(
        `SELECT od.*, p.name AS product_name
         FROM \`order_details\` od
         LEFT JOIN \`products\` p ON p.id = od.product_id
         WHERE od.order_id = ?
         ORDER BY od.id ASC`,
        [order.id]
      );
      const keptByDetailId = /* @__PURE__ */ new Map();
      const rawItems = Array.isArray(partialResolution.items) ? partialResolution.items : [];
      for (const item of rawItems) {
        if (item?.order_detail_id !== void 0) {
          keptByDetailId.set(Number(item.order_detail_id), Math.max(0, Math.floor(Number(item.kept_qty) || 0)));
        }
      }
      const resolvedKeptRows = existingRows.map((r) => {
        const origQty = Math.max(1, Number(r.quantity) || 1);
        const requestedKept = keptByDetailId.has(Number(r.id)) ? keptByDetailId.get(Number(r.id)) : 0;
        const keptQty = Math.min(origQty, Math.max(0, requestedKept));
        return { row: r, origQty, keptQty };
      }).filter((x) => x.keptQty > 0);
      const totalKeptQty = resolvedKeptRows.reduce((sum, x) => sum + x.keptQty, 0);
      const isPartialDelivery = partialResolution.mode !== "return_all" && totalKeptQty > 0;
      const previousShippingTotal = existingRows.reduce((sum, r) => sum + (Number(r.shipping_cost) || 0), 0);
      const hasDeliveryChargeOverride = partialResolution.delivery_charge !== void 0 && partialResolution.delivery_charge !== null && String(partialResolution.delivery_charge).trim() !== "";
      const deliveryCharge = hasDeliveryChargeOverride ? Math.max(0, Number(partialResolution.delivery_charge) || 0) : previousShippingTotal;
      const hasDiscountOverride = partialResolution.discount !== void 0 && partialResolution.discount !== null && String(partialResolution.discount).trim() !== "";
      const discountOverride = hasDiscountOverride ? Math.max(0, Number(partialResolution.discount) || 0) : null;
      const db = getDb();
      const now = getCurrentDateTime();
      if (isPartialDelivery) {
        const alreadyRestored = Boolean(
          db.prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')").get(String(order.id))
        );
        const keptIncomingPayload = resolvedKeptRows.map((x, idx) => {
          const r = x.row;
          const unitPrice = (Number(r.price) || 0) / x.origQty;
          const lineTotal = Math.round(unitPrice * x.keptQty * 100) / 100;
          const tax = Math.round((Number(r.tax) || 0) / x.origQty * x.keptQty * 100) / 100;
          const couponDiscount = Math.round((Number(r.coupon_discount) || 0) / x.origQty * x.keptQty * 100) / 100;
          return {
            order_detail_id: Number(r.id),
            product_id: Number(r.product_id),
            product_name: r.product_name || `Product #${r.product_id}`,
            variation: r.variation || "",
            quantity: x.keptQty,
            price: unitPrice,
            line_total: lineTotal,
            tax,
            coupon_discount: couponDiscount,
            shipping_cost: idx === 0 ? deliveryCharge : 0
          };
        });
        let stockAdjustments = [];
        if (!alreadyRestored && restoreStock) {
          stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, keptIncomingPayload, now);
        }
        const keptIds = new Set(keptIncomingPayload.map((k) => k.order_detail_id));
        const markPaid = Boolean(partialResolution.mark_paid);
        const targetPaymentStatus = markPaid ? "paid" : order.payment_status || "unpaid";
        for (const r of existingRows) {
          if (!keptIds.has(Number(r.id))) {
            await connection.query("DELETE FROM `order_details` WHERE `id` = ? AND `order_id` = ?", [r.id, order.id]);
          }
        }
        let newGrossTotal = 0;
        let keptItemCouponTotal = 0;
        for (const k of keptIncomingPayload) {
          const itemCoupon = discountOverride !== null ? 0 : k.coupon_discount;
          newGrossTotal += k.line_total + k.shipping_cost + k.tax;
          keptItemCouponTotal += itemCoupon;
          await connection.query(
            `UPDATE \`order_details\`
             SET \`price\` = ?, \`shipping_cost\` = ?, \`tax\` = ?, \`coupon_discount\` = ?, \`quantity\` = ?, \`delivery_status\` = 'delivered', \`payment_status\` = ?, \`updated_at\` = ?
             WHERE \`id\` = ? AND \`order_id\` = ?`,
            [
              k.line_total,
              k.shipping_cost,
              k.tax,
              itemCoupon,
              k.quantity,
              targetPaymentStatus,
              now,
              k.order_detail_id,
              order.id
            ]
          );
        }
        const existingItemCouponTotal = existingRows.reduce((s, r) => s + (Number(r.coupon_discount) || 0), 0);
        const orderCoupon = Number(order.coupon_discount) || 0;
        const effectiveDiscount = discountOverride !== null ? discountOverride : existingItemCouponTotal > 0 ? keptItemCouponTotal : orderCoupon;
        const newGrandTotal = Math.max(0, Math.round((newGrossTotal - effectiveDiscount) * 100) / 100);
        const newDatesJson3 = mergeDeliveryHistory(order.delivery_status_update_datetime, { delivered: now });
        const orderUpdates = {
          steadfast_consignment_id: cid || order.steadfast_consignment_id,
          steadfast_tracking_code: tracking || order.steadfast_tracking_code,
          steadfast_status: "Partial Delivered",
          shipping_method: "steadfast",
          delivery_status: "delivered",
          grand_total: newGrandTotal,
          delivery_status_update_datetime: newDatesJson3
        };
        if (discountOverride !== null) {
          orderUpdates.coupon_discount = effectiveDiscount;
        }
        if (markPaid) {
          orderUpdates.payment_status = "paid";
        }
        if (!order.delivered_date || order.delivered_date === "null") {
          orderUpdates.delivered_date = now;
        }
        await updateDatabase(connection, order.id, orderUpdates);
        await connection.commit();
        const restoredItems = stockAdjustments.filter((a) => Number(a.delta) > 0).map((a) => ({ product_id: a.product_id, qty: a.delta, variation: a.variation }));
        if (restoredItems.length > 0) {
          recordStockRestoredEvent(
            order.id,
            restoredItems,
            `Steadfast partial delivery (${rawStatus}) restored returned items to stock.`,
            "partial_restored"
          );
        }
        db.prepare(
          `INSERT INTO order_item_edit_history (order_id, action, old_items_json, new_items_json, old_total, new_total, edited_by)
           VALUES (?, 'partial_delivery_return', ?, ?, ?, ?, ?)`
        ).run(
          String(order.id),
          JSON.stringify(existingRows),
          JSON.stringify(keptIncomingPayload),
          Number(order.grand_total) || 0,
          newGrandTotal,
          "admin"
        );
        const verifiedOrder3 = await verifyDatabase(connection, order.id);
        return res.json({
          success: true,
          partial_resolution_mode: "partial",
          order: verifiedOrder3,
          mapped: { delivery_status: "delivered", steadfast_status: "Partial Delivered", ...markPaid ? { payment_status: "paid" } : {} },
          updated_dates: JSON.parse(newDatesJson3),
          stock_restored: restoredItems.length > 0,
          already_restored: alreadyRestored,
          restored_items: restoredItems
        });
      }
      const { mapped: mapped2, newDatesJson: newDatesJson2 } = await commitSteadfastStatusUpdate(connection, order, rawStatus, cid, tracking);
      if (mapped2.delivery_status !== "cancelled") {
        await updateDatabase(connection, order.id, { delivery_status: "cancelled" });
        await connection.query(
          "UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?",
          ["cancelled", now, order.id]
        );
        mapped2.delivery_status = "cancelled";
      }
      if (hasDeliveryChargeOverride) {
        await syncCancelledOrderShippingInMysql(connection, order, deliveryCharge, now);
      }
      let stockResult2 = { restored: false, alreadyRestored: false, restoredItems: [] };
      if (restoreStock) {
        stockResult2 = await restoreOrderStockIfNeeded(connection, order.id);
      }
      await connection.commit();
      if (stockResult2.restored) {
        recordStockRestoredEvent(
          order.id,
          stockResult2.restoredItems,
          `Steadfast return-all with delivery charge (${mapped2.steadfast_status}) restored stock.`
        );
      }
      const hasCourierDeliveryOverride = partialResolution.courier_delivery_fee !== void 0 && partialResolution.courier_delivery_fee !== null && String(partialResolution.courier_delivery_fee).trim() !== "";
      const hasPackagingOverride = partialResolution.packaging_cost !== void 0 && partialResolution.packaging_cost !== null && String(partialResolution.packaging_cost).trim() !== "";
      if (hasDeliveryChargeOverride || hasCourierDeliveryOverride || hasPackagingOverride) {
        const existingExp = db.prepare("SELECT * FROM order_expenses WHERE order_id = ?").get(String(order.id));
        const feeDefaults = getCourierFeeDefaults(db);
        const courierDeliveryFee = hasCourierDeliveryOverride ? Math.max(0, Number(partialResolution.courier_delivery_fee) || 0) : existingExp && Number(existingExp.delivery_fee) > 0 ? Number(existingExp.delivery_fee) : feeDefaults.steadfast_delivery_fee;
        const packagingCostVal = hasPackagingOverride ? Math.max(0, Number(partialResolution.packaging_cost) || 0) : Number(existingExp?.packaging_cost) || 0;
        const autoCod = computeAutoCodCommission({
          provider: "steadfast",
          outcome: "returned",
          grandTotal: Number(order.grand_total) || 0,
          deliveryFee: courierDeliveryFee,
          customerPaidDeliveryFee: deliveryCharge,
          commissionPct: feeDefaults.cod_commission_pct
        });
        db.prepare(`
          INSERT INTO order_expenses (
            order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
            customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, updated_at
          )
          VALUES (?, 'steadfast', ?, ?, ?, 0, ?, ?, ?, 1, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(order_id) DO UPDATE SET
            courier_provider = 'steadfast',
            delivery_fee = excluded.delivery_fee,
            cod_commission = excluded.cod_commission,
            customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
            packaging_cost = excluded.packaging_cost,
            is_return_loss = 1,
            is_manual = 1,
            updated_at = CURRENT_TIMESTAMP
        `).run(
          String(order.id),
          courierDeliveryFee,
          Number(existingExp?.return_fee) || 0,
          autoCod,
          deliveryCharge,
          packagingCostVal,
          Number(existingExp?.other_cost) || 0
        );
      }
      const verifiedOrder2 = await verifyDatabase(connection, order.id);
      return res.json({
        success: true,
        partial_resolution_mode: "return_all",
        order: verifiedOrder2,
        mapped: mapped2,
        updated_dates: JSON.parse(newDatesJson2),
        stock_restored: stockResult2.restored,
        already_restored: stockResult2.alreadyRestored,
        restored_items: stockResult2.restoredItems
      });
    }
    const { mapped, newDatesJson } = await commitSteadfastStatusUpdate(connection, order, rawStatus, cid, tracking);
    let stockResult = { restored: false, alreadyRestored: false, restoredItems: [] };
    if (mapped.delivery_status === "cancelled" && restoreStock) {
      stockResult = await restoreOrderStockIfNeeded(connection, order.id);
    }
    await connection.commit();
    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Steadfast sync (${mapped.steadfast_status}) restored stock.`);
    }
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      order: verifiedOrder,
      mapped,
      updated_dates: JSON.parse(newDatesJson),
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems
    });
  } catch (err) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.get("/:id/expenses", async (req, res) => {
  try {
    const order = await fetchOrder(db_default, req.params.id);
    const db = getDb();
    const row = db.prepare("SELECT * FROM order_expenses WHERE order_id = ?").get(String(order.id));
    const feeDefaults = getCourierFeeDefaults(db);
    const [shipRows] = await db_default.query(
      "SELECT COALESCE(SUM(shipping_cost), 0) AS shipping_total FROM `order_details` WHERE `order_id` = ?",
      [order.id]
    );
    const shippingTotal = Number(shipRows?.[0]?.shipping_total) || 0;
    const finance = calculateOrderFinance({ order, savedExp: row, defaults: feeDefaults });
    res.json({
      success: true,
      order_shipping_cost: shippingTotal,
      fee_defaults: feeDefaults,
      finance,
      expense: {
        order_id: String(order.id),
        courier_provider: finance.provider,
        delivery_fee: finance.delivery_fee,
        return_fee: finance.return_fee,
        cod_commission: finance.cod_commission,
        cod_commission_manual: finance.cod_commission_manual ? 1 : 0,
        customer_paid_delivery_fee: finance.customer_paid_delivery_fee,
        packaging_cost: finance.packaging_cost,
        other_cost: finance.other_cost,
        is_return_loss: finance.outcome === "returned" ? 1 : 0,
        is_manual: finance.is_manual_saved ? 1 : 0
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
async function syncCancelledOrderShippingInMysql(connection, order, newDeliveryFee, now) {
  const deliveryFee = Math.max(0, Math.round((Number(newDeliveryFee) || 0) * 100) / 100);
  const [detailRows] = await connection.query(
    "SELECT `id`, `price`, `tax`, `coupon_discount`, `shipping_cost` FROM `order_details` WHERE `order_id` = ? ORDER BY `id` ASC",
    [order.id]
  );
  if (!Array.isArray(detailRows) || detailRows.length === 0) {
    return;
  }
  let itemsPrice = 0;
  let totalTax = 0;
  let itemDiscountSum = 0;
  for (let idx = 0; idx < detailRows.length; idx++) {
    const row = detailRows[idx];
    const rowShipping = idx === 0 ? deliveryFee : 0;
    itemsPrice += Number(row.price) || 0;
    totalTax += Number(row.tax) || 0;
    itemDiscountSum += Number(row.coupon_discount) || 0;
    await connection.query(
      "UPDATE `order_details` SET `shipping_cost` = ?, `updated_at` = ? WHERE `id` = ? AND `order_id` = ?",
      [rowShipping, now, row.id, order.id]
    );
  }
  const orderDiscount = Number(order.coupon_discount) || 0;
  const effectiveDiscount = orderDiscount > 0 && itemDiscountSum > 0 ? Math.max(orderDiscount, itemDiscountSum) : orderDiscount + itemDiscountSum;
  const newGrandTotal = Math.max(0, Math.round((itemsPrice + deliveryFee + totalTax - effectiveDiscount) * 100) / 100);
  await updateDatabase(connection, order.id, { grand_total: newGrandTotal });
}
router.put("/:id/expenses", async (req, res) => {
  try {
    const order = await fetchOrder(db_default, req.params.id);
    const db = getDb();
    const feeDefaults = getCourierFeeDefaults(db);
    const {
      courier_provider = order.shipping_method || "manual",
      delivery_fee = 0,
      return_fee = 0,
      cod_commission,
      cod_commission_manual = false,
      customer_paid_delivery_fee = 0,
      packaging_cost = 0,
      other_cost = 0,
      is_return_loss = 0,
      sync_customer_shipping_to_mysql = false
    } = req.body;
    const providerNorm = String(courier_provider).toLowerCase() === "pathao" ? "pathao" : String(courier_provider).toLowerCase() === "steadfast" ? "steadfast" : "manual";
    const outcome = classifyOrderOutcome(order);
    const deliveryFeeNum = Math.max(0, Number(delivery_fee) || 0);
    const returnFeeNum = Math.max(0, Number(return_fee) || 0);
    const customerPaidNum = Math.max(0, Number(customer_paid_delivery_fee) || 0);
    const isCodManual = Boolean(cod_commission_manual);
    const codCommissionNum = isCodManual ? Math.max(0, Number(cod_commission) || 0) : computeAutoCodCommission({
      provider: providerNorm,
      outcome,
      grandTotal: Number(order.grand_total) || 0,
      deliveryFee: deliveryFeeNum,
      customerPaidDeliveryFee: customerPaidNum,
      commissionPct: feeDefaults.cod_commission_pct
    });
    const isCancelled = outcome === "returned";
    db.prepare(`
      INSERT INTO order_expenses (
        order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
        customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(order_id) DO UPDATE SET
        courier_provider = excluded.courier_provider,
        delivery_fee = excluded.delivery_fee,
        return_fee = excluded.return_fee,
        cod_commission = excluded.cod_commission,
        cod_commission_manual = excluded.cod_commission_manual,
        customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
        packaging_cost = excluded.packaging_cost,
        other_cost = excluded.other_cost,
        is_return_loss = excluded.is_return_loss,
        is_manual = 1,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      String(order.id),
      providerNorm,
      deliveryFeeNum,
      returnFeeNum,
      codCommissionNum,
      isCodManual ? 1 : 0,
      customerPaidNum,
      Math.max(0, Number(packaging_cost) || 0),
      Math.max(0, Number(other_cost) || 0),
      is_return_loss || isCancelled ? 1 : 0
    );
    let updatedOrder = null;
    if (isCancelled && sync_customer_shipping_to_mysql) {
      const connection = await db_default.getConnection();
      try {
        await connection.beginTransaction();
        await syncCancelledOrderShippingInMysql(connection, order, customerPaidNum, getCurrentDateTime());
        await connection.commit();
        updatedOrder = await verifyDatabase(connection, order.id);
      } catch (mysqlErr) {
        await connection.rollback();
        throw mysqlErr;
      } finally {
        connection.release();
      }
    }
    const saved = db.prepare("SELECT * FROM order_expenses WHERE order_id = ?").get(String(order.id));
    const finance = calculateOrderFinance({ order: updatedOrder || order, savedExp: saved, defaults: feeDefaults });
    res.json({
      success: true,
      expense: saved,
      finance,
      ...updatedOrder ? { order: updatedOrder, order_shipping_cost: customerPaidNum } : {}
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
function parseJsonSafe(raw, fallback) {
  try {
    if (typeof raw === "string" && raw.trim()) return JSON.parse(raw);
    if (Array.isArray(raw) || raw && typeof raw === "object") return raw;
  } catch {
  }
  return fallback;
}
function stampLatestExchangeCourierBooking(orderId, info) {
  try {
    const db = getDb();
    const latestUnbooked = db.prepare("SELECT id FROM order_exchanges WHERE order_id = ? AND (courier_consignment_id IS NULL OR courier_consignment_id = '') ORDER BY id DESC LIMIT 1").get(String(orderId));
    if (latestUnbooked?.id) {
      db.prepare(
        `UPDATE order_exchanges
         SET courier_provider = ?,
             courier_consignment_id = ?,
             courier_tracking_code = ?,
             courier_status = ?,
             courier_delivery_fee = ?,
             courier_booked_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        info.provider,
        info.consignmentId,
        info.trackingCode || "",
        info.status,
        Number(info.deliveryFee) || 0,
        latestUnbooked.id
      );
    }
  } catch {
  }
}
async function applyOrderLineItemStockDeltas(connection, oldRows, incomingItems, stockNow) {
  const oldVariantQty = /* @__PURE__ */ new Map();
  const oldProductQty = /* @__PURE__ */ new Map();
  for (const row of oldRows) {
    const pid = Number(row.product_id);
    const variantName = String(row.variation || "").trim();
    const vKey = `${pid}::${variantName.toLowerCase()}`;
    const qty = Number(row.quantity) || 0;
    oldProductQty.set(pid, (oldProductQty.get(pid) || 0) + qty);
    const cur = oldVariantQty.get(vKey);
    if (cur) cur.qty += qty;
    else oldVariantQty.set(vKey, { product_id: pid, product_name: String(row.product_name || `Product #${pid}`), variant: variantName, qty });
  }
  const newVariantQty = /* @__PURE__ */ new Map();
  const newProductQty = /* @__PURE__ */ new Map();
  for (const item of incomingItems) {
    const pid = Number(item.product_id);
    const variantName = String(item.variation ?? item.variant ?? "").trim();
    const vKey = `${pid}::${variantName.toLowerCase()}`;
    const qty = Math.max(1, Number(item.quantity) || 1);
    newProductQty.set(pid, (newProductQty.get(pid) || 0) + qty);
    const cur = newVariantQty.get(vKey);
    if (cur) cur.qty += qty;
    else newVariantQty.set(vKey, { product_id: pid, product_name: String(item.product_name || `Product #${pid}`), variant: variantName, qty });
  }
  const adjustments = [];
  const allVariantKeys = /* @__PURE__ */ new Set([...oldVariantQty.keys(), ...newVariantQty.keys()]);
  for (const vKey of allVariantKeys) {
    const oldEntry = oldVariantQty.get(vKey);
    const newEntry = newVariantQty.get(vKey);
    const oldQ = oldEntry?.qty || 0;
    const newQ = newEntry?.qty || 0;
    const needed = newQ - oldQ;
    if (needed > 0 && newEntry) {
      const [stockRows] = await connection.query(
        "SELECT `qty` FROM `product_stocks` WHERE `product_id` = ? AND LOWER(TRIM(`variant`)) = LOWER(TRIM(?)) LIMIT 1",
        [newEntry.product_id, newEntry.variant]
      );
      let availableQty = null;
      if (stockRows && stockRows.length > 0) {
        availableQty = Number(stockRows[0].qty) || 0;
      } else {
        const [cntRows] = await connection.query(
          "SELECT COUNT(*) AS cnt FROM `product_stocks` WHERE `product_id` = ?",
          [newEntry.product_id]
        );
        if (Number(cntRows?.[0]?.cnt || 0) === 0) {
          const [prodRows] = await connection.query(
            "SELECT `current_stock` FROM `products` WHERE `id` = ? LIMIT 1",
            [newEntry.product_id]
          );
          availableQty = Number(prodRows?.[0]?.current_stock) || 0;
        } else {
          availableQty = 0;
        }
      }
      if (availableQty < needed) {
        throw new Error(
          `Insufficient stock for ${newEntry.product_name} (${newEntry.variant || "Standard"}). Available: ${availableQty}, needed: ${needed}.`
        );
      }
    }
  }
  for (const vKey of allVariantKeys) {
    const oldEntry = oldVariantQty.get(vKey);
    const newEntry = newVariantQty.get(vKey);
    const oldQ = oldEntry?.qty || 0;
    const newQ = newEntry?.qty || 0;
    const delta = oldQ - newQ;
    if (delta !== 0) {
      const ref = newEntry || oldEntry;
      await adjustProductStockVariant(connection, ref.product_id, ref.variant, delta, stockNow);
      adjustments.push({
        product_id: ref.product_id,
        product_name: ref.product_name,
        variation: ref.variant || "Standard",
        old_qty: oldQ,
        new_qty: newQ,
        delta,
        direction: delta > 0 ? "increased" : "decreased"
      });
    }
  }
  const allProductIds = /* @__PURE__ */ new Set([...oldProductQty.keys(), ...newProductQty.keys()]);
  for (const pid of allProductIds) {
    const [sumRows] = await connection.query(
      "SELECT COUNT(*) AS cnt, COALESCE(SUM(`qty`), 0) AS total_qty FROM `product_stocks` WHERE `product_id` = ?",
      [pid]
    );
    const hasStockRows = Number(sumRows?.[0]?.cnt || 0) > 0;
    if (hasStockRows) {
      await connection.query(
        "UPDATE `products` SET `current_stock` = ?, `updated_at` = ? WHERE `id` = ?",
        [Number(sumRows?.[0]?.total_qty || 0), stockNow, pid]
      );
    } else {
      const pDelta = (oldProductQty.get(pid) || 0) - (newProductQty.get(pid) || 0);
      if (pDelta !== 0) {
        await connection.query(
          "UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` + ?), `updated_at` = ? WHERE `id` = ?",
          [pDelta, stockNow, pid]
        );
      }
    }
  }
  return adjustments;
}
router.get("/:id/exchanges", async (req, res) => {
  try {
    const order = await fetchOrder(db_default, req.params.id);
    const db = getDb();
    const rows = db.prepare("SELECT * FROM order_exchanges WHERE order_id = ? ORDER BY id DESC").all(String(order.id));
    const exchanges = rows.map((r) => ({
      ...r,
      previous_items: parseJsonSafe(r.previous_items_json, []),
      new_items: parseJsonSafe(r.new_items_json, []),
      stock_adjustments: parseJsonSafe(r.stock_adjustments_json, [])
    }));
    res.json({ success: true, order_id: order.id, exchanges });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post("/:id/exchange", async (req, res) => {
  const orderId = req.params.id;
  const incomingItems = Array.isArray(req.body?.items) ? req.body.items : [];
  if (incomingItems.length === 0) {
    return res.status(400).json({ error: "Exchange order must contain at least one product." });
  }
  const exchangeNote = String(req.body?.exchange_note || "").trim();
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const [existingRows] = await connection.query(
      `SELECT od.*, p.name AS product_name, p.barcode AS product_barcode, u.file_name AS thumbnail_file_name
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       WHERE od.order_id = ?
       ORDER BY od.id ASC`,
      [order.id]
    );
    const allPids = Array.from(
      /* @__PURE__ */ new Set([
        ...existingRows.map((r) => Number(r.product_id)).filter(Boolean),
        ...incomingItems.map((it) => Number(it.product_id)).filter(Boolean)
      ])
    );
    const productMetaById = /* @__PURE__ */ new Map();
    const variantMetaByKey = /* @__PURE__ */ new Map();
    const hasVariantStockRowsByPid = /* @__PURE__ */ new Set();
    if (allPids.length > 0) {
      const ph = allPids.map(() => "?").join(",");
      const [prodRows] = await connection.query(
        `SELECT p.id, p.name, p.barcode, p.current_stock, u.file_name AS thumbnail_file_name
         FROM \`products\` p
         LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
         WHERE p.id IN (${ph})`,
        allPids
      );
      for (const pr of prodRows) {
        productMetaById.set(Number(pr.id), {
          name: String(pr.name || `Product #${pr.id}`),
          sku: String(pr.barcode || ""),
          current_stock: Number(pr.current_stock) || 0,
          thumbnail_url: buildUploadUrl(pr.thumbnail_file_name)
        });
      }
      const [stockRows] = await connection.query(
        `SELECT ps.product_id, ps.variant, ps.sku, ps.qty, ps_u.file_name AS variant_image_file_name
         FROM \`product_stocks\` ps
         LEFT JOIN \`uploads\` ps_u ON ps_u.id = ps.image
         WHERE ps.product_id IN (${ph})`,
        allPids
      );
      for (const sr of stockRows) {
        hasVariantStockRowsByPid.add(Number(sr.product_id));
        const key = `${Number(sr.product_id)}::${String(sr.variant || "").trim().toLowerCase()}`;
        variantMetaByKey.set(key, {
          sku: String(sr.sku || "").trim(),
          qty: Number(sr.qty) || 0,
          thumbnail_url: sr.variant_image_file_name ? buildUploadUrl(sr.variant_image_file_name) : null
        });
      }
    }
    const previousItemsSnapshot = existingRows.map((row) => {
      const pid = Number(row.product_id);
      const qty = Math.max(1, Number(row.quantity) || 1);
      const lineTotal = Number(row.price) || 0;
      const vKey = `${pid}::${String(row.variation || "").trim().toLowerCase()}`;
      const vMeta = variantMetaByKey.get(vKey);
      const pMeta = productMetaById.get(pid);
      return {
        order_detail_id: Number(row.id),
        product_id: pid,
        product_name: String(row.product_name || pMeta?.name || `Product #${pid}`),
        variation: String(row.variation || "").trim() || "Standard",
        sku: vMeta?.sku || String(row.product_barcode || pMeta?.sku || ""),
        thumbnail_url: vMeta?.thumbnail_url || pMeta?.thumbnail_url || buildUploadUrl(row.thumbnail_file_name),
        unit_price: lineTotal / qty,
        quantity: qty,
        line_total: lineTotal,
        shipping_cost: Number(row.shipping_cost) || 0,
        tax: Number(row.tax) || 0,
        coupon_discount: Number(row.coupon_discount) || 0
      };
    });
    const previousSubtotal = existingRows.reduce((sum, r) => sum + (Number(r.price) || 0), 0);
    const previousTax = existingRows.reduce((sum, r) => sum + (Number(r.tax) || 0), 0);
    const previousShipping = existingRows.reduce((sum, r) => sum + (Number(r.shipping_cost) || 0), 0);
    const existingItemCoupons = existingRows.reduce((sum, r) => sum + (Number(r.coupon_discount) || 0), 0);
    const orderCoupon = Number(order.coupon_discount) || 0;
    const previousTotal = order.grand_total !== void 0 && order.grand_total !== null ? Number(order.grand_total) || 0 : Math.max(0, previousSubtotal + previousTax + previousShipping - (orderCoupon || existingItemCoupons));
    const impliedDiscount = Math.max(0, previousSubtotal + previousTax + previousShipping - previousTotal);
    const previousDiscount = orderCoupon > 0 ? orderCoupon : impliedDiscount > 0 ? impliedDiscount : existingItemCoupons;
    const newShippingTotal = req.body?.shipping_cost !== void 0 ? Math.max(0, Number(req.body.shipping_cost) || 0) : previousShipping;
    const newDiscount = req.body?.discount_adjustment !== void 0 ? Math.max(0, previousDiscount + (Number(req.body.discount_adjustment) || 0)) : req.body?.discount !== void 0 ? Math.max(0, Number(req.body.discount) || 0) : previousDiscount;
    const normalizedIncoming = incomingItems.map((item, idx) => {
      const pid = Number(item.product_id);
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const unitPrice = Math.max(0, Number(item.price) || 0);
      const lineTotal = unitPrice * qty;
      const variationStr = String(item.variation ?? item.variant ?? "").trim();
      const vKey = `${pid}::${variationStr.toLowerCase()}`;
      const vMeta = variantMetaByKey.get(vKey);
      const pMeta = productMetaById.get(pid);
      return {
        order_detail_id: item.order_detail_id ? Number(item.order_detail_id) : null,
        product_id: pid,
        product_name: String(item.product_name || pMeta?.name || `Product #${pid}`),
        variation: variationStr,
        sku: vMeta?.sku || String(item.sku || pMeta?.sku || ""),
        thumbnail_url: vMeta?.thumbnail_url || pMeta?.thumbnail_url || item.thumbnail_url || null,
        unit_price: unitPrice,
        quantity: qty,
        price: unitPrice,
        line_total: lineTotal,
        shipping_cost: idx === 0 ? newShippingTotal : 0,
        tax: idx === 0 ? previousTax : 0,
        coupon_discount: 0
      };
    });
    const oldQtyByVar = /* @__PURE__ */ new Map();
    for (const r of existingRows) {
      const varNorm = String(r.variation || "").trim();
      const k = `${Number(r.product_id)}::${(varNorm === "Standard" ? "" : varNorm).toLowerCase()}`;
      oldQtyByVar.set(k, (oldQtyByVar.get(k) || 0) + (Number(r.quantity) || 0));
    }
    const newQtyByVar = /* @__PURE__ */ new Map();
    for (const it of normalizedIncoming) {
      const varNorm = it.variation === "Standard" ? "" : it.variation;
      const k = `${it.product_id}::${varNorm.toLowerCase()}`;
      const cur = newQtyByVar.get(k);
      if (cur) cur.qty += it.quantity;
      else newQtyByVar.set(k, { pid: it.product_id, product_name: it.product_name, variant: varNorm, qty: it.quantity });
    }
    for (const [k, reqEntry] of newQtyByVar.entries()) {
      const oldQ = oldQtyByVar.get(k) || 0;
      const neededExtra = reqEntry.qty - oldQ;
      if (neededExtra > 0) {
        const availableQty = hasVariantStockRowsByPid.has(reqEntry.pid) ? variantMetaByKey.get(k)?.qty ?? 0 : productMetaById.get(reqEntry.pid)?.current_stock ?? 0;
        if (availableQty < neededExtra) {
          await connection.rollback();
          return res.status(400).json({
            error: `Insufficient stock for ${reqEntry.product_name} (${reqEntry.variant || "Standard"}). Available stock: ${availableQty}, needed: ${neededExtra}.`
          });
        }
      }
    }
    const stockNow = getCurrentDateTime();
    const stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, normalizedIncoming, stockNow);
    const existingById = new Map(existingRows.map((r) => [Number(r.id), r]));
    const keptIds = /* @__PURE__ */ new Set();
    const now = stockNow;
    for (const item of normalizedIncoming) {
      if (item.order_detail_id && existingById.has(item.order_detail_id)) {
        keptIds.add(item.order_detail_id);
        await connection.query(
          `UPDATE \`order_details\`
           SET \`product_id\` = ?, \`variation\` = ?, \`price\` = ?, \`coupon_discount\` = 0, \`tax\` = ?, \`shipping_cost\` = ?, \`quantity\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ? AND \`order_id\` = ?`,
          [
            item.product_id,
            item.variation && item.variation !== "Standard" ? item.variation : null,
            item.line_total,
            item.tax,
            item.shipping_cost,
            item.quantity,
            now,
            item.order_detail_id,
            order.id
          ]
        );
      } else {
        await connection.query(
          `INSERT INTO \`order_details\`
           (\`order_id\`, \`seller_id\`, \`product_id\`, \`variation\`, \`price\`, \`coupon_discount\`, \`tax\`, \`shipping_cost\`, \`quantity\`, \`payment_status\`, \`delivery_status\`, \`shipping_type\`, \`created_at\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.id,
            order.seller_id || 9,
            item.product_id,
            item.variation && item.variation !== "Standard" ? item.variation : null,
            item.line_total,
            item.tax,
            item.shipping_cost,
            item.quantity,
            order.payment_status || "unpaid",
            order.delivery_status || "pending",
            order.shipping_type || "home_delivery",
            now,
            now
          ]
        );
      }
    }
    for (const row of existingRows) {
      if (!keptIds.has(Number(row.id))) {
        await connection.query("DELETE FROM `order_details` WHERE `id` = ? AND `order_id` = ?", [row.id, order.id]);
      }
    }
    const newSubtotal = normalizedIncoming.reduce((sum, it) => sum + it.line_total, 0);
    const newGrandTotal = Math.max(0, newSubtotal + newShippingTotal + previousTax - newDiscount);
    const extraPayable = Math.max(0, newGrandTotal - previousTotal);
    const rawCollected = Math.max(0, Number(req.body?.extra_collected) || 0);
    const isPaidOrder = String(order.payment_status || "").trim().toLowerCase() === "paid";
    const maxCollectible = isPaidOrder ? extraPayable : newGrandTotal;
    const extraCollected = Math.min(maxCollectible, rawCollected);
    const extraPaymentMethod = extraCollected > 0 ? String(req.body?.extra_payment_method || "cash").trim().slice(0, 40) : "";
    const extraCollectedAt = extraCollected > 0 ? getCurrentDateTime() : null;
    const paymentStatusSnapshot = String(order.payment_status || "unpaid").trim().toLowerCase();
    await updateDatabase(connection, order.id, {
      coupon_discount: newDiscount,
      grand_total: newGrandTotal
    });
    await connection.commit();
    const parsedShip = parseShippingJson(order.shipping_address);
    const db = getDb();
    const newItemsSnapshot = normalizedIncoming.map((it) => ({
      product_id: it.product_id,
      product_name: it.product_name,
      variation: it.variation || "Standard",
      sku: it.sku,
      thumbnail_url: it.thumbnail_url,
      unit_price: it.unit_price,
      quantity: it.quantity,
      line_total: it.line_total,
      shipping_cost: it.shipping_cost,
      tax: it.tax,
      coupon_discount: 0
    }));
    const info = db.prepare(
      `INSERT INTO order_exchanges (
          order_id, order_code, customer_name, customer_phone,
          previous_items_json, new_items_json, stock_adjustments_json,
          previous_subtotal, new_subtotal, previous_discount, new_discount,
          shipping_cost, previous_total, new_total,
          extra_payable, extra_collected, extra_payment_method, extra_collected_at, payment_status_snapshot,
          exchange_note, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(order.id),
      String(order.code || order.id),
      parsedShip.name || "",
      parsedShip.phone || "",
      JSON.stringify(previousItemsSnapshot),
      JSON.stringify(newItemsSnapshot),
      JSON.stringify(stockAdjustments),
      previousSubtotal,
      newSubtotal,
      previousDiscount,
      newDiscount,
      newShippingTotal,
      previousTotal,
      newGrandTotal,
      extraPayable,
      extraCollected,
      extraPaymentMethod,
      extraCollectedAt,
      paymentStatusSnapshot,
      exchangeNote,
      "admin"
    );
    db.prepare(
      `INSERT INTO order_item_edit_history (order_id, action, old_items_json, new_items_json, old_total, new_total, edited_by)
       VALUES (?, 'exchange', ?, ?, ?, ?, ?)`
    ).run(
      String(order.id),
      JSON.stringify(previousItemsSnapshot),
      JSON.stringify(newItemsSnapshot),
      previousTotal,
      newGrandTotal,
      "admin"
    );
    if (extraCollected > 0) {
      db.prepare(
        `INSERT INTO order_payments (order_id, order_code, amount, payment_method, payment_date, note, source, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'exchange', 'admin')`
      ).run(
        String(order.id),
        String(order.code || order.id),
        extraCollected,
        extraPaymentMethod || "cash",
        getLocalDateString(),
        exchangeNote ? `Exchange extra payment: ${exchangeNote}` : "Exchange extra payment collected"
      );
    }
    const savedExchangeRow = db.prepare("SELECT * FROM order_exchanges WHERE id = ?").get(info.lastInsertRowid);
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      order: verifiedOrder,
      exchange: {
        ...savedExchangeRow,
        previous_items: previousItemsSnapshot,
        new_items: newItemsSnapshot,
        stock_adjustments: stockAdjustments
      },
      stock_adjustments: stockAdjustments
    });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Order Exchange Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.post("/:id/exchanges/:exchangeId/send-courier", async (req, res) => {
  const orderId = req.params.id;
  const exchangeId = Number(req.params.exchangeId);
  const provider = String(req.body?.provider || "").trim().toLowerCase();
  const storeIdOverride = req.body?.store_id;
  const codOverride = req.body?.cod_amount !== void 0 ? Math.max(0, Number(req.body.cod_amount) || 0) : void 0;
  if (!["pathao", "steadfast"].includes(provider)) {
    return res.status(400).json({ error: "Provider must be either pathao or steadfast." });
  }
  if (!exchangeId) {
    return res.status(400).json({ error: "Invalid exchange ID." });
  }
  const connection = await db_default.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const ex = db.prepare("SELECT * FROM order_exchanges WHERE id = ? AND order_id = ?").get(exchangeId, String(order.id));
    if (!ex) {
      return res.status(404).json({ error: "Exchange record not found for this order." });
    }
    const alreadyHasOrderBooking = Boolean(
      order.pathao_consignment_id || order.steadfast_consignment_id || order.steadfast_tracking_code
    );
    const uniqueRef = alreadyHasOrderBooking ? `${order.code || order.id}-EX${ex.id}` : String(order.code || order.id);
    const resolvedCodAmount = codOverride !== void 0 ? codOverride : computeDefaultOrderCodAmount(order, ex);
    const exchangeNoteText = [ex.exchange_note ? `Exchange: ${ex.exchange_note}` : "Exchange Order", order.order_note || ""].filter(Boolean).join(" | ");
    let bookedProvider = provider;
    let consignmentId = "";
    let trackingCode = "";
    let courierStatus = "";
    let deliveryFee = 0;
    if (provider === "pathao") {
      const pathaoData = await createPathaoOrderBackend(order, storeIdOverride, {
        merchantOrderId: uniqueRef,
        amountToCollect: resolvedCodAmount,
        specialInstruction: exchangeNoteText
      });
      consignmentId = String(pathaoData.consignment_id || "");
      courierStatus = String(pathaoData.order_status || "Pending");
      deliveryFee = Number(pathaoData.delivery_fee) || 0;
    } else {
      const consignment = await createSteadfastOrderBackend(order, {
        invoice: uniqueRef,
        codAmount: resolvedCodAmount,
        note: exchangeNoteText,
        exchange: true
      });
      consignmentId = String(consignment.consignment_id || "");
      trackingCode = String(consignment.tracking_code || "");
      courierStatus = String(consignment.status || "in_review");
    }
    if (!alreadyHasOrderBooking && consignmentId) {
      const now = getCurrentDateTime();
      const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now });
      if (provider === "pathao") {
        await updateDatabase(connection, order.id, {
          pathao_consignment_id: consignmentId,
          shipping_method: "pathao",
          delivery_status: "confirmed",
          pathao_status: courierStatus,
          pathao_delivery_fee: deliveryFee,
          delivery_status_update_datetime: newDatesJson
        });
      } else {
        await updateDatabase(connection, order.id, {
          steadfast_consignment_id: consignmentId,
          steadfast_tracking_code: trackingCode,
          steadfast_status: courierStatus,
          shipping_method: "steadfast",
          delivery_status: "confirmed",
          delivery_status_update_datetime: newDatesJson
        });
      }
      await connection.query(
        "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }
    db.prepare(
      `UPDATE order_exchanges
       SET courier_provider = ?,
           courier_consignment_id = ?,
           courier_tracking_code = ?,
           courier_status = ?,
           courier_delivery_fee = ?,
           courier_booked_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(bookedProvider, consignmentId, trackingCode, courierStatus, deliveryFee, ex.id);
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      provider === "pathao" ? "SEND_PATHAO_EXCHANGE" : "SEND_STEADFAST_EXCHANGE",
      "SUCCESS",
      `Order #${order.code} Exchange #${ex.id} (${uniqueRef}) -> CID: ${consignmentId}`
    );
    const updatedEx = db.prepare("SELECT * FROM order_exchanges WHERE id = ?").get(ex.id);
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      consignment_id: consignmentId,
      tracking_code: trackingCode,
      exchange: {
        ...updatedEx,
        previous_items: parseJsonSafe(updatedEx.previous_items_json, []),
        new_items: parseJsonSafe(updatedEx.new_items_json, []),
        stock_adjustments: parseJsonSafe(updatedEx.stock_adjustments_json, [])
      },
      order: verifiedOrder
    });
  } catch (err) {
    try {
      getDb().prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
        provider === "pathao" ? "SEND_PATHAO_EXCHANGE" : "SEND_STEADFAST_EXCHANGE",
        "ERROR",
        err.message
      );
    } catch {
    }
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.get("/:id/payments", async (req, res) => {
  try {
    const order = await fetchOrder(db_default, req.params.id);
    const ledger = computeOrderPaymentLedger(order);
    res.json({ success: true, order_id: order.id, ...ledger });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post("/:id/payments", async (req, res) => {
  const orderId = req.params.id;
  const amountNum = Number(req.body?.amount);
  const paymentMethod = String(req.body?.payment_method || "cash").trim().slice(0, 40) || "cash";
  const paymentDate = String(req.body?.payment_date || "").trim() || getLocalDateString();
  const note = String(req.body?.note || "").trim().slice(0, 240);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: "Payment amount must be greater than zero." });
  }
  const connection = await db_default.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const beforeLedger = computeOrderPaymentLedger(order, db);
    if (beforeLedger.remaining_due <= 0) {
      return res.status(400).json({ error: "This order has no remaining due amount." });
    }
    const appliedAmount = Math.round(Math.min(amountNum, beforeLedger.remaining_due) * 100) / 100;
    db.prepare(
      `INSERT INTO order_payments (order_id, order_code, amount, payment_method, payment_date, note, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'manual', 'admin')`
    ).run(String(order.id), String(order.code || order.id), appliedAmount, paymentMethod, paymentDate, note);
    const newRemaining = Math.max(0, Math.round((beforeLedger.remaining_due - appliedAmount) * 100) / 100);
    if (newRemaining <= 0 && String(order.payment_status || "").toLowerCase() !== "paid") {
      const now = getCurrentDateTime();
      await updateDatabase(connection, order.id, { payment_status: "paid" });
      await connection.query(
        "UPDATE `order_details` SET `payment_status` = 'paid', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }
    const verifiedOrder = await verifyDatabase(connection, order.id);
    const updatedLedger = computeOrderPaymentLedger(verifiedOrder, db);
    res.json({
      success: true,
      order: verifiedOrder,
      ...updatedLedger
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
router.delete("/:id/payments/:paymentId", async (req, res) => {
  const orderId = req.params.id;
  const paymentId = Number(req.params.paymentId);
  if (!paymentId) return res.status(400).json({ error: "Invalid payment ID." });
  const connection = await db_default.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const row = db.prepare("SELECT * FROM order_payments WHERE id = ? AND order_id = ?").get(paymentId, String(order.id));
    if (!row) {
      return res.status(404).json({ error: "Payment record not found." });
    }
    db.prepare("DELETE FROM order_payments WHERE id = ?").run(paymentId);
    const tempOrder = { ...order, payment_status: "unpaid" };
    const evalLedger = computeOrderPaymentLedger(tempOrder, db);
    if (evalLedger.remaining_due > 0 && String(order.payment_status || "").toLowerCase() === "paid") {
      const now = getCurrentDateTime();
      await updateDatabase(connection, order.id, { payment_status: "unpaid" });
      await connection.query(
        "UPDATE `order_details` SET `payment_status` = 'unpaid', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }
    const verifiedOrder = await verifyDatabase(connection, order.id);
    const updatedLedger = computeOrderPaymentLedger(verifiedOrder, db);
    res.json({ success: true, order: verifiedOrder, ...updatedLedger });
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
var orders_default = router;

// src/server/api/settings.ts
var import_express2 = __toESM(require("express"), 1);
var import_fs4 = __toESM(require("fs"), 1);
var import_dotenv3 = __toESM(require("dotenv"), 1);
var router2 = import_express2.default.Router();
function getEnvPath() {
  return resolveAppFile(".env");
}
function updateEnvFile(updates) {
  const envPath = getEnvPath();
  let envContent = "";
  if (import_fs4.default.existsSync(envPath)) {
    envContent = import_fs4.default.readFileSync(envPath, "utf8");
  }
  for (const [key, value] of Object.entries(updates)) {
    const regex = new RegExp(`^${key}=.*$`, "m");
    const newLine = `${key}=${value}`;
    if (envContent.match(regex)) {
      envContent = envContent.replace(regex, newLine);
    } else {
      envContent += `
${newLine}`;
    }
    process.env[key] = value;
  }
  envContent = envContent.replace(/\n{2,}$/g, "\n");
  import_fs4.default.writeFileSync(envPath, envContent, "utf8");
}
async function logPathaoAction(action, status, details = "") {
  try {
    const db = getDb();
    const stmt = db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)");
    stmt.run(action, status, details);
  } catch (error) {
    console.error("Error logging to SQLite:", error);
  }
}
var DEFAULT_LIGHT_DEFAULTS = {
  primary_color: "#6F3E9E",
  secondary_color: "#FF6B0B",
  sidebar_color: "#FFFFFF",
  header_color: "#FFFFFF",
  background_color: "#F7F5FA",
  surface_color: "#FFFFFF",
  card_border_color: "#E8E2ED",
  sidebar_border_color: "#E8E2ED",
  header_border_color: "#E8E2ED",
  text_color: "#211A27",
  success_color: "#15803D",
  warning_color: "#B45309",
  danger_color: "#DC2626",
  info_color: "#2563EB"
};
var DEFAULT_DARK_DEFAULTS = {
  primary_color: "#7C49AE",
  secondary_color: "#FF6B0B",
  sidebar_color: "#1E293B",
  header_color: "#1E293B",
  background_color: "#0F172A",
  surface_color: "#1E293B",
  card_border_color: "#334155",
  sidebar_border_color: "#334155",
  header_border_color: "#334155",
  text_color: "#F8FAFC",
  success_color: "#34D399",
  warning_color: "#F59E0B",
  danger_color: "#F87171",
  info_color: "#60A5FA"
};
function formatThemeRow(row, defaults) {
  if (!row) return { ...defaults };
  const borderFallback = row.border_color || defaults.card_border_color;
  return {
    primary_color: row.primary_color || defaults.primary_color,
    secondary_color: row.secondary_color || defaults.secondary_color,
    sidebar_color: row.sidebar_color || defaults.sidebar_color,
    header_color: row.header_color || defaults.header_color,
    background_color: row.background_color || defaults.background_color,
    surface_color: row.surface_color || defaults.surface_color,
    card_border_color: row.card_border_color || borderFallback,
    sidebar_border_color: row.sidebar_border_color || borderFallback,
    header_border_color: row.header_border_color || borderFallback,
    text_color: row.text_color || defaults.text_color,
    success_color: row.success_color || defaults.success_color,
    warning_color: row.warning_color || defaults.warning_color,
    danger_color: row.danger_color || defaults.danger_color,
    info_color: row.info_color || defaults.info_color
  };
}
router2.get("/credentials", async (req, res) => {
  try {
    const envPath = getEnvPath();
    let currentEnv = process.env;
    if (import_fs4.default.existsSync(envPath)) {
      const parsed = import_dotenv3.default.parse(import_fs4.default.readFileSync(envPath));
      currentEnv = { ...process.env, ...parsed };
    }
    const is_sandbox_global = currentEnv.PATHAO_IS_SANDBOX === "true";
    const is_sandbox_req = req.query.is_sandbox === "true" || req.query.is_sandbox === void 0 && is_sandbox_global;
    if (is_sandbox_req) {
      res.json({
        client_id: currentEnv.PATHAO_SANDBOX_CLIENT_ID || "",
        username: currentEnv.PATHAO_SANDBOX_USERNAME || "",
        store_id: currentEnv.PATHAO_SANDBOX_STORE_ID || "",
        is_sandbox: true
      });
    } else {
      res.json({
        client_id: currentEnv.PATHAO_CLIENT_ID || "",
        username: currentEnv.PATHAO_USERNAME || "",
        store_id: currentEnv.PATHAO_STORE_ID || "",
        is_sandbox: false
      });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.post("/credentials", async (req, res) => {
  try {
    const { client_id, secret_key, username, password, store_id, is_sandbox } = req.body;
    const updates = {};
    updates["PATHAO_IS_SANDBOX"] = is_sandbox ? "true" : "false";
    if (is_sandbox) {
      updates["PATHAO_SANDBOX_CLIENT_ID"] = client_id || "";
      updates["PATHAO_SANDBOX_USERNAME"] = username || "";
      updates["PATHAO_SANDBOX_STORE_ID"] = store_id || "";
      if (secret_key && secret_key !== "********") {
        updates["PATHAO_SANDBOX_SECRET_KEY"] = secret_key;
      }
      if (password && password !== "********") {
        updates["PATHAO_SANDBOX_PASSWORD"] = password;
      }
    } else {
      updates["PATHAO_CLIENT_ID"] = client_id || "";
      updates["PATHAO_USERNAME"] = username || "";
      updates["PATHAO_STORE_ID"] = store_id || "";
      if (secret_key && secret_key !== "********") {
        updates["PATHAO_SECRET_KEY"] = secret_key;
      }
      if (password && password !== "********") {
        updates["PATHAO_PASSWORD"] = password;
      }
    }
    updateEnvFile(updates);
    await logPathaoAction("SAVE_PATHAO_API", "SUCCESS", `Sandbox: ${is_sandbox}`);
    res.json({ success: true, message: "Credentials saved to .env successfully." });
  } catch (err) {
    await logPathaoAction("SAVE_PATHAO_API", "ERROR", err.message);
    res.status(500).json({ error: err.message });
  }
});
router2.post("/test-pathao", async (req, res) => {
  try {
    const issued = await issuePathaoToken();
    const access_token = issued.accessToken;
    const refresh_token = issued.refreshToken;
    await logPathaoAction(
      "TEST_PATHAO_API",
      "SUCCESS",
      `Successfully issued & cached token for username: ${issued.username}. Sandbox: ${issued.isSandbox}`
    );
    res.json({
      success: true,
      message: "API Connection Successful! Token issued and saved.",
      refresh_token,
      access_token,
      data: issued.data
    });
  } catch (err) {
    await logPathaoAction("TEST_PATHAO_API", "ERROR", err.message);
    res.status(500).json({ error: err.message });
  }
});
router2.get("/logs", async (req, res) => {
  try {
    const db = getDb();
    const stmt = db.prepare("SELECT * FROM pathao_api_logs ORDER BY created_at DESC LIMIT 50");
    const logs = stmt.all();
    const unreadRow = db.prepare("SELECT COUNT(*) as count FROM pathao_api_logs WHERE COALESCE(is_read, 0) = 0").get();
    res.json({ success: true, logs, unread_count: Number(unreadRow?.count || 0) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.post("/logs/mark-read", async (_req, res) => {
  try {
    const db = getDb();
    db.prepare("UPDATE pathao_api_logs SET is_read = 1 WHERE COALESCE(is_read, 0) = 0").run();
    res.json({ success: true, unread_count: 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.get("/theme", async (req, res) => {
  try {
    const db = getDb();
    const appRow = db.prepare("SELECT theme FROM app_settings WHERE id = 1").get();
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();
    res.json({
      success: true,
      theme: appRow?.theme || "dark",
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.put("/theme", async (req, res) => {
  try {
    const { theme, mode, colors } = req.body;
    const db = getDb();
    if (theme && (theme === "light" || theme === "dark")) {
      db.prepare(`
        INSERT INTO app_settings (id, theme, updated_at) 
        VALUES (1, ?, CURRENT_TIMESTAMP) 
        ON CONFLICT(id) DO UPDATE SET theme = excluded.theme, updated_at = CURRENT_TIMESTAMP
      `).run(theme);
    }
    if (mode && (mode === "light" || mode === "dark") && colors && typeof colors === "object") {
      const allowedFields = [
        "primary_color",
        "secondary_color",
        "sidebar_color",
        "header_color",
        "background_color",
        "surface_color",
        "card_border_color",
        "sidebar_border_color",
        "header_border_color",
        "text_color",
        "success_color",
        "warning_color",
        "danger_color",
        "info_color"
      ];
      const rowExists = db.prepare("SELECT COUNT(*) as count FROM theme_settings WHERE theme_mode = ?").get(mode);
      if (!rowExists || rowExists.count === 0) {
        db.prepare("INSERT INTO theme_settings (theme_mode) VALUES (?)").run(mode);
      }
      const setAssignments = [];
      const setParams = [];
      for (const field of allowedFields) {
        if (colors[field] !== void 0 && colors[field] !== null) {
          setAssignments.push(`\`${field}\` = ?`);
          setParams.push(colors[field]);
        }
      }
      if (setAssignments.length > 0) {
        setAssignments.push("`updated_at` = CURRENT_TIMESTAMP");
        setParams.push(mode);
        const sql = `UPDATE theme_settings SET ${setAssignments.join(", ")} WHERE theme_mode = ?`;
        db.prepare(sql).run(...setParams);
      }
    }
    const appRow = db.prepare("SELECT theme FROM app_settings WHERE id = 1").get();
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();
    res.json({
      success: true,
      theme: appRow?.theme || "dark",
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.post("/theme/reset", async (req, res) => {
  try {
    const { targetTheme } = req.body;
    const db = getDb();
    if (targetTheme === "light" || !targetTheme) {
      db.prepare(`
        UPDATE theme_settings SET 
          primary_color = ?, secondary_color = ?, sidebar_color = ?, header_color = ?,
          background_color = ?, surface_color = ?, card_border_color = ?, sidebar_border_color = ?,
          header_border_color = ?, text_color = ?, success_color = ?, warning_color = ?,
          danger_color = ?, info_color = ?, updated_at = CURRENT_TIMESTAMP
        WHERE theme_mode = 'light'
      `).run(
        DEFAULT_LIGHT_DEFAULTS.primary_color,
        DEFAULT_LIGHT_DEFAULTS.secondary_color,
        DEFAULT_LIGHT_DEFAULTS.sidebar_color,
        DEFAULT_LIGHT_DEFAULTS.header_color,
        DEFAULT_LIGHT_DEFAULTS.background_color,
        DEFAULT_LIGHT_DEFAULTS.surface_color,
        DEFAULT_LIGHT_DEFAULTS.card_border_color,
        DEFAULT_LIGHT_DEFAULTS.sidebar_border_color,
        DEFAULT_LIGHT_DEFAULTS.header_border_color,
        DEFAULT_LIGHT_DEFAULTS.text_color,
        DEFAULT_LIGHT_DEFAULTS.success_color,
        DEFAULT_LIGHT_DEFAULTS.warning_color,
        DEFAULT_LIGHT_DEFAULTS.danger_color,
        DEFAULT_LIGHT_DEFAULTS.info_color
      );
    }
    if (targetTheme === "dark" || !targetTheme) {
      db.prepare(`
        UPDATE theme_settings SET 
          primary_color = ?, secondary_color = ?, sidebar_color = ?, header_color = ?,
          background_color = ?, surface_color = ?, card_border_color = ?, sidebar_border_color = ?,
          header_border_color = ?, text_color = ?, success_color = ?, warning_color = ?,
          danger_color = ?, info_color = ?, updated_at = CURRENT_TIMESTAMP
        WHERE theme_mode = 'dark'
      `).run(
        DEFAULT_DARK_DEFAULTS.primary_color,
        DEFAULT_DARK_DEFAULTS.secondary_color,
        DEFAULT_DARK_DEFAULTS.sidebar_color,
        DEFAULT_DARK_DEFAULTS.header_color,
        DEFAULT_DARK_DEFAULTS.background_color,
        DEFAULT_DARK_DEFAULTS.surface_color,
        DEFAULT_DARK_DEFAULTS.card_border_color,
        DEFAULT_DARK_DEFAULTS.sidebar_border_color,
        DEFAULT_DARK_DEFAULTS.header_border_color,
        DEFAULT_DARK_DEFAULTS.text_color,
        DEFAULT_DARK_DEFAULTS.success_color,
        DEFAULT_DARK_DEFAULTS.warning_color,
        DEFAULT_DARK_DEFAULTS.danger_color,
        DEFAULT_DARK_DEFAULTS.info_color
      );
    }
    const appRow = db.prepare("SELECT theme FROM app_settings WHERE id = 1").get();
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();
    res.json({
      success: true,
      theme: appRow?.theme || "dark",
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.get("/steadfast", (req, res) => {
  try {
    const sf = getSteadfastCredentials();
    const sms = getSmsGatewayCredentials();
    const db = getDb();
    const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get();
    res.json({
      success: true,
      steadfast: {
        api_key: sf.apiKey,
        has_secret: Boolean(sf.secretKey),
        base_url: sf.baseUrl
      },
      defaults: {
        default_packaging_cost: def?.default_packaging_cost ?? 15,
        sms_gateway_url: sms.baseUrl,
        sms_sender_id: sms.senderId,
        sms_api_key: sms.apiKey,
        has_sms_api_key: Boolean(sms.apiKey)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.post("/steadfast", async (req, res) => {
  const {
    api_key,
    secret_key,
    base_url,
    default_packaging_cost,
    sms_gateway_url,
    sms_sender_id,
    sms_api_key
  } = req.body || {};
  const hasSteadfastUpdate = api_key !== void 0 || secret_key !== void 0 || base_url !== void 0;
  const hasSmsUpdate = sms_gateway_url !== void 0 || sms_api_key !== void 0 || sms_sender_id !== void 0;
  const saveAction = hasSteadfastUpdate && !hasSmsUpdate ? "SAVE_STEADFAST_API" : hasSmsUpdate && !hasSteadfastUpdate ? "SAVE_SMS_API" : default_packaging_cost !== void 0 && !hasSteadfastUpdate && !hasSmsUpdate ? "SAVE_OPERATIONAL_DEFAULTS" : "SAVE_STEADFAST_DEFAULTS";
  try {
    const db = getDb();
    const currentSf = getSteadfastCredentials();
    const currentSms = getSmsGatewayCredentials();
    const envUpdates = {
      STEADFAST_BASE_URL: base_url || currentSf.baseUrl || "https://portal.packzy.com/api/v1",
      STEADFAST_API_KEY: api_key !== void 0 ? String(api_key) : currentSf.apiKey,
      SMS_GATEWAY_URL: sms_gateway_url !== void 0 && sms_gateway_url !== "" ? String(sms_gateway_url) : currentSms.baseUrl || "https://api.shakherhat.com"
    };
    if (secret_key && secret_key !== "********") {
      envUpdates.STEADFAST_SECRET_KEY = String(secret_key);
    } else if (currentSf.secretKey) {
      envUpdates.STEADFAST_SECRET_KEY = currentSf.secretKey;
    }
    if (sms_api_key && sms_api_key !== "********") {
      envUpdates.SMS_API_KEY = String(sms_api_key);
    } else if (currentSms.apiKey) {
      envUpdates.SMS_API_KEY = currentSms.apiKey;
    }
    updateEnvFile(envUpdates);
    const existingDef = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get();
    db.prepare(`
      INSERT INTO courier_configs (provider, api_key, base_url, default_packaging_cost, sender_id, updated_at)
      VALUES ('defaults', '', ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider) DO UPDATE SET
        api_key = '',
        base_url = excluded.base_url,
        default_packaging_cost = excluded.default_packaging_cost,
        sender_id = excluded.sender_id,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      envUpdates.SMS_GATEWAY_URL,
      default_packaging_cost !== void 0 ? Math.max(0, Number(default_packaging_cost) || 0) : existingDef?.default_packaging_cost ?? 0,
      sms_sender_id ?? existingDef?.sender_id ?? ""
    );
    const saveDetails = saveAction === "SAVE_STEADFAST_API" ? "Saved Steadfast API credentials to .env." : saveAction === "SAVE_SMS_API" ? "Saved SMS Gateway API credentials to .env and sender ID to SQLite." : saveAction === "SAVE_OPERATIONAL_DEFAULTS" ? `Saved default packaging cost (\u09F3${Math.max(0, Number(default_packaging_cost) || 0)}) to SQLite.` : "Saved Steadfast & SMS keys to .env and defaults to SQLite.";
    await logPathaoAction(saveAction, "SUCCESS", saveDetails);
    res.json({ success: true, message: "Steadfast & SMS credentials saved to .env and defaults saved to SQLite." });
  } catch (err) {
    await logPathaoAction(saveAction, "ERROR", err.message);
    res.status(500).json({ error: err.message });
  }
});
router2.post("/test-steadfast", async (req, res) => {
  try {
    const sf = getSteadfastCredentials();
    if (!sf.apiKey || !sf.secretKey) {
      throw new Error("Missing Steadfast API Key or Secret Key in .env. Please save them first.");
    }
    const pingRes = await fetch(`${sf.baseUrl}/ping`, { method: "GET" });
    let pingData = null;
    try {
      pingData = await pingRes.json();
    } catch {
      pingData = null;
    }
    if (!pingRes.ok || pingData?.status !== 200) {
      throw new Error(`Steadfast server unreachable (/ping HTTP ${pingRes.status}). Check Base URL or network.`);
    }
    const response = await fetch(`${sf.baseUrl}/get_balance`, {
      method: "GET",
      headers: {
        "Api-Key": sf.apiKey,
        "Secret-Key": sf.secretKey,
        "Content-Type": "application/json"
      }
    });
    const data = await response.json();
    if (!response.ok || data?.status === 401 || data?.status === 403) {
      throw new Error(data?.message || "Steadfast authentication failed.");
    }
    await logPathaoAction("TEST_STEADFAST_API", "SUCCESS", JSON.stringify({ ping: pingData?.time, ...data }));
    res.json({ success: true, message: "Steadfast API connected!", ping: pingData, data });
  } catch (err) {
    await logPathaoAction("TEST_STEADFAST_API", "ERROR", err.message);
    res.status(500).json({ error: err.message });
  }
});
async function fetchWithTimeout(url, init, timeoutMs = 15e3) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`SMS Gateway timed out after ${Math.round(timeoutMs / 1e3)}s (${url} did not respond).`);
    }
    const code = err?.cause?.code || err?.code;
    throw new Error(code ? `${err.message || "Network error"} (${code})` : err?.message || "Failed to connect to SMS Gateway.");
  } finally {
    clearTimeout(timer);
  }
}
router2.post("/test-sms", async (req, res) => {
  try {
    const sms = getSmsGatewayCredentials();
    const rawUrl = req.body?.base_url ? String(req.body.base_url).trim().replace(/\/+$/, "") : "";
    const baseUrl = rawUrl || sms.baseUrl || "https://api.shakherhat.com";
    const rawKey = req.body?.api_key && req.body.api_key !== "********" ? String(req.body.api_key).trim() : "";
    const apiKey = rawKey || sms.apiKey;
    const rawReceiver = String(req.body?.receiver_number || "").trim();
    if (!apiKey) {
      throw new Error("Missing SMS API Key in .env. Please save it first.");
    }
    if (rawReceiver) {
      const digits = rawReceiver.replace(/\D/g, "");
      const formattedMobile = digits.startsWith("8801") && digits.length === 13 ? digits : digits.startsWith("01") && digits.length === 11 ? `88${digits}` : digits.startsWith("1") && digits.length === 10 ? `880${digits}` : digits;
      if (formattedMobile.length < 11) {
        throw new Error("Please enter a valid receiver mobile number (e.g. 017XXXXXXXX).");
      }
      const endpoint = baseUrl.endsWith("/sms/sendSms") ? baseUrl : `${baseUrl}/sms/sendSms`;
      const response2 = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: {
            "X-API-KEY": apiKey,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            MobileNumber: formattedMobile,
            Message: "Test SMS from Shakherhat Control Panel."
          })
        },
        15e3
      );
      const rawText2 = await response2.text();
      let parsed2 = rawText2;
      try {
        parsed2 = JSON.parse(rawText2);
      } catch {
      }
      if (!response2.ok || typeof parsed2 === "object" && parsed2?.success === false) {
        const errMsg = typeof parsed2 === "object" && parsed2?.message ? parsed2.message : rawText2 || `HTTP ${response2.status}`;
        throw new Error(`SMS API error (HTTP ${response2.status}): ${errMsg}`);
      }
      const trackingId = typeof parsed2 === "object" ? parsed2?.data?.tracking_id : "";
      const details2 = `Test SMS sent to ${formattedMobile}${trackingId ? ` | Tracking: ${trackingId}` : ""}`;
      await logPathaoAction("TEST_SMS_API", "SUCCESS", details2);
      return res.json({
        success: true,
        message: `Test SMS sent to ${formattedMobile}!`,
        data: parsed2
      });
    }
    const response = await fetchWithTimeout(
      baseUrl,
      {
        method: "GET",
        headers: {
          "X-API-KEY": apiKey
        }
      },
      15e3
    );
    const rawText = await response.text();
    let parsed = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
    }
    if (!response.ok) {
      const errMsg = typeof parsed === "object" && parsed?.message ? parsed.message : rawText || `HTTP ${response.status}`;
      throw new Error(`SMS API error (HTTP ${response.status}): ${errMsg}`);
    }
    const details = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
    await logPathaoAction("TEST_SMS_API", "SUCCESS", details || "SMS Gateway API connected.");
    res.json({
      success: true,
      message: typeof parsed === "string" ? parsed : parsed?.message || "SMS Gateway API connected!",
      data: parsed
    });
  } catch (err) {
    await logPathaoAction("TEST_SMS_API", "ERROR", err.message);
    res.status(500).json({ error: err.message });
  }
});
var DEFAULT_PRINT_SETTINGS = {
  thermal_width_inch: 3.15,
  business_name: "",
  address: "Ashuganj, Brahmanbaria",
  phone: "01318140147",
  email: "shakherhat2024@gmail.com",
  footer_note: "Thank you for shopping with Shakherhat!",
  logo_data_url: ""
};
router2.get("/print", (_req, res) => {
  try {
    const db = getDb();
    const row = db.prepare("SELECT * FROM print_settings WHERE id = 1").get();
    const settings = row ? {
      thermal_width_inch: Number(row.thermal_width_inch) || DEFAULT_PRINT_SETTINGS.thermal_width_inch,
      business_name: String(row.business_name ?? ""),
      address: String(row.address ?? DEFAULT_PRINT_SETTINGS.address),
      phone: String(row.phone ?? DEFAULT_PRINT_SETTINGS.phone),
      email: String(row.email ?? DEFAULT_PRINT_SETTINGS.email),
      footer_note: String(row.footer_note ?? DEFAULT_PRINT_SETTINGS.footer_note),
      logo_data_url: String(row.logo_data_url ?? "")
    } : { ...DEFAULT_PRINT_SETTINGS };
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.put("/print", (req, res) => {
  try {
    const body = req.body || {};
    const parsedWidth = Number(body.thermal_width_inch);
    const widthInch = Number.isFinite(parsedWidth) ? Math.min(8.5, Math.max(1.5, parsedWidth)) : 3.15;
    const businessName = String(body.business_name ?? "").trim().slice(0, 120);
    const address = String(body.address ?? "").trim().slice(0, 240);
    const phone = String(body.phone ?? "").trim().slice(0, 80);
    const email = String(body.email ?? "").trim().slice(0, 120);
    const footerNote = String(body.footer_note ?? "").trim().slice(0, 200);
    const logoDataUrl = String(body.logo_data_url ?? "").trim();
    if (logoDataUrl && logoDataUrl !== "none" && !/^data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,/i.test(logoDataUrl)) {
      return res.status(400).json({ error: "Invalid logo image format." });
    }
    if (logoDataUrl.length > 35e5) {
      return res.status(400).json({ error: "Logo image is too large (max ~2MB)." });
    }
    const db = getDb();
    db.prepare(
      `INSERT INTO print_settings (id, thermal_width_inch, business_name, address, phone, email, footer_note, logo_data_url, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET
         thermal_width_inch = excluded.thermal_width_inch,
         business_name = excluded.business_name,
         address = excluded.address,
         phone = excluded.phone,
         email = excluded.email,
         footer_note = excluded.footer_note,
         logo_data_url = excluded.logo_data_url,
         updated_at = CURRENT_TIMESTAMP`
    ).run(widthInch, businessName, address, phone, email, footerNote, logoDataUrl);
    const saved = db.prepare("SELECT * FROM print_settings WHERE id = 1").get();
    res.json({ success: true, settings: saved });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.get("/purchase-pricing", (_req, res) => {
  try {
    const db = getDb();
    res.json({ success: true, settings: getPurchasePricingConfig(db) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router2.put("/purchase-pricing", async (req, res) => {
  try {
    const body = req.body || {};
    const parsePct = (val, label) => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0 || n > 500) {
        throw new Error(`${label} must be between 0% and 500%.`);
      }
      return Math.round(n * 100) / 100;
    };
    const mktPct = parsePct(body.marketing_cost_pct, "Marketing cost %");
    const margin1Pct = parsePct(body.profit_margin_1_pct, "Profit margin 1 %");
    const margin2Pct = parsePct(body.profit_margin_2_pct, "Profit margin 2 %");
    const db = getDb();
    db.prepare(`INSERT OR IGNORE INTO app_settings (id, theme) VALUES (1, 'dark')`).run();
    db.prepare(
      `UPDATE app_settings
       SET marketing_cost_pct = ?,
           profit_margin_1_pct = ?,
           profit_margin_2_pct = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`
    ).run(mktPct, margin1Pct, margin2Pct);
    await logPathaoAction(
      "SAVE_PURCHASE_PRICING",
      "SUCCESS",
      `Marketing: ${mktPct}%, Margin 1: ${margin1Pct}%, Margin 2: ${margin2Pct}%`
    );
    res.json({ success: true, settings: getPurchasePricingConfig(db) });
  } catch (err) {
    await logPathaoAction("SAVE_PURCHASE_PRICING", "ERROR", err.message);
    res.status(400).json({ error: err.message });
  }
});
var settings_default = router2;

// src/server/api/auth.ts
var import_express3 = __toESM(require("express"), 1);
var import_crypto = __toESM(require("crypto"), 1);
var import_bcryptjs = __toESM(require("bcryptjs"), 1);
var router3 = import_express3.default.Router();
async function getAvatarUrl(connection, avatarOriginalId) {
  if (!avatarOriginalId) return null;
  try {
    const [uploadRows] = await connection.query(
      "SELECT `file_name` FROM `uploads` WHERE `id` = ?",
      [avatarOriginalId]
    );
    if (uploadRows.length > 0 && uploadRows[0].file_name) {
      return buildUploadUrl(uploadRows[0].file_name);
    }
  } catch (e) {
    console.error("Error fetching user avatar from uploads table:", e);
  }
  return null;
}
router3.post("/login", async (req, res) => {
  const { email, password, rememberMe } = req.body;
  try {
    const connection = await db_default.getConnection();
    try {
      const [userRows] = await connection.query("SELECT * FROM users WHERE email = ?", [email]);
      if (userRows.length === 0) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      const user = userRows[0];
      const isMatch = await import_bcryptjs.default.compare(password, user.password);
      if (!isMatch) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      if (user.user_type !== "admin") {
        return res.status(403).json({ error: "Access denied. Only Admin users can access this Admin Panel." });
      }
      if (user.banned === 1) {
        return res.status(403).json({ error: "Access denied. Your account is banned." });
      }
      const avatarUrl = await getAvatarUrl(connection, user.avatar_original);
      const token = import_crypto.default.randomBytes(32).toString("hex");
      const safeUser = {
        id: String(user.id),
        email: user.email,
        name: user.name || "Shakherhat Admin",
        user_type: user.user_type,
        role_id: user.role_id,
        avatar: avatarUrl
      };
      const db = getDb();
      const now = /* @__PURE__ */ new Date();
      const expirationDays = rememberMe ? 30 : 1;
      now.setDate(now.getDate() + expirationDays);
      const expiresAt = now.toISOString();
      db.prepare("INSERT INTO sessions (token, user_id, email, name, expires_at) VALUES (?, ?, ?, ?, ?)").run(token, safeUser.id, safeUser.email, safeUser.name, expiresAt);
      const cookieOptions = {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/"
      };
      if (rememberMe) {
        cookieOptions.maxAge = 30 * 24 * 60 * 60 * 1e3;
      }
      res.cookie("auth_token", token, cookieOptions);
      res.json({ user: safeUser, token });
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});
router3.get("/me", async (req, res) => {
  const token = req.cookies.auth_token;
  if (!token) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const db = getDb();
  const session = db.prepare("SELECT * FROM sessions WHERE token = ?").get(token);
  if (session && new Date(session.expires_at) > /* @__PURE__ */ new Date()) {
    let name = session.name || "Shakherhat Admin";
    let userType = session.user_type || "admin";
    let avatarUrl = null;
    try {
      const connection = await db_default.getConnection();
      try {
        const [userRows] = await connection.query("SELECT * FROM users WHERE id = ?", [session.user_id]);
        if (userRows.length > 0) {
          const user = userRows[0];
          name = user.name || name;
          userType = user.user_type || userType;
          avatarUrl = await getAvatarUrl(connection, user.avatar_original);
        }
      } finally {
        connection.release();
      }
    } catch (e) {
      console.error("Error loading user info in /me:", e);
    }
    res.json({
      user: {
        id: session.user_id,
        email: session.email,
        name,
        user_type: userType,
        avatar: avatarUrl
      }
    });
  } else {
    if (session) {
      db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    }
    res.clearCookie("auth_token", { path: "/" });
    res.status(401).json({ error: "Session expired" });
  }
});
router3.post("/logout", (req, res) => {
  const token = req.cookies.auth_token;
  if (token) {
    const db = getDb();
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
  }
  res.clearCookie("auth_token", {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
    path: "/"
  });
  res.json({ success: true });
});
var auth_default = router3;

// src/server/api/pos.ts
var import_express4 = __toESM(require("express"), 1);
var router4 = import_express4.default.Router();
function canonicalPhoneKey(raw) {
  const clean = normalizePhone(raw);
  if (clean.startsWith("+8801")) return clean.slice(3);
  if (clean.startsWith("8801")) return clean.slice(2);
  return clean;
}
function resolvePastOrderSource(orderFrom, orderSource) {
  const src = String(orderSource || "").trim().toLowerCase();
  if (src === "facebook" || src === "whatsapp" || src === "walkin") {
    return src;
  }
  return String(orderFrom || "").trim().toLowerCase() === "web" ? "web" : "walkin";
}
router4.get("/customers", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const onlyRegistered = String(req.query.registered || "") === "1";
    const resultsMap = /* @__PURE__ */ new Map();
    const registeredUserIds = /* @__PURE__ */ new Set();
    const [userRows] = await db_default.query(
      `SELECT u.id, u.name, u.phone, u.email, u.address, u.city, u.state
       FROM \`users\` u
       WHERE u.user_type = 'customer' OR u.phone IS NOT NULL
       ORDER BY u.id DESC
       LIMIT 500`
    );
    for (const u of userRows) {
      if (u.id) registeredUserIds.add(Number(u.id));
      const phone = canonicalPhoneKey(u.phone);
      if (!phone) continue;
      resultsMap.set(phone, {
        key: phone,
        user_id: u.id,
        is_registered: true,
        customer_source: "registered",
        name: u.name || "Customer",
        phone: u.phone,
        email: u.email || "",
        address: u.address || "",
        city: u.city || "",
        state: u.state || u.city || "",
        orderCount: 0,
        totalSpent: 0
      });
    }
    const [orderRows] = await db_default.query(
      "SELECT user_id, shipping_address, grand_total, order_from, order_source FROM `orders` ORDER BY created_at DESC, id DESC LIMIT 1000"
    );
    for (const o of orderRows) {
      const info = parseShippingJson(o.shipping_address);
      const phone = canonicalPhoneKey(info.phone);
      if (!phone) continue;
      const existing = resultsMap.get(phone);
      if (existing) {
        existing.orderCount += 1;
        existing.totalSpent += Number(o.grand_total) || 0;
        if (!existing.address && info.address) existing.address = info.address;
        if (!existing.name && info.name) existing.name = info.name;
      } else {
        const isRegByUid = Boolean(o.user_id && registeredUserIds.has(Number(o.user_id)));
        resultsMap.set(phone, {
          key: phone,
          user_id: o.user_id || null,
          is_registered: isRegByUid,
          customer_source: isRegByUid ? "registered" : resolvePastOrderSource(o.order_from, o.order_source),
          name: info.name || "Walk-in Customer",
          phone: info.phone,
          email: info.email || "",
          address: info.address || "",
          city: info.city || "",
          state: info.state || info.city || "",
          orderCount: 1,
          totalSpent: Number(o.grand_total) || 0
        });
      }
    }
    let customers = Array.from(resultsMap.values());
    if (onlyRegistered) {
      customers = customers.filter((c) => c.is_registered);
    }
    if (q) {
      const qPhone = canonicalPhoneKey(q);
      customers = customers.filter(
        (c) => String(c.phone).toLowerCase().includes(q) || qPhone && String(c.key).includes(qPhone) || String(c.name).toLowerCase().includes(q) || String(c.address).toLowerCase().includes(q)
      );
    }
    res.json({ success: true, customers: customers.slice(0, 40) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
function computeEffectivePrice(basePrice, discountRaw, discountType, startRaw, endRaw) {
  const base = Number(basePrice) || 0;
  const discount = Number(discountRaw) || 0;
  if (discount <= 0 || base <= 0) return { price: base, original_price: null };
  const nowSec = Math.floor(Date.now() / 1e3);
  const start = startRaw ? Number(startRaw) : null;
  const end = endRaw ? Number(endRaw) : null;
  const active = !start && !end || (start === null || nowSec >= start) && (end === null || nowSec <= end);
  if (!active) return { price: base, original_price: null };
  const net = discountType === "percent" ? Math.max(0, Number((base - base * discount / 100).toFixed(2))) : Math.max(0, Number((base - discount).toFixed(2)));
  return net < base ? { price: net, original_price: base } : { price: base, original_price: null };
}
router4.get("/products", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const view = String(req.query.view || "").trim().toLowerCase();
    const categoryFilter = String(req.query.category || "").trim();
    const brandFilter = String(req.query.brand || "").trim();
    const inStockOnly = String(req.query.in_stock || "") === "1";
    const [products] = await db_default.query(
      `SELECT p.id, p.name, p.unit_price, p.purchase_price, p.discount, p.discount_type,
              p.discount_start_date, p.discount_end_date, p.current_stock, p.barcode, p.variant_product,
              c.name AS category_name, b.name AS brand_name, u.file_name AS thumbnail_file_name
       FROM \`products\` p
       LEFT JOIN \`categories\` c ON c.id = p.category_id
       LEFT JOIN \`brands\` b ON b.id = p.brand_id
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       WHERE p.published = 1
       ORDER BY p.num_of_sale DESC, p.id DESC`
    );
    const [stocks] = await db_default.query(
      `SELECT ps.id, ps.product_id, ps.variant, ps.sku, ps.price, ps.qty, u.file_name AS image_file_name
       FROM \`product_stocks\` ps
       LEFT JOIN \`uploads\` u ON u.id = ps.image
       ORDER BY ps.id ASC`
    );
    const stockMap = {};
    for (const s of stocks) {
      if (!stockMap[s.product_id]) stockMap[s.product_id] = [];
      stockMap[s.product_id].push({
        id: Number(s.id),
        variant: s.variant || "Standard",
        sku: s.sku || "",
        price: Number(s.price) || 0,
        qty: Number(s.qty) || 0,
        thumbnail_url: buildUploadUrl(s.image_file_name)
      });
    }
    if (view === "variants") {
      const categorySet = /* @__PURE__ */ new Set();
      const brandSet = /* @__PURE__ */ new Set();
      const allVariants = [];
      for (const p of products) {
        const catName = p.category_name || "General";
        const brandName = p.brand_name || "";
        categorySet.add(catName);
        if (brandName) brandSet.add(brandName);
        const prodThumb = buildUploadUrl(p.thumbnail_file_name);
        const rows = stockMap[p.id] || [];
        if (rows.length > 0) {
          for (const s of rows) {
            const rawBase = s.price > 0 ? s.price : Number(p.unit_price) || 0;
            const pricing = computeEffectivePrice(rawBase, p.discount, p.discount_type, p.discount_start_date, p.discount_end_date);
            allVariants.push({
              key: `${p.id}-ps-${s.id}`,
              product_id: p.id,
              stock_id: s.id,
              name: p.name,
              category: catName,
              brand: brandName,
              variant: s.variant && s.variant !== "Standard" ? s.variant : "",
              sku: s.sku || p.barcode || `PRD-${p.id}`,
              barcode: p.barcode || "",
              price: pricing.price,
              original_price: pricing.original_price,
              qty: s.qty,
              thumbnail_url: s.thumbnail_url || prodThumb
            });
          }
        } else {
          const pricing = computeEffectivePrice(p.unit_price, p.discount, p.discount_type, p.discount_start_date, p.discount_end_date);
          allVariants.push({
            key: `${p.id}-std`,
            product_id: p.id,
            stock_id: null,
            name: p.name,
            category: catName,
            brand: brandName,
            variant: "",
            sku: p.barcode || `PRD-${p.id}`,
            barcode: p.barcode || "",
            price: pricing.price,
            original_price: pricing.original_price,
            qty: Number(p.current_stock) || 0,
            thumbnail_url: prodThumb
          });
        }
      }
      let filtered = allVariants;
      if (categoryFilter && categoryFilter !== "all") {
        filtered = filtered.filter((v) => v.category === categoryFilter);
      }
      if (brandFilter && brandFilter !== "all") {
        filtered = filtered.filter((v) => v.brand === brandFilter);
      }
      if (inStockOnly) {
        filtered = filtered.filter((v) => v.qty > 0);
      }
      if (q) {
        filtered = filtered.filter(
          (v) => v.name.toLowerCase().includes(q) || v.variant.toLowerCase().includes(q) || v.sku.toLowerCase().includes(q) || v.barcode.toLowerCase().includes(q) || v.category.toLowerCase().includes(q) || v.brand.toLowerCase().includes(q)
        );
      }
      const limit = Math.min(120, Math.max(10, Number(req.query.limit) || 25));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const paged = filtered.slice(offset, offset + limit);
      return res.json({
        success: true,
        variants: paged,
        total: filtered.length,
        has_more: offset + limit < filtered.length,
        categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b)),
        brands: Array.from(brandSet).sort((a, b) => a.localeCompare(b))
      });
    }
    let catalog = products.slice(0, 300).map((p) => {
      const variants = stockMap[p.id] || [];
      const prodThumb = buildUploadUrl(p.thumbnail_file_name);
      return {
        id: p.id,
        name: p.name,
        category: p.category_name || "General",
        unit_price: Number(p.unit_price) || 0,
        purchase_price: Number(p.purchase_price) || 0,
        current_stock: Number(p.current_stock) || 0,
        barcode: p.barcode || "",
        sku: variants[0]?.sku || `PRD-${p.id}`,
        thumbnail_url: prodThumb,
        variations: variants.length > 0 ? variants : [{ variant: "Standard", sku: p.barcode || `PRD-${p.id}`, price: Number(p.unit_price) || 0, qty: Number(p.current_stock) || 0, thumbnail_url: prodThumb }]
      };
    });
    if (q) {
      catalog = catalog.filter(
        (p) => p.name.toLowerCase().includes(q) || p.barcode.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.variations.some((v) => v.sku.toLowerCase().includes(q))
      );
    }
    res.json({ success: true, products: catalog.slice(0, 60) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router4.post("/orders", async (req, res) => {
  const {
    customer,
    items,
    discount = 0,
    shipping_cost = 0,
    payment_method = "cod",
    order_source = "walkin",
    order_note = ""
  } = req.body;
  if (!customer?.name || !customer?.phone) {
    return res.status(400).json({ error: "Customer name and phone are required." });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "At least one item is required." });
  }
  const connection = await db_default.getConnection();
  try {
    await connection.beginTransaction();
    const now = getCurrentDateTime();
    const unixDate = Math.floor(Date.now() / 1e3);
    const [datePart, timePart] = now.split(" ");
    const code = `${datePart.replace(/-/g, "")}-${timePart.replace(/:/g, "")}${Math.floor(10 + Math.random() * 90)}`;
    const itemsSubtotal = items.reduce(
      (sum, item) => sum + (Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1),
      0
    );
    const discountNum = Math.max(0, Number(discount) || 0);
    const shippingNum = Math.max(0, Number(shipping_cost) || 0);
    const grandTotal = Math.max(0, itemsSubtotal - discountNum + shippingNum);
    const shippingAddressJson = encodePhpJson({
      name: String(customer.name || "").trim(),
      email: customer.email || "",
      address: String(customer.address || "POS Counter").trim(),
      country: "Bangladesh",
      state: customer.city || "",
      city: customer.city || "",
      postal_code: "",
      phone: String(customer.phone || "").trim()
    });
    const isRegisteredCustomer = Boolean(customer.is_registered || customer.user_id);
    const rawSource = String(order_source || "").trim().toLowerCase();
    const validOrderSource = isRegisteredCustomer || rawSource === "registered" ? "" : ["walkin", "facebook", "whatsapp"].includes(rawSource) ? rawSource : rawSource === "web" ? "" : "walkin";
    const isCashPayment = String(payment_method || "").toLowerCase() === "cash";
    const paymentType = isCashPayment ? "cash" : "cash_on_delivery";
    const paymentDetails = paymentType;
    const paymentStatus = isCashPayment ? "paid" : "unpaid";
    const shippingType = !isCashPayment && isRegisteredCustomer ? "home_delivery" : "";
    let operatorId = 9;
    try {
      const token = req.cookies?.auth_token;
      if (token) {
        const session = getDb().prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?").get(token);
        if (session?.user_id && new Date(session.expires_at) > /* @__PURE__ */ new Date()) {
          const parsedId = Number(session.user_id);
          if (Number.isFinite(parsedId) && parsedId > 0) operatorId = parsedId;
        }
      }
    } catch {
    }
    const [orderInsert] = await connection.query(
      `INSERT INTO \`orders\`
       (\`user_id\`, \`seller_id\`, \`shipping_address\`, \`billing_address\`, \`shipping_type\`, \`order_from\`, \`order_source\`, \`operator\`, \`delivery_status\`, \`payment_type\`, \`payment_status\`, \`payment_details\`, \`grand_total\`, \`coupon_discount\`, \`code\`, \`order_note\`, \`date\`, \`created_at\`, \`updated_at\`)
       VALUES (?, ?, ?, ?, ?, 'pos', ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customer.user_id || null,
        9,
        shippingAddressJson,
        shippingAddressJson,
        shippingType,
        validOrderSource,
        operatorId,
        paymentType,
        paymentStatus,
        paymentDetails,
        grandTotal,
        discountNum,
        code,
        order_note || null,
        unixDate,
        now,
        now
      ]
    );
    const newOrderId = orderInsert.insertId;
    const perItemShipping = items.length > 0 ? shippingNum / items.length : 0;
    for (const item of items) {
      const pid = Number(item.product_id);
      const qty = Math.max(1, Number(item.quantity) || 1);
      const linePrice = (Number(item.price) || 0) * qty;
      await connection.query(
        `INSERT INTO \`order_details\`
         (\`order_id\`, \`seller_id\`, \`product_id\`, \`variation\`, \`price\`, \`coupon_discount\`, \`tax\`, \`shipping_cost\`, \`quantity\`, \`payment_status\`, \`delivery_status\`, \`shipping_type\`, \`created_at\`, \`updated_at\`)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'pending', ?, ?, ?)`,
        [newOrderId, 9, pid, item.variation || null, linePrice, perItemShipping, qty, paymentStatus, shippingType || null, now, now]
      );
      await connection.query(
        "UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` - ?), `num_of_sale` = `num_of_sale` + ?, `updated_at` = ? WHERE `id` = ?",
        [qty, qty, now, pid]
      );
      const stockId = item.stock_id ? Number(item.stock_id) : null;
      const variationStr = String(item.variation || "").trim();
      if (stockId) {
        await connection.query(
          "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` - ?), `updated_at` = ? WHERE `id` = ? AND `product_id` = ?",
          [qty, now, stockId, pid]
        );
      } else if (variationStr && variationStr !== "Standard") {
        await connection.query(
          "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` - ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?",
          [qty, now, pid, variationStr]
        );
      } else {
        await connection.query(
          "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` - ?), `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
          [qty, now, pid]
        );
      }
    }
    await connection.commit();
    const db = getDb();
    const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get();
    db.prepare(
      "INSERT INTO order_stock_events (order_id, event_type, items_json, note) VALUES (?, 'deducted', ?, 'POS order created')"
    ).run(String(newOrderId), JSON.stringify(items));
    db.prepare(
      `INSERT OR IGNORE INTO order_expenses (order_id, courier_provider, delivery_fee, packaging_cost)
       VALUES (?, 'manual', ?, ?)`
    ).run(String(newOrderId), shippingNum, Number(def?.default_packaging_cost ?? 15));
    const [createdRows] = await db_default.query("SELECT * FROM `orders` WHERE `id` = ?", [newOrderId]);
    res.json({ success: true, order: createdRows[0] || { id: newOrderId, code, grand_total: grandTotal } });
  } catch (err) {
    if (connection) await connection.rollback();
    console.error("Create POS Order Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});
var pos_default = router4;

// src/server/api/purchases.ts
var import_express5 = __toESM(require("express"), 1);

// src/utils/purchaseCalculator.ts
function round22(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}
function nonNeg(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function nonNegOrDefault(v, fallback) {
  if (v === void 0 || v === null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
function calculatePurchaseCosts(raw) {
  const F = nonNeg(raw.ratePerPcs);
  const G = Math.max(0, Math.floor(Number(raw.qty) || 0));
  const I = nonNeg(raw.cnCourierCost);
  const J = nonNeg(raw.weight);
  const K = nonNeg(raw.shippingRate);
  const hasBdTotal = raw.bdTransportTotal !== void 0 && raw.bdTransportTotal !== null;
  const O_exact = hasBdTotal ? nonNeg(raw.bdTransportTotal) : nonNeg(raw.bdTransportPerPc) * G;
  const N_exact = hasBdTotal ? G > 0 ? O_exact / G : 0 : nonNeg(raw.bdTransportPerPc);
  const P = nonNeg(raw.packagingPerPc);
  const R = nonNeg(raw.platformChargePerPc);
  const S = nonNeg(raw.demurrageChargePerPc);
  const Z = nonNeg(raw.finalPrice);
  const marketingPct = nonNegOrDefault(raw.marketingPct, 25);
  const profitMargin1Pct = nonNegOrDefault(raw.profitMargin1Pct, 25);
  const profitMargin2Pct = nonNegOrDefault(raw.profitMargin2Pct, 28);
  const H_exact = F * G;
  const discount_exact = Math.min(H_exact, nonNeg(raw.discountAmount));
  const netH_exact = Math.max(0, H_exact - discount_exact);
  const F_eff_exact = G > 0 ? netH_exact / G : 0;
  const L_exact = J * K;
  const M_exact = G > 0 ? (I + L_exact) / G : 0;
  const Q_exact = P * G;
  const T_exact = (F_eff_exact + M_exact + N_exact + P + R + S) * (marketingPct / 100);
  const U_exact = T_exact * G;
  const RS_total = (R + S) * G;
  const V_exact = netH_exact + I + L_exact + O_exact + Q_exact + RS_total + U_exact;
  const W_exact = G > 0 ? V_exact / G : 0;
  const X_exact = W_exact * (1 + profitMargin1Pct / 100);
  const Y_exact = W_exact * (1 + profitMargin2Pct / 100);
  const supplierBillFull_exact = netH_exact + I + L_exact + O_exact;
  const supplierBillProductOnly_exact = netH_exact + I;
  return {
    ratePerPcs: round22(F),
    qty: G,
    discountAmount: round22(discount_exact),
    cnCourierCost: round22(I),
    weight: Math.round(J * 1e3) / 1e3,
    shippingRate: round22(K),
    bdTransportPerPc: round22(N_exact),
    packagingPerPc: round22(P),
    platformChargePerPc: round22(R),
    demurrageChargePerPc: round22(S),
    finalPrice: round22(Z),
    marketingPct: round22(marketingPct),
    profitMargin1Pct: round22(profitMargin1Pct),
    profitMargin2Pct: round22(profitMargin2Pct),
    productPriceTotal: round22(H_exact),
    netProductPrice: round22(netH_exact),
    shippingCostTotal: round22(L_exact),
    shippingCostPerProduct: round22(M_exact),
    bdTransportTotal: round22(O_exact),
    packagingTotal: round22(Q_exact),
    marketingCostPerProduct: round22(T_exact),
    marketingTotal: round22(U_exact),
    subTotal: round22(V_exact),
    finalPerProductCost: round22(W_exact),
    profitMargin25: round22(X_exact),
    profitMargin28: round22(Y_exact),
    supplierBillFull: round22(supplierBillFull_exact),
    supplierBillProductOnly: round22(supplierBillProductOnly_exact)
  };
}

// src/server/api/purchases.ts
var router5 = import_express5.default.Router();
function roundMoney(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
function parseItemsJsonField(rawJson, fallbackQty, fallbackVariation) {
  try {
    const arr = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.map((it) => ({
        stock_id: it?.stock_id ? Number(it.stock_id) : null,
        variation: String(it?.variation ?? "").trim(),
        sku: String(it?.sku ?? "").trim(),
        qty: Math.max(0, Math.floor(Number(it?.qty) || 0))
      })).filter((it) => it.qty > 0);
    }
  } catch {
  }
  const q = Math.max(0, Math.floor(Number(fallbackQty) || 0));
  if (q <= 0) return [];
  return [
    {
      stock_id: null,
      variation: String(fallbackVariation || "").trim(),
      sku: "",
      qty: q
    }
  ];
}
function parsePurchaseItems(raw) {
  return parseItemsJsonField(raw?.items_json, raw?.qty, raw?.variation);
}
function buildVariationDeltaList(oldItems, newItems) {
  const deltaMap = /* @__PURE__ */ new Map();
  const makeKey = (it) => it.stock_id ? `sid:${it.stock_id}` : `var:${it.variation.toLowerCase()}`;
  for (const oldIt of oldItems) {
    const k = makeKey(oldIt);
    const cur = deltaMap.get(k);
    if (cur) cur.delta -= oldIt.qty;
    else deltaMap.set(k, { stock_id: oldIt.stock_id, variation: oldIt.variation, delta: -oldIt.qty });
  }
  for (const newIt of newItems) {
    const k = makeKey(newIt);
    const cur = deltaMap.get(k);
    if (cur) cur.delta += newIt.qty;
    else deltaMap.set(k, { stock_id: newIt.stock_id, variation: newIt.variation, delta: newIt.qty });
  }
  return Array.from(deltaMap.values());
}
function normalizeOrderStatus(p) {
  const s = String(p?.status || "active").toLowerCase();
  const os = String(p?.order_status || "received").toLowerCase();
  if (s === "cancelled" || os === "cancelled") return "cancelled";
  if (os === "ordered") return "ordered";
  return "received";
}
function syncParentPoStatus(db, poId) {
  if (!poId) return;
  const rows = db.prepare("SELECT status, order_status FROM product_purchases WHERE po_id = ?").all(Number(poId));
  if (rows.length === 0) return;
  let orderedCount = 0;
  let receivedCount = 0;
  let cancelledCount = 0;
  for (const r of rows) {
    const st = normalizeOrderStatus(r);
    if (st === "cancelled") cancelledCount += 1;
    else if (st === "ordered") orderedCount += 1;
    else receivedCount += 1;
  }
  let nextStatus = "ordered";
  if (cancelledCount === rows.length) nextStatus = "cancelled";
  else if (orderedCount === 0 && receivedCount > 0) nextStatus = "received";
  else if (orderedCount > 0 && receivedCount > 0) nextStatus = "partial";
  db.prepare("UPDATE purchase_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(
    nextStatus,
    Number(poId)
  );
}
function computeDefaultSupplierBill(p) {
  const netProduct = Math.max(0, (Number(p?.product_price_total) || 0) - (Number(p?.discount_amount) || 0));
  const mode = String(p?.supplier_bill_mode || "full_logistics").toLowerCase();
  if (mode === "product_only") {
    return roundMoney(netProduct + (Number(p?.cn_courier_cost) || 0));
  }
  return roundMoney(
    netProduct + (Number(p?.cn_courier_cost) || 0) + (Number(p?.shipping_cost_total) || 0) + (Number(p?.bd_transport_total) || 0)
  );
}
function computePurchasePaymentSummary(p, paymentRows) {
  const orderStatus = normalizeOrderStatus(p);
  const status = orderStatus === "cancelled" ? "cancelled" : "active";
  const defaultBill = computeDefaultSupplierBill(p);
  const hasCustomBill = p?.supplier_bill_amount !== null && p?.supplier_bill_amount !== void 0 && p?.supplier_bill_amount !== "";
  const originalBill = hasCustomBill ? Math.max(0, roundMoney(Number(p.supplier_bill_amount))) : defaultBill;
  const effectiveBill = status === "cancelled" ? 0 : originalBill;
  let paidTotal = 0;
  let refundedTotal = 0;
  for (const row of paymentRows) {
    const amt = Math.max(0, Number(row?.amount) || 0);
    if (String(row?.entry_type || "payment").toLowerCase() === "refund") refundedTotal += amt;
    else paidTotal += amt;
  }
  paidTotal = roundMoney(paidTotal);
  refundedTotal = roundMoney(refundedTotal);
  const netPaid = roundMoney(paidTotal - refundedTotal);
  const dueAmount = status === "cancelled" ? 0 : Math.max(0, roundMoney(effectiveBill - netPaid));
  const refundDue = status === "cancelled" ? Math.max(0, netPaid) : Math.max(0, roundMoney(netPaid - effectiveBill));
  return {
    status,
    order_status: orderStatus,
    default_supplier_bill: defaultBill,
    supplier_bill: originalBill,
    has_custom_bill: hasCustomBill,
    paid_total: paidTotal,
    refunded_total: refundedTotal,
    net_paid: netPaid,
    due_amount: dueAmount,
    refund_due: refundDue
  };
}
function enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId) {
  const parsedItems = parsePurchaseItems(p);
  const orderedItems = parseItemsJsonField(p.ordered_items_json || p.items_json, p.ordered_qty || p.qty, p.variation);
  const orderedQty = Number(p.ordered_qty) > 0 ? Number(p.ordered_qty) : Number(p.qty) || 0;
  const pid = Number(p.product_id);
  const paymentRows = paymentsByPurchase.get(Number(p.id)) || [];
  const adjRows = adjustmentsByPurchase.get(Number(p.id)) || [];
  const paySummary = computePurchasePaymentSummary(p, paymentRows);
  return {
    ...p,
    ...paySummary,
    ordered_qty: orderedQty,
    ordered_items: orderedItems,
    qty_variance: (Number(p.qty) || 0) - orderedQty,
    items: parsedItems,
    payments: paymentRows,
    qty_adjustments: adjRows,
    is_latest: paySummary.status !== "cancelled" && latestPurchaseByProduct.get(pid) === Number(p.id),
    thumbnail_url: thumbByProductId.get(pid) || null
  };
}
async function fetchCatalogProductsMap() {
  let catalogProducts = [];
  const thumbByProductId = /* @__PURE__ */ new Map();
  try {
    const [rows] = await db_default.query(
      `SELECT p.id, p.name, p.unit_price, p.purchase_price, p.current_stock, u.file_name AS thumbnail_file_name
       FROM \`products\` p
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       ORDER BY p.name ASC`
    );
    const [stockRows] = await db_default.query(
      `SELECT id, product_id, variant, sku, qty
       FROM \`product_stocks\`
       ORDER BY id ASC`
    );
    const variationsByProduct = /* @__PURE__ */ new Map();
    for (const s of stockRows) {
      const pid = Number(s.product_id);
      if (!variationsByProduct.has(pid)) variationsByProduct.set(pid, []);
      variationsByProduct.get(pid).push({
        stock_id: Number(s.id),
        variant: String(s.variant || "").trim() || "Standard",
        raw_variant: String(s.variant || "").trim(),
        sku: String(s.sku || "").trim(),
        qty: Number(s.qty) || 0
      });
    }
    catalogProducts = rows.map((r) => {
      const thumbnail_url = buildUploadUrl(r.thumbnail_file_name);
      thumbByProductId.set(Number(r.id), thumbnail_url);
      const vars = variationsByProduct.get(Number(r.id)) || [];
      const totalStock = vars.length > 0 ? vars.reduce((sum, v) => sum + (Number(v.qty) || 0), 0) : Number(r.current_stock) || 0;
      return {
        id: r.id,
        name: r.name,
        unit_price: r.unit_price,
        purchase_price: r.purchase_price,
        current_stock: totalStock,
        thumbnail_url,
        variations: vars
      };
    });
  } catch {
    catalogProducts = [];
  }
  return { catalogProducts, thumbByProductId };
}
function getLatestActivePurchaseMap(db) {
  const allLatestRows = db.prepare(
    "SELECT id, product_id FROM product_purchases WHERE COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' ORDER BY purchase_date DESC, id DESC"
  ).all();
  const latestPurchaseByProduct = /* @__PURE__ */ new Map();
  for (const r of allLatestRows) {
    const pid = Number(r.product_id);
    if (!latestPurchaseByProduct.has(pid)) {
      latestPurchaseByProduct.set(pid, Number(r.id));
    }
  }
  return latestPurchaseByProduct;
}
function insertPurchaseLineItem(db, params) {
  const itemsJsonStr = JSON.stringify(params.lineItems);
  const variationSummary = formatVariationSummary(params.lineItems);
  const orderStatus = params.saveAsOrdered ? "ordered" : "received";
  const syncedFlag = params.saveAsOrdered ? 0 : 1;
  const receivedAt = params.saveAsOrdered ? null : getCurrentDateTime();
  const billMode = params.supplierBillMode === "product_only" ? "product_only" : "full_logistics";
  const info = db.prepare(
    `INSERT INTO product_purchases (
        po_id, order_code, product_id, product_name, variation, items_json, ordered_items_json, supplier, qty, ordered_qty,
        rate_per_pcs, product_price_total, discount_amount, cn_courier_cost, weight, shipping_rate,
        shipping_cost_total, shipping_cost_per_product, bd_transport_per_pc, bd_transport_total,
        packaging_per_pc, packaging_total, platform_charge_per_pc, demurrage_charge_per_pc,
        marketing_cost_per_product, marketing_total, sub_total, final_per_product_cost,
        profit_margin_25, profit_margin_28, marketing_pct, profit_margin_1_pct, profit_margin_2_pct,
        final_price, unit_cost, total_cost, supplier_bill_amount, supplier_bill_mode, status, order_status, received_at,
        purchase_date, synced_to_mysql, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
  ).run(
    params.poId,
    params.orderCode,
    params.productId,
    params.productName,
    variationSummary,
    itemsJsonStr,
    itemsJsonStr,
    params.supplier,
    params.calc.qty,
    params.calc.qty,
    params.calc.ratePerPcs,
    params.calc.productPriceTotal,
    params.calc.discountAmount,
    params.calc.cnCourierCost,
    params.calc.weight,
    params.calc.shippingRate,
    params.calc.shippingCostTotal,
    params.calc.shippingCostPerProduct,
    params.calc.bdTransportPerPc,
    params.calc.bdTransportTotal,
    params.calc.packagingPerPc,
    params.calc.packagingTotal,
    params.calc.platformChargePerPc,
    params.calc.demurrageChargePerPc,
    params.calc.marketingCostPerProduct,
    params.calc.marketingTotal,
    params.calc.subTotal,
    params.calc.finalPerProductCost,
    params.calc.profitMargin25,
    params.calc.profitMargin28,
    params.calc.marketingPct,
    params.calc.profitMargin1Pct,
    params.calc.profitMargin2Pct,
    params.calc.finalPrice,
    params.calc.finalPerProductCost > 0 ? params.calc.finalPerProductCost : params.calc.ratePerPcs,
    params.calc.subTotal,
    params.customBill,
    billMode,
    orderStatus,
    receivedAt,
    params.dateStr,
    syncedFlag,
    params.note
  );
  return Number(info.lastInsertRowid);
}
function getPaymentsByPurchaseMap(db) {
  const rows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id IS NOT NULL ORDER BY payment_date DESC, id DESC").all();
  const map = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const pid = Number(r.purchase_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid).push(r);
  }
  return map;
}
function getAdjustmentsByPurchaseMap(db) {
  const rows = db.prepare("SELECT * FROM purchase_qty_adjustments ORDER BY created_at DESC, id DESC").all();
  const map = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const pid = Number(r.purchase_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid).push(r);
  }
  return map;
}
function updatePurchaseCalculatedFields(db, id, meta, calc) {
  db.prepare(
    `UPDATE product_purchases SET
      order_code = ?, variation = ?, items_json = ?, supplier = ?, qty = ?,
      rate_per_pcs = ?, product_price_total = ?, discount_amount = ?, cn_courier_cost = ?, weight = ?, shipping_rate = ?,
      shipping_cost_total = ?, shipping_cost_per_product = ?, bd_transport_per_pc = ?, bd_transport_total = ?,
      packaging_per_pc = ?, packaging_total = ?, platform_charge_per_pc = ?, demurrage_charge_per_pc = ?,
      marketing_cost_per_product = ?, marketing_total = ?, sub_total = ?, final_per_product_cost = ?,
      profit_margin_25 = ?, profit_margin_28 = ?, marketing_pct = ?, profit_margin_1_pct = ?, profit_margin_2_pct = ?,
      final_price = ?, unit_cost = ?, total_cost = ?,
      purchase_date = ?, note = ?,
      qty_adjustment_note = COALESCE(?, qty_adjustment_note),
      ordered_qty = COALESCE(?, ordered_qty),
      ordered_items_json = COALESCE(?, ordered_items_json),
      supplier_bill_mode = COALESCE(?, supplier_bill_mode),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`
  ).run(
    meta.orderCode,
    meta.variationSummary,
    meta.itemsJson,
    meta.supplier,
    calc.qty,
    calc.ratePerPcs,
    calc.productPriceTotal,
    calc.discountAmount,
    calc.cnCourierCost,
    calc.weight,
    calc.shippingRate,
    calc.shippingCostTotal,
    calc.shippingCostPerProduct,
    calc.bdTransportPerPc,
    calc.bdTransportTotal,
    calc.packagingPerPc,
    calc.packagingTotal,
    calc.platformChargePerPc,
    calc.demurrageChargePerPc,
    calc.marketingCostPerProduct,
    calc.marketingTotal,
    calc.subTotal,
    calc.finalPerProductCost,
    calc.profitMargin25,
    calc.profitMargin28,
    calc.marketingPct,
    calc.profitMargin1Pct,
    calc.profitMargin2Pct,
    calc.finalPrice,
    calc.finalPerProductCost > 0 ? calc.finalPerProductCost : calc.ratePerPcs,
    calc.subTotal,
    meta.dateStr,
    meta.note,
    meta.qtyAdjustmentNote ?? null,
    meta.orderedQty ?? null,
    meta.orderedItemsJson ?? null,
    meta.supplierBillMode ?? null,
    id
  );
}
function formatVariationSummary(items) {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0].variation || "Standard";
  return items.map((it) => `${it.variation || "Standard"} (${it.qty})`).join(", ");
}
function normalizeItemsFromBody(body) {
  if (Array.isArray(body?.items)) {
    return body.items.map((it) => ({
      stock_id: it?.stock_id ? Number(it.stock_id) : null,
      variation: String(it?.variation ?? "").trim(),
      sku: String(it?.sku ?? "").trim(),
      qty: Math.max(0, Math.floor(Number(it?.qty) || 0))
    })).filter((it) => it.qty > 0);
  }
  const singleQty = Math.max(0, Math.floor(Number(body?.qty) || 0));
  if (singleQty <= 0) return [];
  return [
    {
      stock_id: null,
      variation: String(body?.variation || "").trim(),
      sku: "",
      qty: singleQty
    }
  ];
}
async function applyVariationStockDeltas(pid, deltas) {
  const nonZero = deltas.filter((d) => d.delta !== 0);
  if (nonZero.length === 0) return;
  const now = getCurrentDateTime();
  const totalDelta = nonZero.reduce((sum, d) => sum + d.delta, 0);
  for (const d of nonZero) {
    if (d.stock_id) {
      await db_default.query(
        "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `id` = ? AND `product_id` = ?",
        [d.delta, now, d.stock_id, pid]
      );
    } else if (d.variation && d.variation !== "Standard") {
      await db_default.query(
        "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?",
        [d.delta, now, pid, d.variation]
      );
    } else {
      await db_default.query(
        "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
        [d.delta, now, pid]
      );
    }
  }
  const [sumRows] = await db_default.query(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(`qty`), 0) AS total_qty FROM `product_stocks` WHERE `product_id` = ?",
    [pid]
  );
  const hasStockRows = Number(sumRows?.[0]?.cnt || 0) > 0;
  const syncedTotalQty = Number(sumRows?.[0]?.total_qty || 0);
  if (hasStockRows) {
    await db_default.query("UPDATE `products` SET `current_stock` = ?, `updated_at` = ? WHERE `id` = ?", [
      syncedTotalQty,
      now,
      pid
    ]);
  } else {
    await db_default.query("UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` + ?), `updated_at` = ? WHERE `id` = ?", [
      totalDelta,
      now,
      pid
    ]);
  }
}
router5.get("/", async (req, res) => {
  try {
    const db = getDb();
    const filterProductId = req.query.product_id ? Number(req.query.product_id) : null;
    const purchases = db.prepare(
      filterProductId ? "SELECT * FROM product_purchases WHERE product_id = ? ORDER BY purchase_date DESC, id DESC" : "SELECT * FROM product_purchases ORDER BY purchase_date DESC, id DESC"
    ).all(...filterProductId ? [filterProductId] : []);
    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);
    const summaryMap = /* @__PURE__ */ new Map();
    for (const p of purchases) {
      if (normalizeOrderStatus(p) === "cancelled") continue;
      const key = `${p.product_id}::${p.product_name}`;
      const existing = summaryMap.get(key);
      const effectiveCost = Number(p.final_per_product_cost || p.unit_cost) || 0;
      const effectiveTotal = Number(p.sub_total || p.total_cost) || 0;
      const isOrderedOnly = normalizeOrderStatus(p) === "ordered";
      if (existing) {
        existing.count += 1;
        existing.orderedCount += isOrderedOnly ? 1 : 0;
        existing.totalQty += Number(p.qty) || 0;
        existing.totalCost += effectiveTotal;
        if (p.purchase_date >= existing.lastDate) {
          existing.lastDate = p.purchase_date;
          existing.lastCost = effectiveCost;
          existing.lastFinalPrice = Number(p.final_price) || 0;
        }
      } else {
        summaryMap.set(key, {
          product_id: p.product_id,
          name: p.product_name,
          count: 1,
          orderedCount: isOrderedOnly ? 1 : 0,
          totalQty: Number(p.qty) || 0,
          totalCost: effectiveTotal,
          lastDate: p.purchase_date,
          lastCost: effectiveCost,
          lastFinalPrice: Number(p.final_price) || 0
        });
      }
    }
    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();
    const enrichedPurchases = purchases.map(
      (p) => enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );
    const enrichedSummary = Array.from(summaryMap.values()).map((s) => ({
      ...s,
      thumbnail_url: thumbByProductId.get(Number(s.product_id)) || null
    }));
    const pricingConfig = getPurchasePricingConfig(db);
    res.json({
      success: true,
      purchases: enrichedPurchases,
      summary: enrichedSummary,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.get("/orders", async (_req, res) => {
  try {
    const db = getDb();
    const poRows = db.prepare("SELECT * FROM purchase_orders ORDER BY purchase_date DESC, id DESC").all();
    const purchaseRows = db.prepare("SELECT * FROM product_purchases ORDER BY purchase_date DESC, id DESC").all();
    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);
    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();
    const enrichedItems = purchaseRows.map(
      (p) => enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );
    const itemsByPoId = /* @__PURE__ */ new Map();
    const standaloneItems = [];
    for (const item of enrichedItems) {
      if (item.po_id) {
        const pid = Number(item.po_id);
        if (!itemsByPoId.has(pid)) itemsByPoId.set(pid, []);
        itemsByPoId.get(pid).push(item);
      } else {
        standaloneItems.push(item);
      }
    }
    const buildPoEnvelope = (header, items, isLegacy = false) => {
      let orderedCount = 0;
      let receivedCount = 0;
      let cancelledCount = 0;
      let totalOrderedQty = 0;
      let totalReceivedQty = 0;
      let totalBill = 0;
      let totalPaid = 0;
      let totalRefunded = 0;
      let totalDue = 0;
      let totalRefundDue = 0;
      let totalLandedCost = 0;
      for (const it of items) {
        const st = normalizeOrderStatus(it);
        if (st === "cancelled") cancelledCount += 1;
        else if (st === "ordered") orderedCount += 1;
        else receivedCount += 1;
        if (st !== "cancelled") {
          totalOrderedQty += Number(it.ordered_qty || it.qty) || 0;
          totalReceivedQty += st === "received" ? Number(it.qty) || 0 : 0;
          totalBill += Number(it.supplier_bill) || 0;
          totalLandedCost += Number(it.sub_total || it.total_cost) || 0;
        }
        totalPaid += Number(it.paid_total) || 0;
        totalRefunded += Number(it.refunded_total) || 0;
        totalDue += Number(it.due_amount) || 0;
        totalRefundDue += Number(it.refund_due) || 0;
      }
      let derivedStatus = "ordered";
      if (items.length > 0 && cancelledCount === items.length) derivedStatus = "cancelled";
      else if (orderedCount === 0 && receivedCount > 0) derivedStatus = "received";
      else if (orderedCount > 0 && receivedCount > 0) derivedStatus = "partial";
      return {
        id: header.id,
        is_legacy: isLegacy,
        po_code: header.po_code || (items[0]?.order_code ? items[0].order_code : `PO-${Math.abs(Number(header.id))}`),
        supplier_name: header.supplier_name || items[0]?.supplier || "Direct Supplier",
        purchase_date: header.purchase_date || items[0]?.purchase_date || "",
        status: derivedStatus,
        note: header.note || "",
        item_count: items.length,
        ordered_count: orderedCount,
        received_count: receivedCount,
        cancelled_count: cancelledCount,
        total_ordered_qty: totalOrderedQty,
        total_received_qty: totalReceivedQty,
        total_bill: roundMoney(totalBill),
        total_paid: roundMoney(totalPaid),
        total_refunded: roundMoney(totalRefunded),
        total_due: roundMoney(totalDue),
        total_refund_due: roundMoney(totalRefundDue),
        total_landed_cost: roundMoney(totalLandedCost),
        items
      };
    };
    const orders = [];
    for (const po of poRows) {
      orders.push(buildPoEnvelope(po, itemsByPoId.get(Number(po.id)) || [], false));
    }
    for (const legacy of standaloneItems) {
      orders.push(
        buildPoEnvelope(
          {
            id: -Number(legacy.id),
            po_code: legacy.order_code || `#${legacy.id}`,
            supplier_name: legacy.supplier || "Direct Supplier",
            purchase_date: legacy.purchase_date,
            note: legacy.note || ""
          },
          [legacy],
          true
        )
      );
    }
    orders.sort((a, b) => {
      if (a.purchase_date !== b.purchase_date) return a.purchase_date < b.purchase_date ? 1 : -1;
      return Math.abs(b.id) - Math.abs(a.id);
    });
    const pricingConfig = getPurchasePricingConfig(db);
    res.json({
      success: true,
      orders,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.get("/by-product/:productId", async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    if (!productId) return res.status(400).json({ error: "Invalid product ID." });
    const db = getDb();
    const rows = db.prepare("SELECT * FROM product_purchases WHERE product_id = ? ORDER BY purchase_date DESC, id DESC").all(productId);
    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);
    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();
    const product = catalogProducts.find((c) => Number(c.id) === productId) || null;
    const history = rows.map(
      (p) => enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );
    const pricingConfig = getPurchasePricingConfig(db);
    res.json({
      success: true,
      product,
      history,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/orders", (req, res) => {
  try {
    const body = req.body || {};
    const poCode = String(body.po_code || body.order_code || "").trim();
    const supplier = String(body.supplier || body.supplier_name || "").trim() || "Direct Supplier";
    const dateStr = String(body.purchase_date || "").trim() || getLocalDateString();
    const note = String(body.note || "").trim();
    const rawProducts = Array.isArray(body.products) ? body.products : [];
    if (rawProducts.length === 0) {
      return res.status(400).json({ error: "Please check-mark at least one product for this Purchase Order." });
    }
    const db = getDb();
    const pricingConfig = getPurchasePricingConfig(db);
    const preparedLines = [];
    for (const prod of rawProducts) {
      const pid = Number(prod.product_id);
      const pname = String(prod.product_name || "").trim();
      const lineOrderCode = String(prod.order_code || "").trim();
      const varItems = normalizeItemsFromBody(prod);
      if (!pid || !pname) {
        return res.status(400).json({ error: "Every selected product must include a valid product ID and name." });
      }
      if (varItems.length === 0) {
        return res.status(400).json({ error: `Please enter quantity for at least one variation of "${pname}".` });
      }
      const totalQtyNum = varItems.reduce((sum, it) => sum + it.qty, 0);
      const calc = calculatePurchaseCosts({
        ratePerPcs: prod.rate_per_pcs ?? 0,
        qty: totalQtyNum,
        discountAmount: prod.discount_amount ?? 0,
        cnCourierCost: prod.cn_courier_cost ?? 0,
        weight: prod.weight ?? 0,
        shippingRate: prod.shipping_rate ?? 0,
        bdTransportTotal: prod.bd_transport_total !== void 0 ? prod.bd_transport_total : void 0,
        bdTransportPerPc: prod.bd_transport_per_pc ?? 0,
        packagingPerPc: prod.packaging_per_pc ?? 0,
        platformChargePerPc: prod.platform_charge_per_pc ?? 0,
        demurrageChargePerPc: prod.demurrage_charge_per_pc ?? 0,
        finalPrice: prod.final_price ?? 0,
        marketingPct: prod.marketing_pct ?? pricingConfig.marketing_cost_pct,
        profitMargin1Pct: prod.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
        profitMargin2Pct: prod.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct
      });
      preparedLines.push({
        productId: pid,
        productName: pname,
        orderCode: lineOrderCode,
        lineItems: varItems,
        calc,
        note: String(prod.note || "").trim(),
        supplierBillMode: prod.supplier_bill_mode === "product_only" ? "product_only" : "full_logistics",
        initialPaymentAmount: Math.max(0, roundMoney(Number(prod.initial_payment_amount) || 0))
      });
    }
    const poInfo = db.prepare(
      `INSERT INTO purchase_orders (po_code, supplier_name, purchase_date, status, note)
         VALUES (?, ?, ?, 'ordered', ?)`
    ).run(poCode, supplier, dateStr, note);
    const poId = Number(poInfo.lastInsertRowid);
    const effectivePoCode = poCode || `PO-${poId}`;
    if (!poCode) {
      db.prepare("UPDATE purchase_orders SET po_code = ? WHERE id = ?").run(effectivePoCode, poId);
    }
    const createdLineIds = [];
    const initPayMethod = String(body.initial_payment_method || "cash").trim() || "cash";
    const initPayDate = String(body.initial_payment_date || "").trim() || dateStr;
    const initPayNote = String(body.initial_payment_note || "Initial advance on PO").trim();
    for (const line of preparedLines) {
      const itemOrderCode = line.orderCode || effectivePoCode;
      const purchaseId = insertPurchaseLineItem(db, {
        poId,
        orderCode: itemOrderCode,
        productId: line.productId,
        productName: line.productName,
        supplier,
        dateStr,
        note: line.note || note,
        lineItems: line.lineItems,
        calc: line.calc,
        customBill: null,
        supplierBillMode: line.supplierBillMode,
        saveAsOrdered: true
      });
      createdLineIds.push(purchaseId);
      if (line.initialPaymentAmount > 0) {
        db.prepare(
          `INSERT INTO supplier_payments (
            supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
          ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
        ).run(
          supplier,
          poId,
          purchaseId,
          itemOrderCode,
          line.initialPaymentAmount,
          initPayMethod,
          initPayDate,
          initPayNote
        );
      }
    }
    const createdPo = db.prepare("SELECT * FROM purchase_orders WHERE id = ?").get(poId);
    res.json({
      success: true,
      po: createdPo,
      purchase_ids: createdLineIds
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/", async (req, res) => {
  try {
    const body = req.body || {};
    const pid = Number(body.product_id);
    const productName = String(body.product_name || "").trim();
    const orderCode = String(body.order_code || "").trim();
    const supplier = String(body.supplier || "").trim() || "Direct Supplier";
    const dateStr = String(body.purchase_date || "").trim() || getLocalDateString();
    const saveAsOrdered = body.save_as_ordered !== false && body.receive_immediately !== true;
    const syncMysqlStock = !saveAsOrdered && body.sync_mysql_stock !== false;
    const note = String(body.note || "").trim();
    if (!pid || !productName) {
      return res.status(400).json({ error: "Product selection is required." });
    }
    const lineItems = normalizeItemsFromBody(body);
    if (lineItems.length === 0) {
      return res.status(400).json({ error: "Please enter quantity for at least one variation." });
    }
    const db = getDb();
    const pricingConfig = getPurchasePricingConfig(db);
    const totalQtyNum = lineItems.reduce((sum, it) => sum + it.qty, 0);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? body.unit_cost ?? 0,
      qty: totalQtyNum,
      discountAmount: body.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? 0,
      weight: body.weight ?? 0,
      shippingRate: body.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total !== void 0 ? body.bd_transport_total : void 0,
      bdTransportPerPc: body.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? 0,
      marketingPct: body.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: body.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: body.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct
    });
    if (syncMysqlStock) {
      await applyVariationStockDeltas(
        pid,
        lineItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: it.qty }))
      );
    }
    const poInfo = db.prepare(
      `INSERT INTO purchase_orders (po_code, supplier_name, purchase_date, status, note)
         VALUES (?, ?, ?, ?, ?)`
    ).run(orderCode, supplier, dateStr, saveAsOrdered ? "ordered" : "received", note);
    const poId = Number(poInfo.lastInsertRowid);
    const effectiveOrderCode = orderCode || `PO-${poId}`;
    if (!orderCode) {
      db.prepare("UPDATE purchase_orders SET po_code = ? WHERE id = ?").run(effectiveOrderCode, poId);
    }
    const customBill = body.supplier_bill_amount !== void 0 && body.supplier_bill_amount !== null && body.supplier_bill_amount !== "" ? Math.max(0, roundMoney(Number(body.supplier_bill_amount))) : null;
    const purchaseId = insertPurchaseLineItem(db, {
      poId,
      orderCode: effectiveOrderCode,
      productId: pid,
      productName,
      supplier,
      dateStr,
      note,
      lineItems,
      calc,
      customBill,
      supplierBillMode: body.supplier_bill_mode === "product_only" ? "product_only" : "full_logistics",
      saveAsOrdered: saveAsOrdered || !syncMysqlStock
    });
    const initPayAmt = roundMoney(Number(body.initial_payment_amount) || 0);
    if (initPayAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
      ).run(
        supplier,
        poId,
        purchaseId,
        effectiveOrderCode,
        initPayAmt,
        String(body.initial_payment_method || "cash").trim() || "cash",
        String(body.initial_payment_date || "").trim() || dateStr,
        String(body.initial_payment_note || "Payment recorded at purchase").trim()
      );
    }
    const created = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(purchaseId);
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ?").all(purchaseId);
    res.json({
      success: true,
      po_id: poId,
      purchase: {
        ...created,
        ...computePurchasePaymentSummary(created, payRows),
        items: lineItems,
        ordered_items: lineItems,
        is_latest: true
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.put("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) {
      return res.status(404).json({ error: "Purchase record not found." });
    }
    if (String(existing.status || "active").toLowerCase() === "cancelled") {
      return res.status(400).json({ error: "Cancelled purchase cannot be edited." });
    }
    const latest = db.prepare(
      "SELECT id FROM product_purchases WHERE product_id = ? AND COALESCE(status, 'active') != 'cancelled' ORDER BY purchase_date DESC, id DESC LIMIT 1"
    ).get(existing.product_id);
    if (!latest || Number(latest.id) !== id) {
      return res.status(403).json({
        error: "Only the last active purchase for this product can be edited. Older purchase history is locked."
      });
    }
    const body = req.body || {};
    const orderCode = String(body.order_code ?? existing.order_code ?? "").trim();
    const supplier = String(body.supplier ?? existing.supplier ?? "").trim() || "Direct Supplier";
    const dateStr = String(body.purchase_date ?? existing.purchase_date ?? "").trim() || getLocalDateString();
    const note = String(body.note ?? existing.note ?? "").trim();
    const newItems = normalizeItemsFromBody(body);
    if (newItems.length === 0) {
      return res.status(400).json({ error: "Please enter quantity for at least one variation." });
    }
    const pricingConfig = getPurchasePricingConfig(db);
    const oldItems = parsePurchaseItems(existing);
    const totalQtyNum = newItems.reduce((sum, it) => sum + it.qty, 0);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? body.unit_cost ?? existing.rate_per_pcs ?? 0,
      qty: totalQtyNum,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total !== void 0 ? body.bd_transport_total : body.bd_transport_per_pc !== void 0 ? void 0 : existing.bd_transport_total,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: body.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: body.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: body.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct
    });
    if (Boolean(existing.synced_to_mysql)) {
      await applyVariationStockDeltas(Number(existing.product_id), buildVariationDeltaList(oldItems, newItems));
    }
    const adjCountRow = db.prepare("SELECT COUNT(*) AS cnt FROM purchase_qty_adjustments WHERE purchase_id = ?").get(id);
    const hasPriorAdj = Number(adjCountRow?.cnt || 0) > 0;
    const newItemsJson = JSON.stringify(newItems);
    const variationSummary = formatVariationSummary(newItems);
    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode,
        variationSummary,
        itemsJson: newItemsJson,
        supplier,
        dateStr,
        note,
        orderedQty: hasPriorAdj ? void 0 : calc.qty,
        orderedItemsJson: hasPriorAdj ? void 0 : newItemsJson,
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? "full_logistics"
      },
      calc
    );
    if (String(existing.supplier || "").trim() !== supplier) {
      db.prepare("UPDATE supplier_payments SET supplier_name = ? WHERE purchase_id = ?").run(supplier, id);
    }
    const updated = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    res.json({
      success: true,
      purchase: { ...updated, items: newItems, is_latest: true }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/:id/receive", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) return res.status(404).json({ error: "Purchase record not found." });
    const currentStatus = normalizeOrderStatus(existing);
    if (currentStatus === "cancelled") {
      return res.status(400).json({ error: "Cannot receive a cancelled purchase item." });
    }
    if (currentStatus === "received" && Boolean(existing.synced_to_mysql)) {
      return res.status(400).json({ error: "This item is already received. Use Adjust Qty instead." });
    }
    const body = req.body || {};
    const receivedItems = Array.isArray(body.items) && body.items.length > 0 ? normalizeItemsFromBody(body) : parsePurchaseItems(existing);
    if (receivedItems.length === 0) {
      return res.status(400).json({
        error: "Received quantity must be greater than 0. Use Cancel if this product did not arrive."
      });
    }
    const orderedQty = Number(existing.ordered_qty) > 0 ? Number(existing.ordered_qty) : Number(existing.qty) || 0;
    const orderedItems = parseItemsJsonField(
      existing.ordered_items_json || existing.items_json,
      orderedQty,
      existing.variation
    );
    const newQty = receivedItems.reduce((sum, it) => sum + it.qty, 0);
    const reason = String(body.reason || "").trim();
    const pricingConfig = getPurchasePricingConfig(db);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? existing.rate_per_pcs ?? existing.unit_cost ?? 0,
      qty: newQty,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total ?? existing.bd_transport_total ?? 0,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: existing.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: existing.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: existing.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct
    });
    const syncStock = body.sync_mysql_stock !== false;
    if (syncStock) {
      await applyVariationStockDeltas(
        Number(existing.product_id),
        receivedItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: it.qty }))
      );
    }
    const newItemsJson = JSON.stringify(receivedItems);
    const variationSummary = formatVariationSummary(receivedItems);
    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode: String(existing.order_code || ""),
        variationSummary,
        itemsJson: newItemsJson,
        supplier: String(existing.supplier || "Direct Supplier"),
        dateStr: String(existing.purchase_date || getLocalDateString()),
        note: String(existing.note || ""),
        qtyAdjustmentNote: reason || existing.qty_adjustment_note || "",
        orderedQty,
        orderedItemsJson: JSON.stringify(orderedItems),
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? "full_logistics"
      },
      calc
    );
    db.prepare(
      `UPDATE product_purchases
       SET order_status = 'received',
           synced_to_mysql = ?,
           received_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(syncStock ? 1 : 0, id);
    if (newQty !== orderedQty) {
      db.prepare(
        `INSERT INTO purchase_qty_adjustments (
          purchase_id, previous_qty, new_qty, delta_qty,
          previous_items_json, new_items_json, previous_total, new_total,
          stock_synced, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        orderedQty,
        newQty,
        newQty - orderedQty,
        JSON.stringify(orderedItems),
        newItemsJson,
        roundMoney(Number(existing.sub_total || existing.total_cost) || 0),
        calc.subTotal,
        syncStock ? 1 : 0,
        reason || (newQty < orderedQty ? "Short quantity received on arrival" : "Extra quantity received on arrival")
      );
    }
    const supplierRefundAmt = roundMoney(Number(body.supplier_refund_amount) || 0);
    if (supplierRefundAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || "Direct Supplier"),
        existing.po_id || null,
        id,
        String(existing.order_code || ""),
        supplierRefundAmt,
        String(body.refund_method || "cash").trim() || "cash",
        String(body.refund_date || "").trim() || getLocalDateString(),
        String(body.refund_note || reason || `Short qty adjustment (${newQty - orderedQty} pcs)`).trim()
      );
    }
    syncParentPoStatus(db, existing.po_id);
    const updated = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ?").all(id);
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows),
        items: receivedItems
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/:id/adjust-qty", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) return res.status(404).json({ error: "Purchase record not found." });
    if (normalizeOrderStatus(existing) === "cancelled") {
      return res.status(400).json({ error: "Cannot adjust quantity on a cancelled purchase." });
    }
    const body = req.body || {};
    const newItems = normalizeItemsFromBody(body);
    if (newItems.length === 0) {
      return res.status(400).json({
        error: "Quantity must be greater than 0. Use Cancel Product if this item was cancelled."
      });
    }
    const oldItems = parsePurchaseItems(existing);
    const oldQty = Number(existing.qty) || 0;
    const newQty = newItems.reduce((sum, it) => sum + it.qty, 0);
    const deltaQty = newQty - oldQty;
    const reason = String(body.reason || "").trim();
    const pricingConfig = getPurchasePricingConfig(db);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? existing.rate_per_pcs ?? existing.unit_cost ?? 0,
      qty: newQty,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total ?? existing.bd_transport_total ?? 0,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: existing.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: existing.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: existing.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct
    });
    const syncStock = Boolean(existing.synced_to_mysql) && body.sync_mysql_stock !== false;
    if (syncStock) {
      await applyVariationStockDeltas(Number(existing.product_id), buildVariationDeltaList(oldItems, newItems));
    }
    const preservedOrderedQty = Number(existing.ordered_qty) > 0 ? Number(existing.ordered_qty) : oldQty;
    const preservedOrderedItemsJson = existing.ordered_items_json && existing.ordered_items_json !== "[]" ? existing.ordered_items_json : JSON.stringify(oldItems);
    const newItemsJson = JSON.stringify(newItems);
    const variationSummary = formatVariationSummary(newItems);
    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode: String(existing.order_code || ""),
        variationSummary,
        itemsJson: newItemsJson,
        supplier: String(existing.supplier || "Direct Supplier"),
        dateStr: String(existing.purchase_date || getLocalDateString()),
        note: String(existing.note || ""),
        qtyAdjustmentNote: reason || existing.qty_adjustment_note || "",
        orderedQty: preservedOrderedQty,
        orderedItemsJson: preservedOrderedItemsJson,
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? "full_logistics"
      },
      calc
    );
    db.prepare(
      `INSERT INTO purchase_qty_adjustments (
        purchase_id, previous_qty, new_qty, delta_qty,
        previous_items_json, new_items_json, previous_total, new_total,
        stock_synced, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      oldQty,
      newQty,
      deltaQty,
      JSON.stringify(oldItems),
      newItemsJson,
      roundMoney(Number(existing.sub_total || existing.total_cost) || 0),
      calc.subTotal,
      syncStock ? 1 : 0,
      reason
    );
    const supplierRefundAmt = roundMoney(Number(body.supplier_refund_amount) || 0);
    if (supplierRefundAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || "Direct Supplier"),
        existing.po_id || null,
        id,
        String(existing.order_code || ""),
        supplierRefundAmt,
        String(body.refund_method || "cash").trim() || "cash",
        String(body.refund_date || "").trim() || getLocalDateString(),
        String(body.refund_note || reason || `Short qty adjustment (${deltaQty} pcs)`).trim()
      );
    }
    const updated = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ?").all(id);
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows),
        items: newItems
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/:id/cancel", async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) return res.status(404).json({ error: "Purchase record not found." });
    if (normalizeOrderStatus(existing) === "cancelled") {
      return res.status(400).json({ error: "Purchase item is already cancelled." });
    }
    const body = req.body || {};
    const cancelReason = String(body.cancel_reason || body.reason || "").trim();
    const reverseMysqlStock = Boolean(existing.synced_to_mysql) && body.reverse_mysql_stock !== false;
    const oldItems = parsePurchaseItems(existing);
    if (reverseMysqlStock && oldItems.length > 0) {
      await applyVariationStockDeltas(
        Number(existing.product_id),
        oldItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: -it.qty }))
      );
    }
    const refundAmount = Math.max(0, roundMoney(Number(body.refund_amount) || 0));
    const refundMethod = String(body.refund_method || "cash").trim() || "cash";
    const refundDate = String(body.refund_date || "").trim() || getLocalDateString();
    const refundNote = String(body.refund_note || cancelReason || "Payment returned on purchase cancel").trim();
    db.prepare(
      `UPDATE product_purchases
       SET status = 'cancelled',
           order_status = 'cancelled',
           cancelled_at = CURRENT_TIMESTAMP,
           cancel_reason = ?,
           refund_amount = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(cancelReason, refundAmount, id);
    if (refundAmount > 0) {
      const existingPayRows = db.prepare("SELECT amount FROM supplier_payments WHERE purchase_id = ? AND entry_type = 'payment'").all(id);
      const priorPaid = existingPayRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      if (priorPaid <= 0 && Boolean(body.record_prior_payment_if_unpaid)) {
        db.prepare(
          `INSERT INTO supplier_payments (
            supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
          ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
        ).run(
          String(existing.supplier || "Direct Supplier"),
          existing.po_id || null,
          id,
          String(existing.order_code || ""),
          refundAmount,
          refundMethod,
          String(existing.purchase_date || refundDate),
          "Original payment logged on cancel"
        );
      }
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || "Direct Supplier"),
        existing.po_id || null,
        id,
        String(existing.order_code || ""),
        refundAmount,
        refundMethod,
        refundDate,
        refundNote
      );
    }
    syncParentPoStatus(db, existing.po_id);
    const updated = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ?").all(id);
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.put("/:id/bill", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) return res.status(404).json({ error: "Purchase record not found." });
    const rawBill = req.body?.supplier_bill_amount;
    const billVal = rawBill === null || rawBill === void 0 || rawBill === "" ? null : Math.max(0, roundMoney(Number(rawBill)));
    db.prepare("UPDATE product_purchases SET supplier_bill_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(
      billVal,
      id
    );
    const updated = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ?").all(id);
    res.json({
      success: true,
      ...computePurchasePaymentSummary(updated, payRows)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/:id/payments", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid purchase ID." });
    const db = getDb();
    const existing = db.prepare("SELECT * FROM product_purchases WHERE id = ?").get(id);
    if (!existing) return res.status(404).json({ error: "Purchase record not found." });
    const body = req.body || {};
    const entryType = String(body.entry_type || "payment").toLowerCase() === "refund" ? "refund" : "payment";
    const amount = roundMoney(Number(body.amount) || 0);
    if (amount <= 0) {
      return res.status(400).json({ error: "Amount must be greater than zero." });
    }
    const paymentMethod = String(body.payment_method || "cash").trim() || "cash";
    const paymentDate = String(body.payment_date || "").trim() || getLocalDateString();
    const note = String(body.note || "").trim();
    db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(existing.supplier || "Direct Supplier"),
      existing.po_id || null,
      id,
      String(existing.order_code || ""),
      entryType,
      amount,
      paymentMethod,
      paymentDate,
      note
    );
    const payRows = db.prepare("SELECT * FROM supplier_payments WHERE purchase_id = ? ORDER BY payment_date DESC, id DESC").all(id);
    res.json({
      success: true,
      ...computePurchasePaymentSummary(existing, payRows),
      payments: payRows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.post("/payments/batch", (req, res) => {
  try {
    const body = req.body || {};
    const entryType = String(body.entry_type || "payment").toLowerCase() === "refund" ? "refund" : "payment";
    const paymentMethod = String(body.payment_method || "cash").trim() || "cash";
    const paymentDate = String(body.payment_date || "").trim() || getLocalDateString();
    const note = String(body.note || "").trim();
    const allocations = Array.isArray(body.allocations) ? body.allocations : [];
    const validAllocs = allocations.map((a) => ({
      purchase_id: Number(a?.purchase_id || 0),
      amount: roundMoney(Number(a?.amount) || 0)
    })).filter((a) => a.purchase_id > 0 && a.amount > 0);
    if (validAllocs.length === 0) {
      return res.status(400).json({ error: "Please check-mark at least one product with amount > 0." });
    }
    const db = getDb();
    const insertStmt = db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const createdIds = [];
    for (const alloc of validAllocs) {
      const pur = db.prepare("SELECT po_id, order_code, supplier, product_name FROM product_purchases WHERE id = ?").get(alloc.purchase_id);
      if (!pur) continue;
      const info = insertStmt.run(
        String(pur.supplier || "Direct Supplier").trim(),
        pur.po_id ? Number(pur.po_id) : null,
        alloc.purchase_id,
        String(pur.order_code || ""),
        entryType,
        alloc.amount,
        paymentMethod,
        paymentDate,
        note || `${entryType === "refund" ? "Refund" : "Payment"} for ${pur.product_name}`
      );
      createdIds.push(Number(info.lastInsertRowid));
    }
    res.json({ success: true, count: createdIds.length, payment_ids: createdIds });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.delete("/payments/:paymentId", (req, res) => {
  try {
    const paymentId = Number(req.params.paymentId);
    if (!paymentId) return res.status(400).json({ error: "Invalid payment ID." });
    const db = getDb();
    db.prepare("DELETE FROM supplier_payments WHERE id = ?").run(paymentId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router5.delete("/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare("SELECT po_id FROM product_purchases WHERE id = ?").get(id);
    db.prepare("DELETE FROM purchase_qty_adjustments WHERE purchase_id = ?").run(id);
    db.prepare("DELETE FROM supplier_payments WHERE purchase_id = ?").run(id);
    db.prepare("DELETE FROM product_purchases WHERE id = ?").run(id);
    if (existing?.po_id) {
      const rem = db.prepare("SELECT COUNT(*) AS cnt FROM product_purchases WHERE po_id = ?").get(existing.po_id);
      if (Number(rem?.cnt || 0) === 0) {
        db.prepare("DELETE FROM purchase_orders WHERE id = ?").run(existing.po_id);
      } else {
        syncParentPoStatus(db, existing.po_id);
      }
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
var purchases_default = router5;

// src/server/api/suppliers.ts
var import_express6 = __toESM(require("express"), 1);
var router6 = import_express6.default.Router();
function roundMoney2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
router6.get("/", (_req, res) => {
  try {
    const db = getDb();
    const suppliers = db.prepare("SELECT * FROM suppliers ORDER BY LOWER(name) ASC, id DESC").all();
    const purchaseStats = db.prepare(
      `SELECT LOWER(TRIM(supplier)) AS sup_key,
                SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN 1 ELSE 0 END) AS purchase_count,
                SUM(CASE WHEN COALESCE(status, 'active') = 'cancelled' OR COALESCE(order_status, 'received') = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN qty ELSE 0 END), 0) AS total_qty,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN COALESCE(NULLIF(sub_total, 0), total_cost) ELSE 0 END), 0) AS total_spent,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN
                  COALESCE(
                    supplier_bill_amount,
                    CASE
                      WHEN LOWER(COALESCE(supplier_bill_mode, 'full_logistics')) = 'product_only'
                        THEN MAX(0, product_price_total - COALESCE(discount_amount, 0)) + cn_courier_cost
                      ELSE MAX(0, product_price_total - COALESCE(discount_amount, 0)) + cn_courier_cost + shipping_cost_total + bd_transport_total
                    END
                  )
                ELSE 0 END), 0) AS active_bill_total,
                MAX(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN purchase_date ELSE NULL END) AS last_purchase_date
         FROM product_purchases
         WHERE TRIM(supplier) != ''
         GROUP BY LOWER(TRIM(supplier))`
    ).all();
    const paymentStats = db.prepare(
      `SELECT LOWER(TRIM(supplier_name)) AS sup_key,
                COALESCE(SUM(CASE WHEN COALESCE(entry_type, 'payment') != 'refund' THEN amount ELSE 0 END), 0) AS total_paid,
                COALESCE(SUM(CASE WHEN COALESCE(entry_type, 'payment') = 'refund' THEN amount ELSE 0 END), 0) AS total_refunded
         FROM supplier_payments
         WHERE TRIM(supplier_name) != ''
         GROUP BY LOWER(TRIM(supplier_name))`
    ).all();
    const statsMap = /* @__PURE__ */ new Map();
    for (const row of purchaseStats) {
      statsMap.set(String(row.sup_key || ""), row);
    }
    const payMap = /* @__PURE__ */ new Map();
    for (const row of paymentStats) {
      payMap.set(String(row.sup_key || ""), row);
    }
    const enriched = suppliers.map((s) => {
      const key = String(s.name || "").trim().toLowerCase();
      const st = statsMap.get(key);
      const pm = payMap.get(key);
      const activeBillTotal = roundMoney2(Number(st?.active_bill_total || 0));
      const totalPaid = roundMoney2(Number(pm?.total_paid || 0));
      const totalRefunded = roundMoney2(Number(pm?.total_refunded || 0));
      const netPaid = roundMoney2(totalPaid - totalRefunded);
      const balanceDue = roundMoney2(activeBillTotal - netPaid);
      return {
        ...s,
        purchase_count: Number(st?.purchase_count || 0),
        cancelled_count: Number(st?.cancelled_count || 0),
        total_qty: Number(st?.total_qty || 0),
        total_spent: roundMoney2(Number(st?.total_spent || 0)),
        active_bill_total: activeBillTotal,
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue,
        last_purchase_date: st?.last_purchase_date || ""
      };
    });
    res.json({ success: true, suppliers: enriched });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.get("/:id/ledger", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid supplier ID." });
    const db = getDb();
    const supplier = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
    if (!supplier) return res.status(404).json({ error: "Supplier not found." });
    const key = String(supplier.name || "").trim();
    const purchases = db.prepare(
      `SELECT * FROM product_purchases
         WHERE LOWER(TRIM(supplier)) = LOWER(?)
         ORDER BY purchase_date DESC, id DESC`
    ).all(key);
    const purchaseIds = purchases.map((p) => Number(p.id));
    let payments = [];
    if (purchaseIds.length > 0) {
      const placeholders = purchaseIds.map(() => "?").join(", ");
      payments = db.prepare(
        `SELECT * FROM supplier_payments
           WHERE LOWER(TRIM(supplier_name)) = LOWER(?) OR purchase_id IN (${placeholders})
           ORDER BY payment_date DESC, id DESC`
      ).all(key, ...purchaseIds);
    } else {
      payments = db.prepare(
        `SELECT * FROM supplier_payments
           WHERE LOWER(TRIM(supplier_name)) = LOWER(?)
           ORDER BY payment_date DESC, id DESC`
      ).all(key);
    }
    const payByPurchase = /* @__PURE__ */ new Map();
    let totalPaid = 0;
    let totalRefunded = 0;
    for (const pm of payments) {
      const amt = Math.max(0, Number(pm.amount) || 0);
      const isRefund = String(pm.entry_type || "payment").toLowerCase() === "refund";
      if (isRefund) totalRefunded += amt;
      else totalPaid += amt;
      if (pm.purchase_id) {
        const pid = Number(pm.purchase_id);
        const cur = payByPurchase.get(pid) || { paid: 0, refunded: 0 };
        if (isRefund) cur.refunded += amt;
        else cur.paid += amt;
        payByPurchase.set(pid, cur);
      }
    }
    let activeBillTotal = 0;
    let activeLandedTotal = 0;
    const enrichedPurchases = purchases.map((p) => {
      const status = String(p.status || "active").toLowerCase() === "cancelled" ? "cancelled" : "active";
      const defaultBill = computeDefaultSupplierBill(p);
      const hasCustom = p.supplier_bill_amount !== null && p.supplier_bill_amount !== void 0 && p.supplier_bill_amount !== "";
      const bill = hasCustom ? Math.max(0, roundMoney2(Number(p.supplier_bill_amount))) : defaultBill;
      const pm = payByPurchase.get(Number(p.id)) || { paid: 0, refunded: 0 };
      const netPaidOnBatch = roundMoney2(pm.paid - pm.refunded);
      if (status !== "cancelled") {
        activeBillTotal += bill;
        activeLandedTotal += Number(p.sub_total || p.total_cost) || 0;
      }
      const orderStatus = String(p.status || "active").toLowerCase() === "cancelled" || String(p.order_status || "received").toLowerCase() === "cancelled" ? "cancelled" : String(p.order_status || "received").toLowerCase() === "ordered" ? "ordered" : "received";
      return {
        ...p,
        status,
        order_status: orderStatus,
        ordered_qty: Number(p.ordered_qty) > 0 ? Number(p.ordered_qty) : Number(p.qty) || 0,
        supplier_bill: bill,
        paid_total: roundMoney2(pm.paid),
        refunded_total: roundMoney2(pm.refunded),
        net_paid: netPaidOnBatch,
        due_amount: status === "cancelled" ? 0 : Math.max(0, roundMoney2(bill - netPaidOnBatch)),
        refund_due: status === "cancelled" ? Math.max(0, netPaidOnBatch) : Math.max(0, roundMoney2(netPaidOnBatch - bill))
      };
    });
    totalPaid = roundMoney2(totalPaid);
    totalRefunded = roundMoney2(totalRefunded);
    activeBillTotal = roundMoney2(activeBillTotal);
    const netPaid = roundMoney2(totalPaid - totalRefunded);
    const balanceDue = roundMoney2(activeBillTotal - netPaid);
    res.json({
      success: true,
      supplier,
      summary: {
        active_bill_total: activeBillTotal,
        active_landed_total: roundMoney2(activeLandedTotal),
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue
      },
      purchases: enrichedPurchases,
      payments
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.post("/:id/payments", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid supplier ID." });
    const db = getDb();
    const supplier = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
    if (!supplier) return res.status(404).json({ error: "Supplier not found." });
    const body = req.body || {};
    const amount = roundMoney2(Number(body.amount) || 0);
    if (amount <= 0) return res.status(400).json({ error: "Amount must be greater than zero." });
    const entryType = String(body.entry_type || "payment").toLowerCase() === "refund" ? "refund" : "payment";
    const paymentMethod = String(body.payment_method || "cash").trim() || "cash";
    const paymentDate = String(body.payment_date || "").trim() || getLocalDateString();
    const note = String(body.note || "").trim();
    const purchaseId = body.purchase_id ? Number(body.purchase_id) : null;
    let orderCode = "";
    let poId = null;
    if (purchaseId) {
      const pur = db.prepare("SELECT po_id, order_code FROM product_purchases WHERE id = ?").get(purchaseId);
      orderCode = String(pur?.order_code || "");
      poId = pur?.po_id ? Number(pur.po_id) : null;
    }
    const info = db.prepare(
      `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(supplier.name || "").trim(),
      poId,
      purchaseId,
      orderCode,
      entryType,
      amount,
      paymentMethod,
      paymentDate,
      note
    );
    const created = db.prepare("SELECT * FROM supplier_payments WHERE id = ?").get(info.lastInsertRowid);
    res.json({ success: true, payment: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.post("/:id/payments/batch", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid supplier ID." });
    const db = getDb();
    const supplier = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
    if (!supplier) return res.status(404).json({ error: "Supplier not found." });
    const body = req.body || {};
    const entryType = String(body.entry_type || "payment").toLowerCase() === "refund" ? "refund" : "payment";
    const paymentMethod = String(body.payment_method || "cash").trim() || "cash";
    const paymentDate = String(body.payment_date || "").trim() || getLocalDateString();
    const note = String(body.note || "").trim();
    const allocations = Array.isArray(body.allocations) ? body.allocations : [];
    const validAllocs = allocations.map((a) => ({
      purchase_id: Number(a?.purchase_id || 0),
      amount: roundMoney2(Number(a?.amount) || 0)
    })).filter((a) => a.purchase_id > 0 && a.amount > 0);
    if (validAllocs.length === 0) {
      return res.status(400).json({ error: "Please check-mark at least one product with amount > 0." });
    }
    const insertStmt = db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const createdIds = [];
    for (const alloc of validAllocs) {
      const pur = db.prepare("SELECT po_id, order_code, product_name FROM product_purchases WHERE id = ?").get(alloc.purchase_id);
      if (!pur) continue;
      const lineNote = note || `${entryType === "refund" ? "Refund" : "Payment"} for ${pur.product_name}`;
      const info = insertStmt.run(
        String(supplier.name || "").trim(),
        pur.po_id ? Number(pur.po_id) : null,
        alloc.purchase_id,
        String(pur.order_code || ""),
        entryType,
        alloc.amount,
        paymentMethod,
        paymentDate,
        lineNote
      );
      createdIds.push(Number(info.lastInsertRowid));
    }
    res.json({ success: true, count: createdIds.length, payment_ids: createdIds });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.delete("/payments/:paymentId", (req, res) => {
  try {
    const paymentId = Number(req.params.paymentId);
    if (!paymentId) return res.status(400).json({ error: "Invalid payment ID." });
    const db = getDb();
    db.prepare("DELETE FROM supplier_payments WHERE id = ?").run(paymentId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.post("/", (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const address = String(body.address || "").trim();
    const market = String(body.market || "").trim();
    const note = String(body.note || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Supplier name is required." });
    }
    const db = getDb();
    const existing = db.prepare("SELECT id FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(?)").get(name);
    if (existing) {
      return res.status(409).json({ error: `Supplier "${name}" already exists.` });
    }
    const info = db.prepare(
      `INSERT INTO suppliers (name, phone, email, address, market, note)
         VALUES (?, ?, ?, ?, ?, ?)`
    ).run(name, phone, email, address, market, note);
    const created = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(info.lastInsertRowid);
    res.json({ success: true, supplier: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.put("/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const name = String(body.name || "").trim();
    const phone = String(body.phone || "").trim();
    const email = String(body.email || "").trim();
    const address = String(body.address || "").trim();
    const market = String(body.market || "").trim();
    const note = String(body.note || "").trim();
    if (!id) return res.status(400).json({ error: "Invalid supplier ID." });
    if (!name) return res.status(400).json({ error: "Supplier name is required." });
    const db = getDb();
    const current = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
    if (!current) return res.status(404).json({ error: "Supplier not found." });
    const duplicate = db.prepare("SELECT id FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?").get(name, id);
    if (duplicate) {
      return res.status(409).json({ error: `Another supplier named "${name}" already exists.` });
    }
    db.prepare(
      `UPDATE suppliers
       SET name = ?, phone = ?, email = ?, address = ?, market = ?, note = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(name, phone, email, address, market, note, id);
    if (String(current.name || "").trim() !== name) {
      const prevName = String(current.name || "").trim();
      db.prepare("UPDATE product_purchases SET supplier = ? WHERE LOWER(TRIM(supplier)) = LOWER(?)").run(
        name,
        prevName
      );
      db.prepare("UPDATE supplier_payments SET supplier_name = ? WHERE LOWER(TRIM(supplier_name)) = LOWER(?)").run(
        name,
        prevName
      );
    }
    const updated = db.prepare("SELECT * FROM suppliers WHERE id = ?").get(id);
    res.json({ success: true, supplier: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router6.delete("/:id", (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid supplier ID." });
    const db = getDb();
    db.prepare("DELETE FROM suppliers WHERE id = ?").run(id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
var suppliers_default = router6;

// src/server/api/accounts.ts
var import_express7 = __toESM(require("express"), 1);
var router7 = import_express7.default.Router();
function isWithinPeriod(dateVal, period, start, end) {
  if (!dateVal || period === "all") return true;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return true;
  const now = /* @__PURE__ */ new Date();
  if (period === "custom") {
    if (start && d < parseLocalDateInput(start, false)) return false;
    if (end && d > parseLocalDateInput(end, true)) return false;
    return true;
  }
  if (period === "daily") {
    return d.toDateString() === now.toDateString();
  }
  const days = period === "weekly" ? 7 : 30;
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - days);
  return d >= cutoff;
}
router7.get("/pnl", async (req, res) => {
  try {
    const period = String(req.query.period || "monthly");
    const start = req.query.start ? String(req.query.start) : void 0;
    const end = req.query.end ? String(req.query.end) : void 0;
    const db = getDb();
    const feeDefaults = getCourierFeeDefaults(db);
    const defaultPkg = feeDefaults.packaging_cost;
    const orderExpenseRows = db.prepare("SELECT * FROM order_expenses").all();
    const expenseByOrderId = new Map(orderExpenseRows.map((r) => [String(r.order_id), r]));
    const purchaseRows = db.prepare(
      "SELECT product_id, unit_cost FROM product_purchases WHERE COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' ORDER BY purchase_date DESC, id DESC"
    ).all();
    const latestPurchaseCost = /* @__PURE__ */ new Map();
    for (const p of purchaseRows) {
      if (!latestPurchaseCost.has(p.product_id) && Number(p.unit_cost) > 0) {
        latestPurchaseCost.set(p.product_id, Number(p.unit_cost));
      }
    }
    const [orders] = await db_default.query(
      "SELECT id, code, shipping_address, shipping_method, delivery_status, pathao_consignment_id, steadfast_consignment_id, pathao_status, steadfast_status, pathao_delivery_fee, grand_total, created_at FROM `orders` ORDER BY id DESC"
    );
    const [detailRows] = await db_default.query(
      `SELECT od.order_id, od.product_id, od.quantity, p.purchase_price
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id`
    );
    const cogsByOrderId = /* @__PURE__ */ new Map();
    for (const d of detailRows) {
      const unitPurchase = Number(d.purchase_price) > 0 ? Number(d.purchase_price) : latestPurchaseCost.get(d.product_id) || 0;
      const lineCogs = unitPurchase * (Number(d.quantity) || 0);
      cogsByOrderId.set(d.order_id, (cogsByOrderId.get(d.order_id) || 0) + lineCogs);
    }
    const filteredOrders = orders.filter((o) => isWithinPeriod(o.created_at, period, start, end));
    let grossSales = 0;
    let deliveredCount = 0;
    let totalCogs = 0;
    let deliveredCourierFees = 0;
    let deliveredCodCommission = 0;
    let totalCourierFees = 0;
    let totalCodCommission = 0;
    let totalPackagingCost = 0;
    let totalCustomerReturnFeeCollected = 0;
    let returnCourierNetLoss = 0;
    let returnLossTotal = 0;
    const returnedOrders = [];
    const deliveredOrders = [];
    for (const o of filteredOrders) {
      const savedExp = expenseByOrderId.get(String(o.id));
      const orderCogs = cogsByOrderId.get(o.id) || 0;
      const fin = calculateOrderFinance({
        order: o,
        savedExp,
        defaults: feeDefaults,
        cogs: orderCogs
      });
      const info = parseShippingJson(o.shipping_address);
      if (fin.outcome === "delivered") {
        deliveredCount += 1;
        grossSales += fin.grand_total;
        totalCogs += fin.cogs;
        deliveredCourierFees += fin.delivery_fee + fin.return_fee + fin.other_cost;
        deliveredCodCommission += fin.cod_commission;
        totalCourierFees += fin.delivery_fee + fin.return_fee + fin.other_cost;
        totalCodCommission += fin.cod_commission;
        totalPackagingCost += fin.packaging_cost;
        deliveredOrders.push({
          id: o.id,
          code: o.code,
          customer_name: info.name || "Unknown",
          customer_phone: info.phone || "Unknown",
          provider: fin.provider,
          status: o.pathao_status || o.steadfast_status || o.delivery_status,
          grand_total: fin.grand_total,
          delivery_fee: fin.delivery_fee,
          cod_commission: fin.cod_commission,
          cod_commission_manual: fin.cod_commission_manual,
          net_payout: fin.net_payout,
          cogs: fin.cogs,
          packaging_cost: fin.packaging_cost,
          other_cost: fin.other_cost,
          net_profit: fin.net_profit,
          is_manual_saved: fin.is_manual_saved
        });
      } else if (fin.outcome === "returned") {
        totalCourierFees += fin.courier_net_loss + fin.other_cost;
        totalCodCommission += fin.cod_commission;
        totalPackagingCost += fin.packaging_cost;
        totalCustomerReturnFeeCollected += fin.customer_paid_delivery_fee;
        returnCourierNetLoss += fin.courier_net_loss;
        returnLossTotal += fin.total_return_loss;
        returnedOrders.push({
          id: o.id,
          code: o.code,
          customer_name: info.name || "Unknown",
          customer_phone: info.phone || "Unknown",
          provider: fin.provider,
          status: o.pathao_status || o.steadfast_status || o.delivery_status,
          grand_total: fin.grand_total,
          delivery_fee: fin.delivery_fee,
          return_fee: fin.return_fee,
          cod_commission: fin.cod_commission,
          cod_commission_manual: fin.cod_commission_manual,
          courier_fee: fin.total_courier_charge,
          customer_paid_delivery_fee: fin.customer_paid_delivery_fee,
          courier_net_loss: fin.courier_net_loss,
          packaging_cost: fin.packaging_cost,
          other_cost: fin.other_cost,
          total_loss: fin.total_return_loss,
          is_manual_saved: fin.is_manual_saved
        });
      }
    }
    const allOperatingExpenses = db.prepare("SELECT * FROM operating_expenses ORDER BY expense_date DESC, id DESC").all();
    const filteredOperating = allOperatingExpenses.filter((e) => isWithinPeriod(e.expense_date, period, start, end));
    const operatingExpenseTotal = filteredOperating.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const netProfit = Math.round(
      (grossSales - totalCogs - deliveredCourierFees - deliveredCodCommission - returnCourierNetLoss - totalPackagingCost - operatingExpenseTotal) * 100
    ) / 100;
    res.json({
      success: true,
      period,
      default_packaging_cost: defaultPkg,
      fee_defaults: feeDefaults,
      summary: {
        total_orders: filteredOrders.length,
        delivered_count: deliveredCount,
        returned_count: returnedOrders.length,
        gross_sales: Math.round(grossSales * 100) / 100,
        total_cogs: Math.round(totalCogs * 100) / 100,
        delivered_courier_fees: Math.round(deliveredCourierFees * 100) / 100,
        delivered_cod_commission: Math.round(deliveredCodCommission * 100) / 100,
        total_courier_fees: Math.round(totalCourierFees * 100) / 100,
        total_cod_commission: Math.round(totalCodCommission * 100) / 100,
        total_packaging_cost: Math.round(totalPackagingCost * 100) / 100,
        customer_return_fee_collected: Math.round(totalCustomerReturnFeeCollected * 100) / 100,
        return_courier_net_loss: Math.round(returnCourierNetLoss * 100) / 100,
        return_loss_total: Math.round(returnLossTotal * 100) / 100,
        operating_expense_total: Math.round(operatingExpenseTotal * 100) / 100,
        net_profit: netProfit
      },
      delivered_orders: deliveredOrders.slice(0, 100),
      returned_orders: returnedOrders.slice(0, 100),
      operating_expenses: filteredOperating
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router7.get("/expenses", (req, res) => {
  try {
    const db = getDb();
    const expenses = db.prepare("SELECT * FROM operating_expenses ORDER BY expense_date DESC, id DESC").all();
    res.json({ success: true, expenses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router7.post("/expenses", (req, res) => {
  try {
    const { expense_date, category, description, amount } = req.body;
    if (!description || !amount) {
      return res.status(400).json({ error: "Description and amount are required." });
    }
    const db = getDb();
    const info = db.prepare("INSERT INTO operating_expenses (expense_date, category, description, amount) VALUES (?, ?, ?, ?)").run(
      expense_date || getLocalDateString(),
      String(category || "Other"),
      String(description),
      Number(amount) || 0
    );
    const created = db.prepare("SELECT * FROM operating_expenses WHERE id = ?").get(info.lastInsertRowid);
    res.json({ success: true, expense: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router7.delete("/expenses/:id", (req, res) => {
  try {
    const db = getDb();
    db.prepare("DELETE FROM operating_expenses WHERE id = ?").run(Number(req.params.id));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
var accounts_default = router7;

// src/server/api/customers.ts
var import_express8 = __toESM(require("express"), 1);
var router8 = import_express8.default.Router();
function formatBdMobileForSms(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.startsWith("8801") && digits.length === 13) return digits;
  if (digits.startsWith("01") && digits.length === 11) return `88${digits}`;
  if (digits.startsWith("1") && digits.length === 10) return `880${digits}`;
  return digits;
}
async function sendSingleShakherhatSms(mobileNumber, message) {
  const smsCfg = getSmsGatewayCredentials();
  if (!smsCfg.apiKey) {
    throw new Error("Missing SMS_API_KEY in .env.");
  }
  const endpoint = smsCfg.baseUrl.endsWith("/sms/sendSms") ? smsCfg.baseUrl : `${smsCfg.baseUrl}/sms/sendSms`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15e3);
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "X-API-KEY": smsCfg.apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        MobileNumber: formatBdMobileForSms(mobileNumber),
        Message: message
      }),
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error(`SMS Gateway timed out after 15s (${endpoint} did not respond).`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json();
  if (!response.ok || data?.success === false) {
    throw new Error(data?.message || `HTTP ${response.status}`);
  }
  return data;
}
router8.get("/directory", async (req, res) => {
  try {
    const segment = String(req.query.segment || "all");
    const q = String(req.query.q || "").trim().toLowerCase();
    const [orders] = await db_default.query(
      "SELECT id, user_id, shipping_address, delivery_status, pathao_status, steadfast_status, grand_total, created_at FROM `orders` ORDER BY created_at DESC"
    );
    const map = /* @__PURE__ */ new Map();
    for (const o of orders) {
      const info = parseShippingJson(o.shipping_address);
      const phone = normalizePhone(info.phone);
      if (!phone || phone.toLowerCase() === "unknown") continue;
      const ds = String(o.delivery_status || "").toLowerCase();
      const ps = String(o.pathao_status || "").toLowerCase();
      const ss = String(o.steadfast_status || "").toLowerCase();
      const isDelivered = ds === "delivered" || ps === "delivered" || ss === "delivered";
      const isCancelled = ["cancel", "cancelled"].includes(ds) || ["return", "returned", "paid return"].includes(ps) || ["return", "returned", "cancelled"].includes(ss);
      const createdDate = o.created_at ? new Date(o.created_at) : null;
      const orderDate = createdDate && !Number.isNaN(createdDate.getTime()) ? getLocalDateString(createdDate) : "";
      const existing = map.get(phone);
      if (existing) {
        existing.totalOrders += 1;
        if (isDelivered) {
          existing.deliveredOrders += 1;
          existing.totalSpent += Number(o.grand_total) || 0;
        }
        if (isCancelled) existing.cancelledOrders += 1;
        if (orderDate > existing.lastOrderDate) existing.lastOrderDate = orderDate;
      } else {
        map.set(phone, {
          phone,
          name: info.name || "Customer",
          address: info.address || "N/A",
          city: info.city || "N/A",
          totalOrders: 1,
          deliveredOrders: isDelivered ? 1 : 0,
          cancelledOrders: isCancelled ? 1 : 0,
          totalSpent: isDelivered ? Number(o.grand_total) || 0 : 0,
          lastOrderDate: orderDate
        });
      }
    }
    let customers = Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
    if (segment === "delivered") customers = customers.filter((c) => c.deliveredOrders > 0);
    else if (segment === "repeat") customers = customers.filter((c) => c.totalOrders >= 2);
    else if (segment === "cancelled") customers = customers.filter((c) => c.cancelledOrders > 0);
    if (q) {
      customers = customers.filter(
        (c) => c.phone.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q)
      );
    }
    const db = getDb();
    const campaigns = db.prepare("SELECT id, title, segment, recipient_count, status, created_at FROM sms_campaigns ORDER BY id DESC LIMIT 15").all();
    res.json({ success: true, customers, campaigns });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router8.post("/send-sms", async (req, res) => {
  try {
    const { mobile_number, message } = req.body;
    if (!mobile_number || !message) {
      return res.status(400).json({ error: "mobile_number and message are required." });
    }
    const result = await sendSingleShakherhatSms(String(mobile_number), String(message));
    const db = getDb();
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "SEND_SMS",
      "SUCCESS",
      `To ${formatBdMobileForSms(mobile_number)} | Tracking: ${result?.data?.tracking_id || "OK"} | Cost: ${result?.data?.cost ?? 0} BDT`
    );
    res.json({ success: true, result });
  } catch (err) {
    const db = getDb();
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "SEND_SMS",
      "ERROR",
      err.message
    );
    res.status(500).json({ error: err.message });
  }
});
router8.post("/campaigns", async (req, res) => {
  try {
    const { title = "Offer Campaign", segment = "delivered", message_template, recipients } = req.body;
    if (!message_template || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: "Message template and at least one recipient are required." });
    }
    const smsCfg = getSmsGatewayCredentials();
    const db = getDb();
    let status = "saved";
    let sentCount = 0;
    let failedCount = 0;
    let totalCost = 0;
    let remainingBalance = null;
    const errors = [];
    if (smsCfg.apiKey && smsCfg.baseUrl) {
      for (const r of recipients) {
        const personalizedMsg = String(message_template).replace(/\{name\}/gi, r.name || "Customer");
        try {
          const result = await sendSingleShakherhatSms(r.phone, personalizedMsg);
          sentCount += 1;
          totalCost += Number(result?.data?.cost ?? result?.billing?.charged_amount ?? 0);
          if (result?.data?.remaining_balance !== void 0) {
            remainingBalance = Number(result.data.remaining_balance);
          } else if (result?.billing?.remaining_balance !== void 0) {
            remainingBalance = Number(result.billing.remaining_balance);
          }
        } catch (err) {
          failedCount += 1;
          if (errors.length < 5) errors.push(`${r.phone}: ${err.message}`);
        }
      }
      status = sentCount > 0 ? failedCount > 0 ? "partial" : "sent" : "failed";
      db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
        "SEND_SMS_CAMPAIGN",
        sentCount > 0 ? "SUCCESS" : "ERROR",
        `Campaign "${title}": ${sentCount} sent, ${failedCount} failed, Cost: ${totalCost.toFixed(2)} BDT${remainingBalance !== null ? `, Balance: ${remainingBalance.toFixed(2)} BDT` : ""}`
      );
    }
    const info = db.prepare(
      `INSERT INTO sms_campaigns (title, segment, message_template, recipient_count, recipients_json, status)
         VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      String(title),
      String(segment),
      String(message_template),
      recipients.length,
      JSON.stringify(recipients.slice(0, 500)),
      status
    );
    const created = db.prepare("SELECT * FROM sms_campaigns WHERE id = ?").get(info.lastInsertRowid);
    res.json({
      success: true,
      campaign: created,
      dispatch: {
        sent_count: sentCount,
        failed_count: failedCount,
        total_cost: Number(totalCost.toFixed(2)),
        remaining_balance: remainingBalance,
        errors
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
var customers_default = router8;

// src/server/api/steadfast.ts
var import_express9 = __toESM(require("express"), 1);
var router9 = import_express9.default.Router();
function requireSteadfastCreds() {
  const sf = getSteadfastCredentials();
  if (!sf.apiKey || !sf.secretKey) {
    const err = new Error("Missing STEADFAST_API_KEY or STEADFAST_SECRET_KEY.");
    err.statusCode = 400;
    throw err;
  }
  return sf;
}
function steadfastHeaders(sf) {
  return {
    "Api-Key": sf.apiKey,
    "Secret-Key": sf.secretKey,
    "Content-Type": "application/json"
  };
}
function formatSteadfastApiError(status, data, fallback) {
  if (status === 429) {
    return "Steadfast rate limit or temporary 429 lockout active. Please wait before retrying.";
  }
  if (status === 401 || data?.status === 401) {
    return "Steadfast API authentication failed (401). Please verify API Key and Secret Key.";
  }
  if (data?.errors && typeof data.errors === "object") {
    const msgs = Object.values(data.errors).flat().map((v) => String(v || "").trim()).filter(Boolean);
    if (msgs.length > 0) return msgs.join(" ");
  }
  return String(data?.message || fallback);
}
function readSteadfastExtra() {
  const db = getDb();
  const row = db.prepare("SELECT extra_json FROM courier_configs WHERE provider = 'steadfast'").get();
  if (row?.extra_json) {
    try {
      const parsed = JSON.parse(row.extra_json);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
    }
  }
  return {};
}
function writeSteadfastExtra(patch) {
  const db = getDb();
  const current = readSteadfastExtra();
  const merged = { ...current, ...patch };
  db.prepare(`
    INSERT INTO courier_configs (provider, api_key, secret_key, base_url, default_packaging_cost, sender_id, extra_json, updated_at)
    VALUES ('steadfast', '', '', 'https://portal.packzy.com/api/v1', 0, '', ?, CURRENT_TIMESTAMP)
    ON CONFLICT(provider) DO UPDATE SET
      extra_json = excluded.extra_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(JSON.stringify(merged));
  return merged;
}
router9.get("/ping", async (_req, res) => {
  try {
    const sf = getSteadfastCredentials();
    const response = await fetch(`${sf.baseUrl}/ping`, { method: "GET" });
    const data = await response.json();
    if (!response.ok || data?.status !== 200) {
      try {
        getDb().prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run("PING_STEADFAST_API", "ERROR", data?.message || `HTTP ${response.status}`);
      } catch {
      }
      return res.status(response.status || 502).json({ error: data?.message || "Steadfast ping failed", data });
    }
    try {
      getDb().prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run("PING_STEADFAST_API", "SUCCESS", JSON.stringify(data));
    } catch {
    }
    res.json({
      success: true,
      ping: data,
      local_server_time: (/* @__PURE__ */ new Date()).toISOString()
    });
  } catch (err) {
    res.status(502).json({ error: err.message || "Cannot reach Steadfast API server." });
  }
});
router9.get("/pipeline", async (_req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const headers = steadfastHeaders(sf);
    const [statesRes, balRes] = await Promise.all([
      fetch(`${sf.baseUrl}/parcel_states`, { method: "GET", headers }),
      fetch(`${sf.baseUrl}/get_balance`, { method: "GET", headers })
    ]);
    const statesData = await statesRes.json();
    const balData = await balRes.json();
    if (!statesRes.ok || statesData?.status !== 200) {
      return res.status(statesRes.status || 500).json({
        error: formatSteadfastApiError(statesRes.status, statesData, "Failed to fetch Steadfast parcel states.")
      });
    }
    res.json({
      success: true,
      states: statesData.states || {},
      current_balance: balRes.ok && balData?.status === 200 ? Number(balData.current_balance ?? 0) : null
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});
router9.get("/pipeline/:state", async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const state = String(req.params.state || "").trim();
    const allowed = ["in_review", "delivery_processing", "cod_processing", "return_requests"];
    if (!allowed.includes(state)) {
      return res.status(400).json({ error: `Invalid state. Must be one of: ${allowed.join(", ")}` });
    }
    const sort = req.query.sort === "asc" ? "asc" : "desc";
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page) || 20));
    const page = Math.max(1, Number(req.query.page) || 1);
    const response = await fetch(
      `${sf.baseUrl}/parcel_states/${encodeURIComponent(state)}?sort=${sort}&per_page=${perPage}&page=${page}`,
      { method: "GET", headers: steadfastHeaders(sf) }
    );
    const data = await response.json();
    if (!response.ok || data?.status !== 200) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, `Failed to load ${state} parcels.`)
      });
    }
    res.json({
      success: true,
      state: data.state || state,
      data: Array.isArray(data.data) ? data.data : [],
      meta: data.meta || {}
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});
router9.get("/stats", async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const params = new URLSearchParams();
    if (req.query.from) params.set("from", String(req.query.from));
    if (req.query.to) params.set("to", String(req.query.to));
    const qs = params.toString();
    const response = await fetch(`${sf.baseUrl}/stats${qs ? `?${qs}` : ""}`, {
      method: "GET",
      headers: steadfastHeaders(sf)
    });
    const data = await response.json();
    if (!response.ok || data?.status !== 200) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, "Failed to fetch Steadfast stats.")
      });
    }
    res.json({ success: true, stats: data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});
router9.get("/police-stations", async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const forceRefresh = req.query.refresh === "1";
    const extra = readSteadfastExtra();
    const cachedAt = Number(extra.police_stations_cached_at || 0);
    const cacheFresh = !forceRefresh && Array.isArray(extra.police_stations) && Date.now() - cachedAt < 7 * 24 * 60 * 60 * 1e3;
    if (cacheFresh) {
      return res.json({ success: true, cached: true, police_stations: extra.police_stations });
    }
    const response = await fetch(`${sf.baseUrl}/police_stations`, {
      method: "GET",
      headers: steadfastHeaders(sf)
    });
    const data = await response.json();
    const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.police_stations) ? data.police_stations : [];
    if (!response.ok) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, "Failed to load police stations.")
      });
    }
    writeSteadfastExtra({
      police_stations: list,
      police_stations_cached_at: Date.now()
    });
    res.json({ success: true, cached: false, police_stations: list });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});
router9.get("/pickup-config", (_req, res) => {
  const extra = readSteadfastExtra();
  res.json({
    success: true,
    pickup: extra.pickup_config || {
      address_id: "",
      police_station_id: "",
      address: "",
      contact_number: ""
    }
  });
});
router9.post("/pickup-request", async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const addressId = Number(req.body.address_id);
    const policeStationId = Number(req.body.police_station_id);
    const address = String(req.body.address || "").trim().slice(0, 255);
    const contactNumber = String(req.body.contact_number || "").replace(/\D/g, "").slice(0, 11);
    const estimQty = req.body.estim_qty !== void 0 && req.body.estim_qty !== "" ? Math.max(1, Number(req.body.estim_qty) || 1) : void 0;
    const note = req.body.note ? String(req.body.note).trim().slice(0, 500) : void 0;
    if (!addressId || !policeStationId || !address || !/^01[3-9]\d{8}$/.test(contactNumber)) {
      return res.status(400).json({
        error: "Provide valid Address ID, Police Station, Address, and 11-digit contact number (013\u2013019)."
      });
    }
    writeSteadfastExtra({
      pickup_config: {
        address_id: String(addressId),
        police_station_id: String(policeStationId),
        address,
        contact_number: contactNumber
      }
    });
    const payload = {
      address_id: addressId,
      police_station_id: policeStationId,
      address,
      contact_number: contactNumber
    };
    if (estimQty !== void 0) payload.estim_qty = estimQty;
    if (note) payload.note = note;
    const response = await fetch(`${sf.baseUrl}/create_pickup_request`, {
      method: "POST",
      headers: steadfastHeaders(sf),
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    const db = getDb();
    if (response.status === 409 || data?.code === "PICKUP_REQUEST_EXISTS") {
      db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
        "STEADFAST_PICKUP_REQUEST",
        "SUCCESS",
        data?.message || "Pickup request already pending for this address."
      );
      return res.json({
        success: true,
        already_exists: true,
        message: data?.message || "A pickup request is already pending for this address.",
        data: data?.data || null
      });
    }
    if (!response.ok) {
      const msg = formatSteadfastApiError(response.status, data, "Failed to create pickup request.");
      db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
        "STEADFAST_PICKUP_REQUEST",
        "ERROR",
        msg
      );
      return res.status(response.status || 400).json({ error: msg });
    }
    db.prepare("INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)").run(
      "STEADFAST_PICKUP_REQUEST",
      "SUCCESS",
      `Pickup Request #${data?.data?.id || ""} (${estimQty ?? "-"} parcels)`
    );
    res.json({
      success: true,
      message: data?.message || "Pickup request created successfully.",
      data: data?.data || null
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});
var steadfast_default = router9;

// server.ts
async function startServer() {
  const app = (0, import_express10.default)();
  const PORT = process.env.PORT || 3e3;
  app.set("trust proxy", 1);
  app.use(import_express10.default.json({ limit: "5mb" }));
  app.use((0, import_cookie_parser.default)());
  try {
    initSqliteDb();
    console.log("SQLite initialized successfully.");
  } catch (error) {
    console.error("Failed to initialize SQLite:", error);
  }
  app.use("/api/orders", orders_default);
  app.use("/api/settings", settings_default);
  app.use("/api/auth", auth_default);
  app.use("/api/pos", pos_default);
  app.use("/api/purchases", purchases_default);
  app.use("/api/suppliers", suppliers_default);
  app.use("/api/accounts", accounts_default);
  app.use("/api/customers", customers_default);
  app.use("/api/steadfast", steadfast_default);
  app.get("/api/health", (req, res) => {
    res.json({
      status: "ok",
      sqlite: getSqliteDiagnostics(),
      mysql: getMysqlDiagnostics()
    });
  });
  const appRoot = resolveAppRoot();
  const currentDir = typeof __dirname !== "undefined" ? __dirname : appRoot;
  const distCandidates = [
    import_path3.default.join(appRoot, "dist"),
    import_path3.default.join(process.cwd(), "dist"),
    currentDir,
    import_path3.default.join(currentDir, "dist")
  ];
  const distPath = distCandidates.find((dir) => import_fs5.default.existsSync(import_path3.default.join(dir, "index.html"))) || import_path3.default.join(appRoot, "dist");
  const isProduction = process.env.NODE_ENV === "production" || import_fs5.default.existsSync(import_path3.default.join(distPath, "index.html"));
  if (isProduction) {
    app.use(import_express10.default.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(import_path3.default.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, () => {
    console.log(`Server is running on ${PORT}`);
    void initDb();
  });
}
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Promise Rejection:", reason);
});
startServer();
//# sourceMappingURL=server.cjs.map
