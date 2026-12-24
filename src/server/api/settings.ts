import express from 'express';
import { getDb, getPurchasePricingConfig } from '../sqlite.js';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { getSmsGatewayCredentials, getSteadfastCredentials } from '../utils/steadfastConfig.js';
import { issuePathaoToken } from '../utils/pathaoClient.js';
import { resolveAppFile } from '../utils/appPaths.js';

const router = express.Router();

function getEnvPath() {
  return resolveAppFile('.env');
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
  sidebar_color: '#1E293B',
  header_color: '#1E293B',
  background_color: '#0F172A',
  surface_color: '#1E293B',
  card_border_color: '#334155',
  sidebar_border_color: '#334155',
  header_border_color: '#334155',
  text_color: '#F8FAFC',
  success_color: '#34D399',
  warning_color: '#F59E0B',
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
    
    await logPathaoAction('SAVE_PATHAO_API', 'SUCCESS', `Sandbox: ${is_sandbox}`);
    res.json({ success: true, message: 'Credentials saved to .env successfully.' });
  } catch (err: any) {
    await logPathaoAction('SAVE_PATHAO_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/test-pathao', async (req, res) => {
  try {
    const issued = await issuePathaoToken();
    const access_token = issued.accessToken;
    const refresh_token = issued.refreshToken;

    await logPathaoAction(
      'TEST_PATHAO_API',
      'SUCCESS',
      `Successfully issued & cached token for username: ${issued.username}. Sandbox: ${issued.isSandbox}`
    );

    res.json({
      success: true,
      message: 'API Connection Successful! Token issued and saved.',
      refresh_token,
      access_token,
      data: issued.data,
    });
  } catch (err: any) {
    await logPathaoAction('TEST_PATHAO_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/logs', async (req, res) => {
  try {
    const db = getDb();
    const stmt = db.prepare('SELECT * FROM pathao_api_logs ORDER BY created_at DESC LIMIT 50');
    const logs = stmt.all();
    const unreadRow = db.prepare('SELECT COUNT(*) as count FROM pathao_api_logs WHERE COALESCE(is_read, 0) = 0').get() as any;
    res.json({ success: true, logs, unread_count: Number(unreadRow?.count || 0) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/logs/mark-read', async (_req, res) => {
  try {
    const db = getDb();
    db.prepare('UPDATE pathao_api_logs SET is_read = 1 WHERE COALESCE(is_read, 0) = 0').run();
    res.json({ success: true, unread_count: 0 });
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

// Steadfast & SMS credentials stored in .env; operational defaults stored in SQLite
router.get('/steadfast', (req, res) => {
  try {
    const sf = getSteadfastCredentials();
    const sms = getSmsGatewayCredentials();
    const db = getDb();
    const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;
    res.json({
      success: true,
      steadfast: {
        api_key: sf.apiKey,
        has_secret: Boolean(sf.secretKey),
        base_url: sf.baseUrl,
      },
      defaults: {
        default_packaging_cost: def?.default_packaging_cost ?? 15,
        sms_gateway_url: sms.baseUrl,
        sms_sender_id: sms.senderId,
        sms_api_key: sms.apiKey,
        has_sms_api_key: Boolean(sms.apiKey),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/steadfast', async (req, res) => {
  const {
    api_key,
    secret_key,
    base_url,
    default_packaging_cost,
    sms_gateway_url,
    sms_sender_id,
    sms_api_key,
  } = req.body || {};
  const hasSteadfastUpdate = api_key !== undefined || secret_key !== undefined || base_url !== undefined;
  const hasSmsUpdate = sms_gateway_url !== undefined || sms_api_key !== undefined || sms_sender_id !== undefined;
  const saveAction = hasSteadfastUpdate && !hasSmsUpdate
    ? 'SAVE_STEADFAST_API'
    : hasSmsUpdate && !hasSteadfastUpdate
      ? 'SAVE_SMS_API'
      : default_packaging_cost !== undefined && !hasSteadfastUpdate && !hasSmsUpdate
        ? 'SAVE_OPERATIONAL_DEFAULTS'
        : 'SAVE_STEADFAST_DEFAULTS';

  try {
    const db = getDb();
    const currentSf = getSteadfastCredentials();
    const currentSms = getSmsGatewayCredentials();

    const envUpdates: Record<string, string> = {
      STEADFAST_BASE_URL: base_url || currentSf.baseUrl || 'https://portal.packzy.com/api/v1',
      STEADFAST_API_KEY: api_key !== undefined ? String(api_key) : currentSf.apiKey,
      SMS_GATEWAY_URL: sms_gateway_url !== undefined && sms_gateway_url !== ''
        ? String(sms_gateway_url)
        : (currentSms.baseUrl || 'https://api.shakherhat.com'),
    };
    if (secret_key && secret_key !== '********') {
      envUpdates.STEADFAST_SECRET_KEY = String(secret_key);
    } else if (currentSf.secretKey) {
      envUpdates.STEADFAST_SECRET_KEY = currentSf.secretKey;
    }
    if (sms_api_key && sms_api_key !== '********') {
      envUpdates.SMS_API_KEY = String(sms_api_key);
    } else if (currentSms.apiKey) {
      envUpdates.SMS_API_KEY = currentSms.apiKey;
    }
    updateEnvFile(envUpdates);

    const existingDef = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;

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
      default_packaging_cost !== undefined ? Math.max(0, Number(default_packaging_cost) || 0) : (existingDef?.default_packaging_cost ?? 0),
      sms_sender_id ?? existingDef?.sender_id ?? ''
    );

    const saveDetails =
      saveAction === 'SAVE_STEADFAST_API'
        ? 'Saved Steadfast API credentials to .env.'
        : saveAction === 'SAVE_SMS_API'
          ? 'Saved SMS Gateway API credentials to .env and sender ID to SQLite.'
          : saveAction === 'SAVE_OPERATIONAL_DEFAULTS'
            ? `Saved default packaging cost (৳${Math.max(0, Number(default_packaging_cost) || 0)}) to SQLite.`
            : 'Saved Steadfast & SMS keys to .env and defaults to SQLite.';

    await logPathaoAction(saveAction, 'SUCCESS', saveDetails);
    res.json({ success: true, message: 'Steadfast & SMS credentials saved to .env and defaults saved to SQLite.' });
  } catch (err: any) {
    await logPathaoAction(saveAction, 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/test-steadfast', async (req, res) => {
  try {
    const sf = getSteadfastCredentials();
    if (!sf.apiKey || !sf.secretKey) {
      throw new Error('Missing Steadfast API Key or Secret Key in .env. Please save them first.');
    }

    // Check public /ping first so connectivity issues never trigger 401 -> 429 lockout
    const pingRes = await fetch(`${sf.baseUrl}/ping`, { method: 'GET' });
    let pingData: any = null;
    try {
      pingData = await pingRes.json();
    } catch {
      pingData = null;
    }
    if (!pingRes.ok || pingData?.status !== 200) {
      throw new Error(`Steadfast server unreachable (/ping HTTP ${pingRes.status}). Check Base URL or network.`);
    }

    const response = await fetch(`${sf.baseUrl}/get_balance`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey,
        'Secret-Key': sf.secretKey,
        'Content-Type': 'application/json',
      },
    });
    const data: any = await response.json();
    if (!response.ok || data?.status === 401 || data?.status === 403) {
      throw new Error(data?.message || 'Steadfast authentication failed.');
    }

    await logPathaoAction('TEST_STEADFAST_API', 'SUCCESS', JSON.stringify({ ping: pingData?.time, ...data }));
    res.json({ success: true, message: 'Steadfast API connected!', ping: pingData, data });
  } catch (err: any) {
    await logPathaoAction('TEST_STEADFAST_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`SMS Gateway timed out after ${Math.round(timeoutMs / 1000)}s (${url} did not respond).`);
    }
    const code = err?.cause?.code || err?.code;
    throw new Error(code ? `${err.message || 'Network error'} (${code})` : (err?.message || 'Failed to connect to SMS Gateway.'));
  } finally {
    clearTimeout(timer);
  }
}

router.post('/test-sms', async (req, res) => {
  try {
    const sms = getSmsGatewayCredentials();
    const rawUrl = req.body?.base_url ? String(req.body.base_url).trim().replace(/\/+$/, '') : '';
    const baseUrl = rawUrl || sms.baseUrl || 'https://api.shakherhat.com';
    const rawKey = req.body?.api_key && req.body.api_key !== '********' ? String(req.body.api_key).trim() : '';
    const apiKey = rawKey || sms.apiKey;
    const rawReceiver = String(req.body?.receiver_number || '').trim();

    if (!apiKey) {
      throw new Error('Missing SMS API Key in .env. Please save it first.');
    }

    if (rawReceiver) {
      const digits = rawReceiver.replace(/\D/g, '');
      const formattedMobile =
        digits.startsWith('8801') && digits.length === 13
          ? digits
          : digits.startsWith('01') && digits.length === 11
            ? `88${digits}`
            : digits.startsWith('1') && digits.length === 10
              ? `880${digits}`
              : digits;
      if (formattedMobile.length < 11) {
        throw new Error('Please enter a valid receiver mobile number (e.g. 017XXXXXXXX).');
      }

      const endpoint = baseUrl.endsWith('/sms/sendSms') ? baseUrl : `${baseUrl}/sms/sendSms`;
      const response = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'X-API-KEY': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            MobileNumber: formattedMobile,
            Message: 'Test SMS from Shakherhat Control Panel.',
          }),
        },
        15000
      );
      const rawText = await response.text();
      let parsed: any = rawText;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        // Keep raw text
      }

      if (!response.ok || (typeof parsed === 'object' && parsed?.success === false)) {
        const errMsg = typeof parsed === 'object' && parsed?.message ? parsed.message : rawText || `HTTP ${response.status}`;
        throw new Error(`SMS API error (HTTP ${response.status}): ${errMsg}`);
      }

      const trackingId = typeof parsed === 'object' ? parsed?.data?.tracking_id : '';
      const details = `Test SMS sent to ${formattedMobile}${trackingId ? ` | Tracking: ${trackingId}` : ''}`;
      await logPathaoAction('TEST_SMS_API', 'SUCCESS', details);
      return res.json({
        success: true,
        message: `Test SMS sent to ${formattedMobile}!`,
        data: parsed,
      });
    }

    const response = await fetchWithTimeout(
      baseUrl,
      {
        method: 'GET',
        headers: {
          'X-API-KEY': apiKey,
        },
      },
      15000
    );
    const rawText = await response.text();
    let parsed: any = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // Plain text response such as "✅ Shakherhat API is running."
    }

    if (!response.ok) {
      const errMsg = typeof parsed === 'object' && parsed?.message ? parsed.message : rawText || `HTTP ${response.status}`;
      throw new Error(`SMS API error (HTTP ${response.status}): ${errMsg}`);
    }

    const details = typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
    await logPathaoAction('TEST_SMS_API', 'SUCCESS', details || 'SMS Gateway API connected.');
    res.json({
      success: true,
      message: typeof parsed === 'string' ? parsed : (parsed?.message || 'SMS Gateway API connected!'),
      data: parsed,
    });
  } catch (err: any) {
    await logPathaoAction('TEST_SMS_API', 'ERROR', err.message);
    res.status(500).json({ error: err.message });
  }
});

const DEFAULT_PRINT_SETTINGS = {
  thermal_width_inch: 3.15,
  business_name: '',
  address: 'Ashuganj, Brahmanbaria',
  phone: '01318140147',
  email: 'shakherhat2024@gmail.com',
  footer_note: 'Thank you for shopping with Shakherhat!',
  logo_data_url: '',
};

router.get('/print', (_req, res) => {
  try {
    const db = getDb();
    const row = db.prepare('SELECT * FROM print_settings WHERE id = 1').get() as any;
    const settings = row
      ? {
          thermal_width_inch: Number(row.thermal_width_inch) || DEFAULT_PRINT_SETTINGS.thermal_width_inch,
          business_name: String(row.business_name ?? ''),
          address: String(row.address ?? DEFAULT_PRINT_SETTINGS.address),
          phone: String(row.phone ?? DEFAULT_PRINT_SETTINGS.phone),
          email: String(row.email ?? DEFAULT_PRINT_SETTINGS.email),
          footer_note: String(row.footer_note ?? DEFAULT_PRINT_SETTINGS.footer_note),
          logo_data_url: String(row.logo_data_url ?? ''),
        }
      : { ...DEFAULT_PRINT_SETTINGS };
    res.json({ success: true, settings });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/print', (req, res) => {
  try {
    const body = req.body || {};
    const parsedWidth = Number(body.thermal_width_inch);
    const widthInch = Number.isFinite(parsedWidth) ? Math.min(8.5, Math.max(1.5, parsedWidth)) : 3.15;
    const businessName = String(body.business_name ?? '').trim().slice(0, 120);
    const address = String(body.address ?? '').trim().slice(0, 240);
    const phone = String(body.phone ?? '').trim().slice(0, 80);
    const email = String(body.email ?? '').trim().slice(0, 120);
    const footerNote = String(body.footer_note ?? '').trim().slice(0, 200);
    const logoDataUrl = String(body.logo_data_url ?? '').trim();

    if (logoDataUrl && logoDataUrl !== 'none' && !/^data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,/i.test(logoDataUrl)) {
      return res.status(400).json({ error: 'Invalid logo image format.' });
    }
    if (logoDataUrl.length > 3_500_000) {
      return res.status(400).json({ error: 'Logo image is too large (max ~2MB).' });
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

    const saved = db.prepare('SELECT * FROM print_settings WHERE id = 1').get() as any;
    res.json({ success: true, settings: saved });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/purchase-pricing', (_req, res) => {
  try {
    const db = getDb();
    res.json({ success: true, settings: getPurchasePricingConfig(db) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/purchase-pricing', async (req, res) => {
  try {
    const body = req.body || {};
    const parsePct = (val: any, label: string) => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0 || n > 500) {
        throw new Error(`${label} must be between 0% and 500%.`);
      }
      return Math.round(n * 100) / 100;
    };

    const mktPct = parsePct(body.marketing_cost_pct, 'Marketing cost %');
    const margin1Pct = parsePct(body.profit_margin_1_pct, 'Profit margin 1 %');
    const margin2Pct = parsePct(body.profit_margin_2_pct, 'Profit margin 2 %');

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
      'SAVE_PURCHASE_PRICING',
      'SUCCESS',
      `Marketing: ${mktPct}%, Margin 1: ${margin1Pct}%, Margin 2: ${margin2Pct}%`
    );

    res.json({ success: true, settings: getPurchasePricingConfig(db) });
  } catch (err: any) {
    await logPathaoAction('SAVE_PURCHASE_PRICING', 'ERROR', err.message);
    res.status(400).json({ error: err.message });
  }
});

export default router;
