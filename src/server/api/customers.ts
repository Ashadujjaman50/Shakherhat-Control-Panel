import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { getLocalDateString, normalizePhone, parseShippingJson } from '../utils/orderParsers.js';
import { getSmsGatewayCredentials } from '../utils/steadfastConfig.js';

const router = express.Router();

function formatBdMobileForSms(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

async function sendSingleShakherhatSms(mobileNumber: string, message: string) {
  const smsCfg = getSmsGatewayCredentials();
  if (!smsCfg.apiKey) {
    throw new Error('Missing SMS_API_KEY in .env.');
  }

  const endpoint = smsCfg.baseUrl.endsWith('/sms/sendSms')
    ? smsCfg.baseUrl
    : `${smsCfg.baseUrl}/sms/sendSms`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'X-API-KEY': smsCfg.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        MobileNumber: formatBdMobileForSms(mobileNumber),
        Message: message,
      }),
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`SMS Gateway timed out after 15s (${endpoint} did not respond).`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  const data: any = await response.json();
  if (!response.ok || data?.success === false) {
    throw new Error(data?.message || `HTTP ${response.status}`);
  }
  return data;
}

// GET deduplicated customer directory aggregated from MySQL `orders`
router.get('/directory', async (req, res) => {
  try {
    const segment = String(req.query.segment || 'all');
    const q = String(req.query.q || '').trim().toLowerCase();

    const [orders]: any = await pool.query(
      'SELECT id, user_id, shipping_address, delivery_status, pathao_status, steadfast_status, grand_total, created_at FROM `orders` ORDER BY created_at DESC'
    );

    const map = new Map<string, any>();

    for (const o of orders) {
      const info = parseShippingJson(o.shipping_address);
      const phone = normalizePhone(info.phone);
      if (!phone || phone.toLowerCase() === 'unknown') continue;

      const ds = String(o.delivery_status || '').toLowerCase();
      const ps = String(o.pathao_status || '').toLowerCase();
      const ss = String(o.steadfast_status || '').toLowerCase();

      const isDelivered = ds === 'delivered' || ps === 'delivered' || ss === 'delivered';
      const isCancelled =
        ['cancel', 'cancelled'].includes(ds) ||
        ['return', 'returned', 'paid return'].includes(ps) ||
        ['return', 'returned', 'cancelled'].includes(ss);

      const createdDate = o.created_at ? new Date(o.created_at) : null;
      const orderDate = createdDate && !Number.isNaN(createdDate.getTime()) ? getLocalDateString(createdDate) : '';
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
          name: info.name || 'Customer',
          address: info.address || 'N/A',
          city: info.city || 'N/A',
          totalOrders: 1,
          deliveredOrders: isDelivered ? 1 : 0,
          cancelledOrders: isCancelled ? 1 : 0,
          totalSpent: isDelivered ? Number(o.grand_total) || 0 : 0,
          lastOrderDate: orderDate,
        });
      }
    }

    let customers = Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);

    if (segment === 'delivered') customers = customers.filter((c) => c.deliveredOrders > 0);
    else if (segment === 'repeat') customers = customers.filter((c) => c.totalOrders >= 2);
    else if (segment === 'cancelled') customers = customers.filter((c) => c.cancelledOrders > 0);

    if (q) {
      customers = customers.filter(
        (c) =>
          c.phone.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q)
      );
    }

    const db = getDb();
    const campaigns = db.prepare('SELECT id, title, segment, recipient_count, status, created_at FROM sms_campaigns ORDER BY id DESC LIMIT 15').all();

    res.json({ success: true, customers, campaigns });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST send a single SMS via Shakherhat SMS Gateway
router.post('/send-sms', async (req, res) => {
  try {
    const { mobile_number, message } = req.body;
    if (!mobile_number || !message) {
      return res.status(400).json({ error: 'mobile_number and message are required.' });
    }
    const result = await sendSingleShakherhatSms(String(mobile_number), String(message));
    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_SMS',
      'SUCCESS',
      `To ${formatBdMobileForSms(mobile_number)} | Tracking: ${result?.data?.tracking_id || 'OK'} | Cost: ${result?.data?.cost ?? 0} BDT`
    );
    res.json({ success: true, result });
  } catch (err: any) {
    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_SMS',
      'ERROR',
      err.message
    );
    res.status(500).json({ error: err.message });
  }
});

// POST dispatch SMS campaign via Shakherhat SMS Gateway (`POST /sms/sendSms`) and log in SQLite
router.post('/campaigns', async (req, res) => {
  try {
    const { title = 'Offer Campaign', segment = 'delivered', message_template, recipients } = req.body;
    if (!message_template || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'Message template and at least one recipient are required.' });
    }

    const smsCfg = getSmsGatewayCredentials();
    const db = getDb();
    let status = 'saved';
    let sentCount = 0;
    let failedCount = 0;
    let totalCost = 0;
    let remainingBalance: number | null = null;
    const errors: string[] = [];

    if (smsCfg.apiKey && smsCfg.baseUrl) {
      for (const r of recipients) {
        const personalizedMsg = String(message_template).replace(/\{name\}/gi, r.name || 'Customer');
        try {
          const result = await sendSingleShakherhatSms(r.phone, personalizedMsg);
          sentCount += 1;
          totalCost += Number(result?.data?.cost ?? result?.billing?.charged_amount ?? 0);
          if (result?.data?.remaining_balance !== undefined) {
            remainingBalance = Number(result.data.remaining_balance);
          } else if (result?.billing?.remaining_balance !== undefined) {
            remainingBalance = Number(result.billing.remaining_balance);
          }
        } catch (err: any) {
          failedCount += 1;
          if (errors.length < 5) errors.push(`${r.phone}: ${err.message}`);
        }
      }
      status = sentCount > 0 ? (failedCount > 0 ? 'partial' : 'sent') : 'failed';

      db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
        'SEND_SMS_CAMPAIGN',
        sentCount > 0 ? 'SUCCESS' : 'ERROR',
        `Campaign "${title}": ${sentCount} sent, ${failedCount} failed, Cost: ${totalCost.toFixed(2)} BDT${remainingBalance !== null ? `, Balance: ${remainingBalance.toFixed(2)} BDT` : ''}`
      );
    }

    const info = db
      .prepare(
        `INSERT INTO sms_campaigns (title, segment, message_template, recipient_count, recipients_json, status)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(title),
        String(segment),
        String(message_template),
        recipients.length,
        JSON.stringify(recipients.slice(0, 500)),
        status
      );

    const created = db.prepare('SELECT * FROM sms_campaigns WHERE id = ?').get(info.lastInsertRowid);
    res.json({
      success: true,
      campaign: created,
      dispatch: {
        sent_count: sentCount,
        failed_count: failedCount,
        total_cost: Number(totalCost.toFixed(2)),
        remaining_balance: remainingBalance,
        errors,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
