import Database from 'better-sqlite3';
import path from 'path';

const dbPath = path.resolve(process.cwd(), 'management_logs.sqlite');

let dbInstance: any = null;

export function getDb() {
  if (!dbInstance) {
    try {
      dbInstance = new Database(dbPath);
    } catch (err) {
      console.error('Failed to load better-sqlite3 database:', err);
      return {
        prepare: () => ({
          run: () => ({ changes: 0, lastInsertRowid: 0 }),
          get: () => null,
          all: () => [],
        }),
        exec: () => {},
      };
    }
  }
  return dbInstance;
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
        default_packaging_cost REAL DEFAULT 15,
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

      CREATE TABLE IF NOT EXISTS order_expenses (
        order_id TEXT PRIMARY KEY,
        courier_provider TEXT,
        delivery_fee REAL DEFAULT 0,
        return_fee REAL DEFAULT 0,
        packaging_cost REAL DEFAULT 15,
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

      CREATE TABLE IF NOT EXISTS product_purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        variation TEXT DEFAULT '',
        supplier TEXT DEFAULT '',
        qty INTEGER NOT NULL DEFAULT 1,
        unit_cost REAL NOT NULL DEFAULT 0,
        total_cost REAL NOT NULL DEFAULT 0,
        purchase_date TEXT NOT NULL,
        synced_to_mysql INTEGER DEFAULT 1,
        note TEXT DEFAULT '',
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

    try {
      db.exec(`ALTER TABLE pathao_api_logs ADD COLUMN is_read INTEGER DEFAULT 0`);
    } catch {
      // Column already exists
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
      VALUES ('steadfast', '', '', 'https://portal.packzy.com/api/v1', 15, '')
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO courier_configs (provider, api_key, secret_key, base_url, default_packaging_cost, sender_id)
      VALUES ('defaults', '', '', '', 15, 'SHAKHERHAT')
    `).run();

    return db;
  } catch (e) {
    console.error('SQLite initialization notice:', e);
  }
}
