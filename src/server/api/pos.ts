import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { getCurrentDateTime, normalizePhone, parseShippingJson } from '../utils/orderParsers.js';

const router = express.Router();

// Search customers by mobile number or name across read-only MySQL `users`, `addresses`, and `orders`
router.get('/customers', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const resultsMap = new Map<string, any>();

    // 1. Query users + default address
    const [userRows]: any = await pool.query(
      `SELECT u.id, u.name, u.phone, u.email, u.address, u.city, u.state
       FROM \`users\` u
       WHERE u.user_type = 'customer' OR u.phone IS NOT NULL
       ORDER BY u.id DESC
       LIMIT 300`
    );

    for (const u of userRows) {
      const phone = normalizePhone(u.phone);
      if (!phone) continue;
      resultsMap.set(phone, {
        key: phone,
        user_id: u.id,
        name: u.name || 'Customer',
        phone: u.phone,
        email: u.email || '',
        address: u.address || '',
        city: u.city || 'Dhaka',
        orderCount: 0,
        totalSpent: 0,
      });
    }

    // 2. Enrich & merge from orders.shipping_address
    const [orderRows]: any = await pool.query(
      'SELECT user_id, shipping_address, grand_total FROM `orders` ORDER BY created_at DESC LIMIT 1000'
    );

    for (const o of orderRows) {
      const info = parseShippingJson(o.shipping_address);
      const phone = normalizePhone(info.phone);
      if (!phone) continue;
      const existing = resultsMap.get(phone);
      if (existing) {
        existing.orderCount += 1;
        existing.totalSpent += Number(o.grand_total) || 0;
        if (!existing.address && info.address) existing.address = info.address;
        if (!existing.name && info.name) existing.name = info.name;
      } else {
        resultsMap.set(phone, {
          key: phone,
          user_id: o.user_id || null,
          name: info.name || 'Walk-in Customer',
          phone: info.phone,
          email: info.email || '',
          address: info.address || '',
          city: info.city || 'Dhaka',
          orderCount: 1,
          totalSpent: Number(o.grand_total) || 0,
        });
      }
    }

    let customers = Array.from(resultsMap.values());
    if (q) {
      customers = customers.filter(
        (c) =>
          String(c.phone).toLowerCase().includes(q) ||
          String(c.name).toLowerCase().includes(q) ||
          String(c.address).toLowerCase().includes(q)
      );
    }

    res.json({ success: true, customers: customers.slice(0, 40) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Search product catalog (read-only MySQL `products` + `product_stocks` + `categories`)
router.get('/products', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const [products]: any = await pool.query(
      `SELECT p.id, p.name, p.unit_price, p.purchase_price, p.current_stock, p.barcode, p.variant_product, c.name AS category_name
       FROM \`products\` p
       LEFT JOIN \`categories\` c ON c.id = p.category_id
       WHERE p.published = 1
       ORDER BY p.num_of_sale DESC, p.id DESC
       LIMIT 300`
    );

    const [stocks]: any = await pool.query(
      'SELECT product_id, variant, sku, price, qty FROM `product_stocks`'
    );

    const stockMap: Record<number, { variant: string; sku: string; price: number; qty: number }[]> = {};
    for (const s of stocks) {
      if (!stockMap[s.product_id]) stockMap[s.product_id] = [];
      stockMap[s.product_id].push({
        variant: s.variant || 'Standard',
        sku: s.sku || '',
        price: Number(s.price) || 0,
        qty: Number(s.qty) || 0,
      });
    }

    let catalog = products.map((p: any) => {
      const variants = stockMap[p.id] || [];
      return {
        id: p.id,
        name: p.name,
        category: p.category_name || 'General',
        unit_price: Number(p.unit_price) || 0,
        purchase_price: Number(p.purchase_price) || 0,
        current_stock: Number(p.current_stock) || 0,
        barcode: p.barcode || '',
        sku: variants[0]?.sku || `PRD-${p.id}`,
        variations: variants.length > 0 ? variants : [{ variant: 'Standard', sku: p.barcode || `PRD-${p.id}`, price: Number(p.unit_price) || 0, qty: Number(p.current_stock) || 0 }],
      };
    });

    if (q) {
      catalog = catalog.filter(
        (p: any) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.variations.some((v: any) => v.sku.toLowerCase().includes(q))
      );
    }

    res.json({ success: true, products: catalog.slice(0, 60) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Create POS order in MySQL `orders`, `order_details`, and decrement `products.current_stock`
router.post('/orders', async (req, res) => {
  const {
    customer,
    items,
    discount = 0,
    shipping_cost = 0,
    payment_method = 'cod',
    order_note = '',
  } = req.body;

  if (!customer?.name || !customer?.phone) {
    return res.status(400).json({ error: 'Customer name and phone are required.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'At least one item is required.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const now = getCurrentDateTime();
    const unixDate = Math.floor(Date.now() / 1000);
    const code = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(100000 + Math.random() * 900000)}`;

    const itemsSubtotal = items.reduce(
      (sum: number, item: any) => sum + (Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1),
      0
    );
    const discountNum = Math.max(0, Number(discount) || 0);
    const shippingNum = Math.max(0, Number(shipping_cost) || 0);
    const grandTotal = Math.max(0, itemsSubtotal - discountNum + shippingNum);
    const paymentStatus = payment_method === 'cash' ? 'paid' : 'unpaid';

    const shippingAddressJson = JSON.stringify({
      name: customer.name,
      email: customer.email || '',
      address: customer.address || 'POS Counter',
      country: 'Bangladesh',
      state: customer.city || 'Dhaka',
      city: customer.city || 'Dhaka',
      postal_code: '',
      phone: customer.phone,
    });

    const [orderInsert]: any = await connection.query(
      `INSERT INTO \`orders\`
       (\`user_id\`, \`seller_id\`, \`shipping_address\`, \`billing_address\`, \`shipping_type\`, \`order_from\`, \`delivery_status\`, \`payment_type\`, \`payment_status\`, \`grand_total\`, \`coupon_discount\`, \`code\`, \`order_note\`, \`date\`, \`created_at\`, \`updated_at\`)
       VALUES (?, ?, ?, ?, 'home_delivery', 'pos', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customer.user_id || null,
        9,
        shippingAddressJson,
        shippingAddressJson,
        payment_method === 'cash' ? 'cash_payment' : payment_method,
        paymentStatus,
        grandTotal,
        discountNum,
        code,
        order_note || null,
        unixDate,
        now,
        now,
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
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'pending', 'home_delivery', ?, ?)`,
        [newOrderId, 9, pid, item.variation || null, linePrice, perItemShipping, qty, paymentStatus, now, now]
      );

      await connection.query(
        'UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` - ?), `num_of_sale` = `num_of_sale` + ?, `updated_at` = ? WHERE `id` = ?',
        [qty, qty, now, pid]
      );
    }

    await connection.commit();

    const db = getDb();
    const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get() as any;
    db.prepare(
      "INSERT INTO order_stock_events (order_id, event_type, items_json, note) VALUES (?, 'deducted', ?, 'POS order created')"
    ).run(String(newOrderId), JSON.stringify(items));

    db.prepare(
      `INSERT OR IGNORE INTO order_expenses (order_id, courier_provider, delivery_fee, packaging_cost)
       VALUES (?, 'manual', ?, ?)`
    ).run(String(newOrderId), shippingNum, Number(def?.default_packaging_cost ?? 15));

    const [createdRows]: any = await pool.query('SELECT * FROM `orders` WHERE `id` = ?', [newOrderId]);
    res.json({ success: true, order: createdRows[0] || { id: newOrderId, code, grand_total: grandTotal } });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Create POS Order Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

export default router;
