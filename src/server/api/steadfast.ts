import express from 'express';
import { getDb } from '../sqlite.js';
import { getSteadfastCredentials } from '../utils/steadfastConfig.js';

const router = express.Router();

function requireSteadfastCreds() {
  const sf = getSteadfastCredentials();
  if (!sf.apiKey || !sf.secretKey) {
    const err: any = new Error('Missing STEADFAST_API_KEY or STEADFAST_SECRET_KEY.');
    err.statusCode = 400;
    throw err;
  }
  return sf;
}

function steadfastHeaders(sf: { apiKey: string; secretKey: string }) {
  return {
    'Api-Key': sf.apiKey,
    'Secret-Key': sf.secretKey,
    'Content-Type': 'application/json',
  };
}

function formatSteadfastApiError(status: number, data: any, fallback: string): string {
  if (status === 429) {
    return 'Steadfast rate limit or temporary 429 lockout active. Please wait before retrying.';
  }
  if (status === 401 || data?.status === 401) {
    return 'Steadfast API authentication failed (401). Please verify API Key and Secret Key.';
  }
  if (data?.errors && typeof data.errors === 'object') {
    const msgs = Object.values(data.errors)
      .flat()
      .map((v) => String(v || '').trim())
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join(' ');
  }
  return String(data?.message || fallback);
}

function readSteadfastExtra(): Record<string, any> {
  const db = getDb();
  const row = db.prepare("SELECT extra_json FROM courier_configs WHERE provider = 'steadfast'").get() as any;
  if (row?.extra_json) {
    try {
      const parsed = JSON.parse(row.extra_json);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // ignore invalid json
    }
  }
  return {};
}

