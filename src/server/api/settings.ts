import express from 'express';
import { getDb } from '../sqlite.js';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

const router = express.Router();

function getEnvPath() {
  return path.resolve(process.cwd(), '.env');
}

function updateEnvFile(updates: Record<string, string>) {
  const envPath = getEnvPath();
  let envContent = '';
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, 'utf8');
  }
  
  for (const [key, value] of Object.entries(updates)) {
    const regex = new RegExp(`^${key}=.*$`, 'm');
    const newLine = `${key}=${value}`;
    if (envContent.match(regex)) {
      envContent = envContent.replace(regex, newLine);
    } else {
      envContent += `\n${newLine}`;
    }
    process.env[key] = value;
  }
  
  envContent = envContent.replace(/\n{2,}$/g, '\n');
  fs.writeFileSync(envPath, envContent, 'utf8');
}

// Helper to log to sqlite
async function logPathaoAction(action: string, status: string, details: string = '') {
  try {
    const db = getDb();
    const stmt = db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)');
    stmt.run(action, status, details);
  } catch (error) {
    console.error('Error logging to SQLite:', error);
  }
}

// Shakherhat brand defaults (kept in sync with src/context/ThemeContext.tsx)
const DEFAULT_LIGHT_DEFAULTS = {
  primary_color: '#6F3E9E',
  secondary_color: '#FF6B0B',
  sidebar_color: '#FFFFFF',
  header_color: '#FFFFFF',
  background_color: '#F7F5FA',
  surface_color: '#FFFFFF',
  card_border_color: '#E8E2ED',
  sidebar_border_color: '#E8E2ED',
  header_border_color: '#E8E2ED',
  text_color: '#211A27',
  success_color: '#15803D',
  warning_color: '#B45309',
  danger_color: '#DC2626',
  info_color: '#2563EB'
};

const DEFAULT_DARK_DEFAULTS = {
  primary_color: '#7C49AE',
  secondary_color: '#FF6B0B',
  sidebar_color: '#1B1820',
  header_color: '#17141C',
  background_color: '#17141C',
  surface_color: '#211D27',
  card_border_color: '#39313F',
  sidebar_border_color: '#39313F',
  header_border_color: '#39313F',
  text_color: '#F7F4FA',
  success_color: '#4ADE80',
  warning_color: '#FBBF24',
  danger_color: '#F87171',
  info_color: '#60A5FA'
};

