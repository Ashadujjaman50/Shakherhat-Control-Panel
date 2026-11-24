import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { normalizePhone, parseShippingJson } from '../utils/orderParsers.js';

const router = express.Router();

// GET deduplicated customer directory aggregated from MySQL `orders` & `users`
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

      const orderDate = o.created_at ? String(o.created_at).slice(0, 10) : '';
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

// POST save (and optionally send via configured SMS gateway) an SMS campaign in SQLite
router.post('/campaigns', async (req, res) => {
  try {
    const { title = 'Offer Campaign', segment = 'delivered', message_template, recipients } = req.body;
    if (!message_template || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({ error: 'Message template and at least one recipient are required.' });
    }

    const db = getDb();
    const def = db.prepare("SELECT * FROM courier_configs WHERE provider = 'defaults'").get() as any;
    let status = 'saved';

    // If an SMS Gateway endpoint is configured, attempt dispatch
    if (def?.base_url) {
      try {
        const smsRes = await fetch(def.base_url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(def.api_key ? { Authorization: `Bearer ${def.api_key}` } : {}),
          },
          body: JSON.stringify({
            sender_id: def.sender_id || 'SHAKHERHAT',
            message: message_template,
            recipients: recipients.map((r: any) => ({ name: r.name, phone: r.phone })),
          }),
        });
        status = smsRes.ok ? 'sent' : 'queued';
      } catch {
        status = 'queued';
      }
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
    res.json({ success: true, campaign: created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