function writeSteadfastExtra(patch: Record<string, any>) {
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

// GET /api/steadfast/ping — public connectivity & clock check (no API keys required)
router.get('/ping', async (_req, res) => {
  try {
    const sf = getSteadfastCredentials();
    const response = await fetch(`${sf.baseUrl}/ping`, { method: 'GET' });
    const data: any = await response.json();
    if (!response.ok || data?.status !== 200) {
      try {
        getDb()
          .prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)')
          .run('PING_STEADFAST_API', 'ERROR', data?.message || `HTTP ${response.status}`);
      } catch {
        // Non-fatal log failure
      }
      return res.status(response.status || 502).json({ error: data?.message || 'Steadfast ping failed', data });
    }
    try {
      getDb()
        .prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)')
        .run('PING_STEADFAST_API', 'SUCCESS', JSON.stringify(data));
    } catch {
      // Non-fatal log failure
    }
    res.json({
      success: true,
      ping: data,
      local_server_time: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(502).json({ error: err.message || 'Cannot reach Steadfast API server.' });
  }
});

// GET /api/steadfast/pipeline — live parcel_states + get_balance
router.get('/pipeline', async (_req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const headers = steadfastHeaders(sf);
    const [statesRes, balRes] = await Promise.all([
      fetch(`${sf.baseUrl}/parcel_states`, { method: 'GET', headers }),
      fetch(`${sf.baseUrl}/get_balance`, { method: 'GET', headers }),
    ]);
    const statesData: any = await statesRes.json();
    const balData: any = await balRes.json();

    if (!statesRes.ok || statesData?.status !== 200) {
      return res.status(statesRes.status || 500).json({
        error: formatSteadfastApiError(statesRes.status, statesData, 'Failed to fetch Steadfast parcel states.'),
      });
    }

    res.json({
      success: true,
      states: statesData.states || {},
      current_balance: balRes.ok && balData?.status === 200 ? Number(balData.current_balance ?? 0) : null,
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// GET /api/steadfast/pipeline/:state — paginated parcels in one state
router.get('/pipeline/:state', async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const state = String(req.params.state || '').trim();
    const allowed = ['in_review', 'delivery_processing', 'cod_processing', 'return_requests'];
    if (!allowed.includes(state)) {
      return res.status(400).json({ error: `Invalid state. Must be one of: ${allowed.join(', ')}` });
    }
    const sort = req.query.sort === 'asc' ? 'asc' : 'desc';
    const perPage = Math.min(100, Math.max(1, Number(req.query.per_page) || 20));
    const page = Math.max(1, Number(req.query.page) || 1);

    const response = await fetch(
      `${sf.baseUrl}/parcel_states/${encodeURIComponent(state)}?sort=${sort}&per_page=${perPage}&page=${page}`,
      { method: 'GET', headers: steadfastHeaders(sf) }
    );
    const data: any = await response.json();
    if (!response.ok || data?.status !== 200) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, `Failed to load ${state} parcels.`),
      });
    }

    res.json({
      success: true,
      state: data.state || state,
      data: Array.isArray(data.data) ? data.data : [],
      meta: data.meta || {},
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// GET /api/steadfast/stats — delivery/cancel outcome counts for date range
router.get('/stats', async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const params = new URLSearchParams();
    if (req.query.from) params.set('from', String(req.query.from));
    if (req.query.to) params.set('to', String(req.query.to));
    const qs = params.toString();

    const response = await fetch(`${sf.baseUrl}/stats${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: steadfastHeaders(sf),
    });
    const data: any = await response.json();
    if (!response.ok || data?.status !== 200) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, 'Failed to fetch Steadfast stats.'),
      });
    }

    res.json({ success: true, stats: data });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// GET /api/steadfast/police-stations — cached delivery thanas & districts lookup
router.get('/police-stations', async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const forceRefresh = req.query.refresh === '1';
    const extra = readSteadfastExtra();
    const cachedAt = Number(extra.police_stations_cached_at || 0);
    const cacheFresh = !forceRefresh && Array.isArray(extra.police_stations) && Date.now() - cachedAt < 7 * 24 * 60 * 60 * 1000;

    if (cacheFresh) {
      return res.json({ success: true, cached: true, police_stations: extra.police_stations });
    }

    const response = await fetch(`${sf.baseUrl}/police_stations`, {
      method: 'GET',
      headers: steadfastHeaders(sf),
    });
    const data: any = await response.json();
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.police_stations)
          ? data.police_stations
          : [];

    if (!response.ok) {
      return res.status(response.status || 500).json({
        error: formatSteadfastApiError(response.status, data, 'Failed to load police stations.'),
      });
    }

    writeSteadfastExtra({
      police_stations: list,
      police_stations_cached_at: Date.now(),
    });

    res.json({ success: true, cached: false, police_stations: list });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// GET /api/steadfast/pickup-config — saved merchant pickup address defaults
router.get('/pickup-config', (_req, res) => {
  const extra = readSteadfastExtra();
  res.json({
    success: true,
    pickup: extra.pickup_config || {
      address_id: '',
      police_station_id: '',
      address: '',
      contact_number: '',
    },
  });
});

// POST /api/steadfast/pickup-request — request a rider pickup & save defaults
router.post('/pickup-request', async (req, res) => {
  try {
    const sf = requireSteadfastCreds();
    const addressId = Number(req.body.address_id);
    const policeStationId = Number(req.body.police_station_id);
    const address = String(req.body.address || '').trim().slice(0, 255);
    const contactNumber = String(req.body.contact_number || '').replace(/\D/g, '').slice(0, 11);
    const estimQty = req.body.estim_qty !== undefined && req.body.estim_qty !== '' ? Math.max(1, Number(req.body.estim_qty) || 1) : undefined;
    const note = req.body.note ? String(req.body.note).trim().slice(0, 500) : undefined;

    if (!addressId || !policeStationId || !address || !/^01[3-9]\d{8}$/.test(contactNumber)) {
      return res.status(400).json({
        error: 'Provide valid Address ID, Police Station, Address, and 11-digit contact number (013–019).',
      });
    }

    writeSteadfastExtra({
      pickup_config: {
        address_id: String(addressId),
        police_station_id: String(policeStationId),
        address,
        contact_number: contactNumber,
      },
    });

    const payload: Record<string, any> = {
      address_id: addressId,
      police_station_id: policeStationId,
      address,
      contact_number: contactNumber,
    };
    if (estimQty !== undefined) payload.estim_qty = estimQty;
    if (note) payload.note = note;

    const response = await fetch(`${sf.baseUrl}/create_pickup_request`, {
      method: 'POST',
      headers: steadfastHeaders(sf),
      body: JSON.stringify(payload),
    });
    const data: any = await response.json();

    const db = getDb();
    if (response.status === 409 || data?.code === 'PICKUP_REQUEST_EXISTS') {
      db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
        'STEADFAST_PICKUP_REQUEST',
        'SUCCESS',
        data?.message || 'Pickup request already pending for this address.'
      );
      return res.json({
        success: true,
        already_exists: true,
        message: data?.message || 'A pickup request is already pending for this address.',
        data: data?.data || null,
      });
    }

    if (!response.ok) {
      const msg = formatSteadfastApiError(response.status, data, 'Failed to create pickup request.');
      db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
        'STEADFAST_PICKUP_REQUEST',
        'ERROR',
        msg
      );
      return res.status(response.status || 400).json({ error: msg });
    }

    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'STEADFAST_PICKUP_REQUEST',
      'SUCCESS',
      `Pickup Request #${data?.data?.id || ''} (${estimQty ?? '-'} parcels)`
    );

    res.json({
      success: true,
      message: data?.message || 'Pickup request created successfully.',
      data: data?.data || null,
    });
  } catch (err: any) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

export default router;