function formatThemeRow(row: any, defaults: typeof DEFAULT_LIGHT_DEFAULTS) {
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

router.get('/credentials', async (req, res) => {
  try {
    const envPath = getEnvPath();
    let currentEnv = process.env;
    if (fs.existsSync(envPath)) {
      const parsed = dotenv.parse(fs.readFileSync(envPath));
      currentEnv = { ...process.env, ...parsed };
    }

    const is_sandbox_global = currentEnv.PATHAO_IS_SANDBOX === 'true';
    const is_sandbox_req = req.query.is_sandbox === 'true' || 
      (req.query.is_sandbox === undefined && is_sandbox_global);

    if (is_sandbox_req) {
      res.json({
        client_id: currentEnv.PATHAO_SANDBOX_CLIENT_ID || '',
        username: currentEnv.PATHAO_SANDBOX_USERNAME || '',
        store_id: currentEnv.PATHAO_SANDBOX_STORE_ID || '',
        is_sandbox: true
      });
    } else {
      res.json({
        client_id: currentEnv.PATHAO_CLIENT_ID || '',
        username: currentEnv.PATHAO_USERNAME || '',
        store_id: currentEnv.PATHAO_STORE_ID || '',
        is_sandbox: false
      });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/credentials', async (req, res) => {
  try {
    const { client_id, secret_key, username, password, store_id, is_sandbox } = req.body;
    
    const updates: Record<string, string> = {};
    updates['PATHAO_IS_SANDBOX'] = is_sandbox ? 'true' : 'false';
    
    if (is_sandbox) {
      updates['PATHAO_SANDBOX_CLIENT_ID'] = client_id || '';
      updates['PATHAO_SANDBOX_USERNAME'] = username || '';
      updates['PATHAO_SANDBOX_STORE_ID'] = store_id || '';
      
      if (secret_key && secret_key !== '********') {
        updates['PATHAO_SANDBOX_SECRET_KEY'] = secret_key;
      }
      if (password && password !== '********') {
        updates['PATHAO_SANDBOX_PASSWORD'] = password;
      }
    } else {
      updates['PATHAO_CLIENT_ID'] = client_id || '';
      updates['PATHAO_USERNAME'] = username || '';
      updates['PATHAO_STORE_ID'] = store_id || '';
      
      if (secret_key && secret_key !== '********') {
        updates['PATHAO_SECRET_KEY'] = secret_key;
      }
      if (password && password !== '********') {
        updates['PATHAO_PASSWORD'] = password;
      }
    }
    
    updateEnvFile(updates);
    
    await logPathaoAction('SAVE_CREDENTIALS', 'SUCCESS', `Sandbox: ${is_sandbox}`);
    res.json({ success: true, message: 'Credentials saved to .env successfully.' });
  } catch (err: any) {
    await logPathaoAction('SAVE_CREDENTIALS', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/test-pathao', async (req, res) => {
  try {
    const envPath = getEnvPath();
    let currentEnv = process.env;
    if (fs.existsSync(envPath)) {
      const parsed = dotenv.parse(fs.readFileSync(envPath));
      currentEnv = { ...process.env, ...parsed };
    }
    
    const is_sandbox = currentEnv.PATHAO_IS_SANDBOX === 'true';
    const baseUrl = is_sandbox ? 'https://courier-api-sandbox.pathao.com' : 'https://api-hermes.pathao.com';
    const client_id = is_sandbox ? currentEnv.PATHAO_SANDBOX_CLIENT_ID : currentEnv.PATHAO_CLIENT_ID;
    const client_secret = is_sandbox ? currentEnv.PATHAO_SANDBOX_SECRET_KEY : currentEnv.PATHAO_SECRET_KEY;
    const username = is_sandbox ? currentEnv.PATHAO_SANDBOX_USERNAME : currentEnv.PATHAO_USERNAME;
    const password = is_sandbox ? currentEnv.PATHAO_SANDBOX_PASSWORD : currentEnv.PATHAO_PASSWORD;

    if (!client_id || !client_secret || !username || !password) {
      throw new Error('Missing Pathao API credentials. Please save them first.');
    }

    const payload = {
      client_id,
      client_secret,
      username,
      password,
      grant_type: 'password'
    };

    const response = await fetch(`${baseUrl}/aladdin/api/v1/issue-token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data: any = await response.json();

    if (!response.ok) {
      const errorMsg = data.message || data.error || 'Failed to authenticate with Pathao API';
      throw new Error(errorMsg);
    }

    const access_token = data.access_token;
    const refresh_token = data.refresh_token;

    await logPathaoAction(
      'TEST_API', 
      'SUCCESS', 
      `Successfully issued token for username: ${username}. Sandbox: ${is_sandbox}`
    );
    
    res.json({ 
      success: true, 
      message: 'API Connection Successful! Token issued.',
      refresh_token,
      access_token,
      data
    });
  } catch (err: any) {
    await logPathaoAction('TEST_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/logs', async (req, res) => {
  try {
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM pathao_api_logs ORDER BY created_at DESC LIMIT 50');
    const logs = stmt.all();
    res.json({ success: true, logs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/theme', async (req, res) => {
  try {
    const db = getDb();
    const appRow = db.prepare('SELECT theme FROM app_settings WHERE id = 1').get() as any;
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();

    res.json({
      success: true,
      theme: appRow?.theme || 'dark',
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/theme', async (req, res) => {
  try {
    const { theme, mode, colors } = req.body;
    const db = getDb();

    if (theme && (theme === 'light' || theme === 'dark')) {
      db.prepare(`
        INSERT INTO app_settings (id, theme, updated_at) 
        VALUES (1, ?, CURRENT_TIMESTAMP) 
        ON CONFLICT(id) DO UPDATE SET theme = excluded.theme, updated_at = CURRENT_TIMESTAMP
      `).run(theme);
    }

    if (mode && (mode === 'light' || mode === 'dark') && colors && typeof colors === 'object') {
      const allowedFields = [
        'primary_color', 'secondary_color', 'sidebar_color', 'header_color',
        'background_color', 'surface_color', 'card_border_color', 'sidebar_border_color',
        'header_border_color', 'text_color', 'success_color', 'warning_color',
        'danger_color', 'info_color'
      ];
      
      const rowExists = db.prepare("SELECT COUNT(*) as count FROM theme_settings WHERE theme_mode = ?").get(mode) as any;
      if (!rowExists || rowExists.count === 0) {
        db.prepare("INSERT INTO theme_settings (theme_mode) VALUES (?)").run(mode);
      }

      const setAssignments: string[] = [];
      const setParams: any[] = [];

      for (const field of allowedFields) {
        if (colors[field] !== undefined && colors[field] !== null) {
          setAssignments.push(`\`${field}\` = ?`);
          setParams.push(colors[field]);
        }
      }

      if (setAssignments.length > 0) {
        setAssignments.push("`updated_at` = CURRENT_TIMESTAMP");
        setParams.push(mode);
        const sql = `UPDATE theme_settings SET ${setAssignments.join(', ')} WHERE theme_mode = ?`;
        db.prepare(sql).run(...setParams);
      }
    }

    const appRow = db.prepare('SELECT theme FROM app_settings WHERE id = 1').get() as any;
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();

    res.json({
      success: true,
      theme: appRow?.theme || 'dark',
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/theme/reset', async (req, res) => {
  try {
    const { targetTheme } = req.body;
    const db = getDb();

    if (targetTheme === 'light' || !targetTheme) {
      db.prepare(`
        UPDATE theme_settings SET 
          primary_color = ?, secondary_color = ?, sidebar_color = ?, header_color = ?,
          background_color = ?, surface_color = ?, card_border_color = ?, sidebar_border_color = ?,
          header_border_color = ?, text_color = ?, success_color = ?, warning_color = ?,
          danger_color = ?, info_color = ?, updated_at = CURRENT_TIMESTAMP
        WHERE theme_mode = 'light'
      `).run(
        DEFAULT_LIGHT_DEFAULTS.primary_color, DEFAULT_LIGHT_DEFAULTS.secondary_color,
        DEFAULT_LIGHT_DEFAULTS.sidebar_color, DEFAULT_LIGHT_DEFAULTS.header_color,
        DEFAULT_LIGHT_DEFAULTS.background_color, DEFAULT_LIGHT_DEFAULTS.surface_color,
        DEFAULT_LIGHT_DEFAULTS.card_border_color, DEFAULT_LIGHT_DEFAULTS.sidebar_border_color,
        DEFAULT_LIGHT_DEFAULTS.header_border_color, DEFAULT_LIGHT_DEFAULTS.text_color,
        DEFAULT_LIGHT_DEFAULTS.success_color, DEFAULT_LIGHT_DEFAULTS.warning_color,
        DEFAULT_LIGHT_DEFAULTS.danger_color, DEFAULT_LIGHT_DEFAULTS.info_color
      );
    }

    if (targetTheme === 'dark' || !targetTheme) {
      db.prepare(`
        UPDATE theme_settings SET 
          primary_color = ?, secondary_color = ?, sidebar_color = ?, header_color = ?,
          background_color = ?, surface_color = ?, card_border_color = ?, sidebar_border_color = ?,
          header_border_color = ?, text_color = ?, success_color = ?, warning_color = ?,
          danger_color = ?, info_color = ?, updated_at = CURRENT_TIMESTAMP
        WHERE theme_mode = 'dark'
      `).run(
        DEFAULT_DARK_DEFAULTS.primary_color, DEFAULT_DARK_DEFAULTS.secondary_color,
        DEFAULT_DARK_DEFAULTS.sidebar_color, DEFAULT_DARK_DEFAULTS.header_color,
        DEFAULT_DARK_DEFAULTS.background_color, DEFAULT_DARK_DEFAULTS.surface_color,
        DEFAULT_DARK_DEFAULTS.card_border_color, DEFAULT_DARK_DEFAULTS.sidebar_border_color,
        DEFAULT_DARK_DEFAULTS.header_border_color, DEFAULT_DARK_DEFAULTS.text_color,
        DEFAULT_DARK_DEFAULTS.success_color, DEFAULT_DARK_DEFAULTS.warning_color,
        DEFAULT_DARK_DEFAULTS.danger_color, DEFAULT_DARK_DEFAULTS.info_color
      );
    }

    const appRow = db.prepare('SELECT theme FROM app_settings WHERE id = 1').get() as any;
    const lightRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'light'").get();
    const darkRow = db.prepare("SELECT * FROM theme_settings WHERE theme_mode = 'dark'").get();

    res.json({
      success: true,
      theme: appRow?.theme || 'dark',
      light_colors: formatThemeRow(lightRow, DEFAULT_LIGHT_DEFAULTS),
      dark_colors: formatThemeRow(darkRow, DEFAULT_DARK_DEFAULTS)
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Steadfast & Operational Defaults stored exclusively in SQLite
router.get('/steadfast', (req, res) => {
  try {
    const db = getDb();
    const sf = db.prepare("SELECT * FROM courier_configs WHERE provider = 'steadfast'").get() as any;
    const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;
    res.json({
      success: true,
      steadfast: {
        api_key: sf?.api_key || '',
        has_secret: Boolean(sf?.secret_key),
        base_url: sf?.base_url || 'https://portal.packzy.com/api/v1',
      },
      defaults: {
        default_packaging_cost: def?.default_packaging_cost ?? 15,
        sms_gateway_url: def?.base_url || '',
        sms_sender_id: def?.sender_id || '',
        has_sms_api_key: Boolean(def?.api_key),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/steadfast', async (req, res) => {
  try {
    const {
      api_key,
      secret_key,
      base_url,
      default_packaging_cost,
      sms_gateway_url,
      sms_sender_id,
      sms_api_key,
    } = req.body;
    const db = getDb();

    const existingSf = db.prepare("SELECT * FROM courier_configs WHERE provider = 'steadfast'").get() as any;
    const nextSecret = secret_key && secret_key !== '********' ? secret_key : (existingSf?.secret_key || '');

    db.prepare(`
      INSERT INTO courier_configs (provider, api_key, secret_key, base_url, updated_at)
      VALUES ('steadfast', ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider) DO UPDATE SET
        api_key = excluded.api_key,
        secret_key = excluded.secret_key,
        base_url = excluded.base_url,
        updated_at = CURRENT_TIMESTAMP
    `).run(api_key ?? existingSf?.api_key ?? '', nextSecret, base_url || 'https://portal.packzy.com/api/v1');

    const existingDef = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;
    const nextSmsKey = sms_api_key && sms_api_key !== '********' ? sms_api_key : (existingDef?.api_key || '');

    db.prepare(`
      INSERT INTO courier_configs (provider, api_key, base_url, default_packaging_cost, sender_id, updated_at)
      VALUES ('defaults', ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(provider) DO UPDATE SET
        api_key = excluded.api_key,
        base_url = excluded.base_url,
        default_packaging_cost = excluded.default_packaging_cost,
        sender_id = excluded.sender_id,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      nextSmsKey,
      sms_gateway_url ?? existingDef?.base_url ?? '',
      default_packaging_cost !== undefined ? Number(default_packaging_cost) : (existingDef?.default_packaging_cost ?? 15),
      sms_sender_id ?? existingDef?.sender_id ?? ''
    );

    await logPathaoAction('SAVE_STEADFAST_DEFAULTS', 'SUCCESS', 'Updated Steadfast & operational defaults in SQLite.');
    res.json({ success: true, message: 'Steadfast & operational defaults saved to SQLite.' });
  } catch (err: any) {
    await logPathaoAction('SAVE_STEADFAST_DEFAULTS', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/test-steadfast', async (req, res) => {
  try {
    const db = getDb();
    const sf = db.prepare("SELECT * FROM courier_configs WHERE provider = 'steadfast'").get() as any;
    if (!sf?.api_key || !sf?.secret_key) {
      throw new Error('Missing Steadfast API Key or Secret Key. Please save them first.');
    }

    const baseUrl = (sf.base_url || 'https://portal.packzy.com/api/v1').replace(/\/+$/, '');
    const response = await fetch(`${baseUrl}/get_balance`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.api_key,
        'Secret-Key': sf.secret_key,
        'Content-Type': 'application/json',
      },
    });
    const data: any = await response.json();
    if (!response.ok || data?.status === 401 || data?.status === 403) {
      throw new Error(data?.message || 'Steadfast authentication failed.');
    }

    await logPathaoAction('TEST_STEADFAST_API', 'SUCCESS', JSON.stringify(data));
    res.json({ success: true, message: 'Steadfast API connected!', data });
  } catch (err: any) {
    await logPathaoAction('TEST_STEADFAST_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
