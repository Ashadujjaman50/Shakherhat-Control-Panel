import fs from 'fs';
import { createRequire } from 'node:module';
import path from 'path';
import { resolveAppFile, resolveAppRoot } from './utils/appPaths.js';

const dbPath = resolveAppFile('management_logs.sqlite');
const dynamicRequire: NodeRequire =
  typeof require === 'function'
    ? require
    : createRequire(path.resolve(resolveAppRoot(), 'package.json'));

let dbInstance: any = null;
const sqliteState: {
  driver: 'better-sqlite3' | 'node:sqlite' | 'none';
  dbPath: string;
  betterSqliteError: string | null;
  nodeSqliteError: string | null;
  initialized: boolean;
} = {
  driver: 'none',
  dbPath,
  betterSqliteError: null,
  nodeSqliteError: null,
  initialized: false,
};

function sanitizeSqlParams(params: any[]): any[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

function wrapNodeSqlite(syncDb: any) {
  return {
    exec(sql: string) {
      return syncDb.exec(sql);
    },
    prepare(sql: string) {
      const stmt = syncDb.prepare(sql);
      return {
        run(...params: any[]) {
          const info = stmt.run(...sanitizeSqlParams(params));
          return {
            changes: Number(info?.changes ?? 0),
            lastInsertRowid: Number(info?.lastInsertRowid ?? 0),
          };
        },
        get(...params: any[]) {
          const row = stmt.get(...sanitizeSqlParams(params));
          return row ? { ...row } : undefined;
        },
        all(...params: any[]) {
          const rows = stmt.all(...sanitizeSqlParams(params)) || [];
          return rows.map((r: any) => ({ ...r }));
        },
      };
    },
    close() {
      syncDb.close();
    },
  };
}

export function getDb() {
  if (dbInstance) {
    return dbInstance;
  }

  const tryNodeSqlite = () => {
    try {
      const nodeSqlite = dynamicRequire('node:sqlite');
      if (nodeSqlite && typeof nodeSqlite.DatabaseSync === 'function') {
        const syncDb = new nodeSqlite.DatabaseSync(dbPath);
        syncDb.exec('PRAGMA busy_timeout = 5000;');
        syncDb.prepare('SELECT 1').get();
        dbInstance = wrapNodeSqlite(syncDb);
        sqliteState.driver = 'node:sqlite';
        sqliteState.nodeSqliteError = null;
        return dbInstance;
      }
      sqliteState.nodeSqliteError = 'node:sqlite DatabaseSync is not available on this Node version.';
    } catch (err: any) {
      sqliteState.nodeSqliteError = err?.message || String(err);
      console.error('Failed to open SQLite with node:sqlite:', sqliteState.nodeSqliteError);
    }
    return null;
  };

  const tryBetterSqlite = () => {
    try {
      const BetterSqlite3 = dynamicRequire('better-sqlite3');
      const candidate = new BetterSqlite3(dbPath);
      candidate.exec('PRAGMA busy_timeout = 5000;');
      candidate.prepare('SELECT 1').get();
      dbInstance = candidate;
      sqliteState.driver = 'better-sqlite3';
      sqliteState.betterSqliteError = null;
      return dbInstance;
    } catch (err: any) {
      sqliteState.betterSqliteError = err?.message || String(err);
      console.warn('better-sqlite3 unavailable, trying built-in node:sqlite:', sqliteState.betterSqliteError);
    }
    return null;
  };

  // On Linux hosts (e.g. CloudLinux/cPanel with Node 22+), prefer built-in node:sqlite to avoid GLIBC addon failures
  const opened =
    process.platform === 'linux'
      ? tryNodeSqlite() || tryBetterSqlite()
      : tryBetterSqlite() || tryNodeSqlite();

  if (opened) {
    return opened;
  }

  throw new Error(
    `SQLite unavailable (better-sqlite3: ${sqliteState.betterSqliteError || 'n/a'}; node:sqlite: ${sqliteState.nodeSqliteError || 'n/a'})`
  );
}

/** Returns safe non-secret diagnostics for /api/health to verify live SQLite driver and data. */
export function getSqliteDiagnostics() {
  const exists = fs.existsSync(dbPath);
  const sizeBytes = exists ? fs.statSync(dbPath).size : 0;
  let logsCount: number | null = null;
  let suppliersCount: number | null = null;
  let queryError: string | null = null;

  try {
    const db = getDb();
    const logsRow = db.prepare('SELECT COUNT(*) as c FROM pathao_api_logs').get() as any;
    const supRow = db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as any;
    logsCount = Number(logsRow?.c ?? 0);
    suppliersCount = Number(supRow?.c ?? 0);
  } catch (err: any) {
    queryError = err?.message || String(err);
  }

  return {
    ok: queryError === null && sqliteState.driver !== 'none',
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
    queryError,
  };
}

export function initSqliteDb() {
  try {
    const db = getDb();
    if (!db || typeof db.exec !== 'function') return;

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
      'primary_color', 'secondary_color', 'sidebar_color', 'header_color',
      'background_color', 'surface_color', 'card_border_color', 'sidebar_border_color',
      'header_border_color', 'text_color', 'success_color', 'warning_color',
      'danger_color', 'info_color',
    ];
    for (const col of allThemeCols) {
      try {
        db.exec(`ALTER TABLE theme_settings ADD COLUMN ${col} TEXT`);
      } catch {
        // Column already exists
      }
    }

    const orderExpenseCols = [
      'cod_commission REAL DEFAULT 0',
      'cod_commission_manual INTEGER DEFAULT 0',
      'customer_paid_delivery_fee REAL DEFAULT 0',
      'is_manual INTEGER DEFAULT 0',
      "pathao_store_id TEXT DEFAULT ''",
    ];
    for (const colDef of orderExpenseCols) {
      try {
        db.exec(`ALTER TABLE order_expenses ADD COLUMN ${colDef}`);
      } catch {
        // Column already exists
      }
    }

    const appCourierFeeCols = [
      'default_steadfast_delivery_fee REAL NOT NULL DEFAULT 115',
      'default_pathao_delivery_fee REAL NOT NULL DEFAULT 110',
      'default_pathao_return_fee REAL NOT NULL DEFAULT 60',
      'default_steadfast_return_fee REAL NOT NULL DEFAULT 0',
      'default_cod_commission_pct REAL NOT NULL DEFAULT 1',
    ];
    for (const colDef of appCourierFeeCols) {
      try {
        db.exec(`ALTER TABLE app_settings ADD COLUMN ${colDef}`);
      } catch {
        // Column already exists
      }
    }

    try {
      db.exec(`ALTER TABLE pathao_api_logs ADD COLUMN is_read INTEGER DEFAULT 0`);
    } catch {
      // Column already exists
    }

    const purchaseAlterCols: [string, string][] = [
      ['order_code', "TEXT DEFAULT ''"],
      ['items_json', "TEXT DEFAULT '[]'"],
      ['rate_per_pcs', 'REAL NOT NULL DEFAULT 0'],
      ['product_price_total', 'REAL NOT NULL DEFAULT 0'],
      ['cn_courier_cost', 'REAL NOT NULL DEFAULT 0'],
      ['weight', 'REAL NOT NULL DEFAULT 0'],
      ['shipping_rate', 'REAL NOT NULL DEFAULT 0'],
      ['shipping_cost_total', 'REAL NOT NULL DEFAULT 0'],
      ['shipping_cost_per_product', 'REAL NOT NULL DEFAULT 0'],
      ['bd_transport_per_pc', 'REAL NOT NULL DEFAULT 0'],
      ['bd_transport_total', 'REAL NOT NULL DEFAULT 0'],
      ['packaging_per_pc', 'REAL NOT NULL DEFAULT 0'],
      ['packaging_total', 'REAL NOT NULL DEFAULT 0'],
      ['platform_charge_per_pc', 'REAL NOT NULL DEFAULT 0'],
      ['demurrage_charge_per_pc', 'REAL NOT NULL DEFAULT 0'],
      ['marketing_cost_per_product', 'REAL NOT NULL DEFAULT 0'],
      ['marketing_total', 'REAL NOT NULL DEFAULT 0'],
      ['sub_total', 'REAL NOT NULL DEFAULT 0'],
      ['final_per_product_cost', 'REAL NOT NULL DEFAULT 0'],
      ['profit_margin_25', 'REAL NOT NULL DEFAULT 0'],
      ['profit_margin_28', 'REAL NOT NULL DEFAULT 0'],
      ['marketing_pct', 'REAL NOT NULL DEFAULT 25'],
      ['profit_margin_1_pct', 'REAL NOT NULL DEFAULT 25'],
      ['profit_margin_2_pct', 'REAL NOT NULL DEFAULT 28'],
      ['final_price', 'REAL NOT NULL DEFAULT 0'],
      ['po_id', 'INTEGER'],
      ['ordered_qty', 'INTEGER NOT NULL DEFAULT 0'],
      ['ordered_items_json', "TEXT DEFAULT '[]'"],
      ['supplier_bill_amount', 'REAL'],
      ['discount_amount', 'REAL NOT NULL DEFAULT 0'],
      ['supplier_bill_mode', "TEXT NOT NULL DEFAULT 'full_logistics'"],
      ['status', "TEXT NOT NULL DEFAULT 'active'"],
      ['order_status', "TEXT NOT NULL DEFAULT 'received'"],
      ['received_at', 'DATETIME'],
      ['qty_adjustment_note', "TEXT DEFAULT ''"],
      ['cancelled_at', 'DATETIME'],
      ['cancel_reason', "TEXT DEFAULT ''"],
      ['refund_amount', 'REAL NOT NULL DEFAULT 0'],
      ['updated_at', 'DATETIME'],
    ];
    for (const [col, def] of purchaseAlterCols) {
      try {
        db.exec(`ALTER TABLE product_purchases ADD COLUMN ${col} ${def}`);
      } catch {
        // Column already exists
      }
    }

    try {
      db.exec('ALTER TABLE supplier_payments ADD COLUMN po_id INTEGER');
    } catch {
      // Column already exists
    }

    // Backfill ordered_qty, ordered_items_json, and order_status for pre-existing purchase batches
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
      // Non-fatal backfill notice
    }

    const appSettingsAlterCols: [string, string][] = [
      ['marketing_cost_pct', 'REAL NOT NULL DEFAULT 25'],
      ['profit_margin_1_pct', 'REAL NOT NULL DEFAULT 25'],
      ['profit_margin_2_pct', 'REAL NOT NULL DEFAULT 28'],
      ['updated_at', 'DATETIME'],
    ];
    for (const [col, def] of appSettingsAlterCols) {
      try {
        db.exec(`ALTER TABLE app_settings ADD COLUMN ${col} ${def}`);
      } catch {
        // Column already exists
      }
    }

    const exchangeAlterCols: [string, string][] = [
      ['extra_payable', 'REAL NOT NULL DEFAULT 0'],
      ['extra_collected', 'REAL NOT NULL DEFAULT 0'],
      ['extra_payment_method', "TEXT DEFAULT ''"],
      ['extra_collected_at', 'DATETIME'],
      ['payment_status_snapshot', "TEXT DEFAULT ''"],
    ];
    for (const [col, def] of exchangeAlterCols) {
      try {
        db.exec(`ALTER TABLE order_exchanges ADD COLUMN ${col} ${def}`);
      } catch {
        // Column already exists
      }
    }

    const count = db.prepare('SELECT COUNT(*) as count FROM pathao_credentials').get();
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

    const settingsCount = db.prepare('SELECT COUNT(*) as count FROM app_settings').get();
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
      // Upgrade untouched legacy plum dark theme row to the Slate dark palette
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

    // Seed courier_configs rows if missing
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
    console.error('SQLite initialization notice:', e);
  }
}

export interface PurchasePricingConfig {
  marketing_cost_pct: number;
  profit_margin_1_pct: number;
  profit_margin_2_pct: number;
}

export const DEFAULT_PURCHASE_PRICING: PurchasePricingConfig = {
  marketing_cost_pct: 25,
  profit_margin_1_pct: 25,
  profit_margin_2_pct: 28,
};

function sanitizePct(val: any, fallback: number): number {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : fallback;
}

/** Reads purchase marketing & margin percentage settings from SQLite app_settings. */
export function getPurchasePricingConfig(dbInstance?: any): PurchasePricingConfig {
  const db = dbInstance || getDb();
  const row = db
    .prepare('SELECT marketing_cost_pct, profit_margin_1_pct, profit_margin_2_pct FROM app_settings WHERE id = 1')
    .get() as any;
  if (!row) return { ...DEFAULT_PURCHASE_PRICING };
  return {
    marketing_cost_pct: sanitizePct(row.marketing_cost_pct, DEFAULT_PURCHASE_PRICING.marketing_cost_pct),
    profit_margin_1_pct: sanitizePct(row.profit_margin_1_pct, DEFAULT_PURCHASE_PRICING.profit_margin_1_pct),
    profit_margin_2_pct: sanitizePct(row.profit_margin_2_pct, DEFAULT_PURCHASE_PRICING.profit_margin_2_pct),
  };
}

export function getCourierFeeDefaults(dbInstance?: any) {
  const db = dbInstance || getDb();
  const appRow = db
    .prepare(
      `SELECT default_steadfast_delivery_fee, default_pathao_delivery_fee, default_pathao_return_fee,
              default_steadfast_return_fee, default_cod_commission_pct
       FROM app_settings WHERE id = 1`
    )
    .get() as any;
  const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get() as any;
  return {
    steadfast_delivery_fee: sanitizePct(appRow?.default_steadfast_delivery_fee, 115),
    pathao_delivery_fee: sanitizePct(appRow?.default_pathao_delivery_fee, 110),
    pathao_return_fee: sanitizePct(appRow?.default_pathao_return_fee, 60),
    steadfast_return_fee: sanitizePct(appRow?.default_steadfast_return_fee, 0),
    cod_commission_pct: sanitizePct(appRow?.default_cod_commission_pct, 1),
    packaging_cost: sanitizePct(def?.default_packaging_cost, 0),
  };
}
