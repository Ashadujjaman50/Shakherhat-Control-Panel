import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { buildUploadUrl, encodePhpJson, getCurrentDateTime, getLocalDateString, normalizePhone, parseShippingJson } from '../utils/orderParsers.js';

const router = express.Router();

function canonicalPhoneKey(raw: string): string {
  const clean = normalizePhone(raw);
  if (clean.startsWith('+8801')) return clean.slice(3);
  if (clean.startsWith('8801')) return clean.slice(2);
  return clean;
}

function resolvePastOrderSource(orderFrom: any, orderSource: any): string {
  const src = String(orderSource || '').trim().toLowerCase();
  if (src === 'facebook' || src === 'whatsapp' || src === 'walkin') {
    return src;
  }
  return String(orderFrom || '').trim().toLowerCase() === 'web' ? 'web' : 'walkin';
}

// Search customers by mobile number or name across read-only MySQL `users`, `addresses`, and `orders`
router.get('/customers', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const onlyRegistered = String(req.query.registered || '') === '1';
    const resultsMap = new Map<string, any>();
    const registeredUserIds = new Set<number>();

    // 1. Query registered users
    const [userRows]: any = await pool.query(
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
        customer_source: 'registered',
        name: u.name || 'Customer',
        phone: u.phone,
        email: u.email || '',
        address: u.address || '',
        city: u.city || '',
        state: u.state || u.city || '',
        orderCount: 0,
        totalSpent: 0,
      });
    }

    // 2. Enrich & merge from orders.shipping_address (newest order first so latest order_source wins)
    const [orderRows]: any = await pool.query(
      'SELECT user_id, shipping_address, grand_total, order_from, order_source FROM `orders` ORDER BY created_at DESC, id DESC LIMIT 1000'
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
          customer_source: isRegByUid ? 'registered' : resolvePastOrderSource(o.order_from, o.order_source),
          name: info.name || 'Walk-in Customer',
          phone: info.phone,
          email: info.email || '',
          address: info.address || '',
          city: info.city || '',
          state: info.state || info.city || '',
          orderCount: 1,
          totalSpent: Number(o.grand_total) || 0,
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
        (c) =>
          String(c.phone).toLowerCase().includes(q) ||
          (qPhone && String(c.key).includes(qPhone)) ||
          String(c.name).toLowerCase().includes(q) ||
          String(c.address).toLowerCase().includes(q)
      );
    }

    res.json({ success: true, customers: customers.slice(0, 40) });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

function computeEffectivePrice(
  basePrice: any,
  discountRaw: any,
  discountType: string | null,
  startRaw: any,
  endRaw: any
): { price: number; original_price: number | null } {
  const base = Number(basePrice) || 0;
  const discount = Number(discountRaw) || 0;
  if (discount <= 0 || base <= 0) return { price: base, original_price: null };
  const nowSec = Math.floor(Date.now() / 1000);
  const start = startRaw ? Number(startRaw) : null;
  const end = endRaw ? Number(endRaw) : null;
  const active = (!start && !end) || ((start === null || nowSec >= start) && (end === null || nowSec <= end));
  if (!active) return { price: base, original_price: null };
  const net =
    discountType === 'percent'
      ? Math.max(0, Number((base - (base * discount) / 100).toFixed(2)))
      : Math.max(0, Number((base - discount).toFixed(2)));
  return net < base ? { price: net, original_price: base } : { price: base, original_price: null };
}

// Search product catalog (read-only MySQL `products` + `product_stocks` + `categories` + `brands` + `uploads`)
router.get('/products', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const view = String(req.query.view || '').trim().toLowerCase();
    const categoryFilter = String(req.query.category || '').trim();
    const brandFilter = String(req.query.brand || '').trim();
    const inStockOnly = String(req.query.in_stock || '') === '1';

    const [products]: any = await pool.query(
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

    const [stocks]: any = await pool.query(
      `SELECT ps.id, ps.product_id, ps.variant, ps.sku, ps.price, ps.qty, u.file_name AS image_file_name
       FROM \`product_stocks\` ps
       LEFT JOIN \`uploads\` u ON u.id = ps.image
       ORDER BY ps.id ASC`
    );

    const stockMap: Record<number, { id: number; variant: string; sku: string; price: number; qty: number; thumbnail_url: string | null }[]> = {};
    for (const s of stocks) {
      if (!stockMap[s.product_id]) stockMap[s.product_id] = [];
      stockMap[s.product_id].push({
        id: Number(s.id),
        variant: s.variant || 'Standard',
        sku: s.sku || '',
        price: Number(s.price) || 0,
        qty: Number(s.qty) || 0,
        thumbnail_url: buildUploadUrl(s.image_file_name),
      });
    }

    if (view === 'variants') {
      const categorySet = new Set<string>();
      const brandSet = new Set<string>();
      const allVariants: any[] = [];

      for (const p of products) {
        const catName = p.category_name || 'General';
        const brandName = p.brand_name || '';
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
              variant: s.variant && s.variant !== 'Standard' ? s.variant : '',
              sku: s.sku || p.barcode || `PRD-${p.id}`,
              barcode: p.barcode || '',
              price: pricing.price,
              original_price: pricing.original_price,
              qty: s.qty,
              thumbnail_url: s.thumbnail_url || prodThumb,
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
            variant: '',
            sku: p.barcode || `PRD-${p.id}`,
            barcode: p.barcode || '',
            price: pricing.price,
            original_price: pricing.original_price,
            qty: Number(p.current_stock) || 0,
            thumbnail_url: prodThumb,
          });
        }
      }

      let filtered = allVariants;
      if (categoryFilter && categoryFilter !== 'all') {
        filtered = filtered.filter((v) => v.category === categoryFilter);
      }
      if (brandFilter && brandFilter !== 'all') {
        filtered = filtered.filter((v) => v.brand === brandFilter);
      }
      if (inStockOnly) {
        filtered = filtered.filter((v) => v.qty > 0);
      }
      if (q) {
        filtered = filtered.filter(
          (v) =>
            v.name.toLowerCase().includes(q) ||
            v.variant.toLowerCase().includes(q) ||
            v.sku.toLowerCase().includes(q) ||
            v.barcode.toLowerCase().includes(q) ||
            v.category.toLowerCase().includes(q) ||
            v.brand.toLowerCase().includes(q)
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
        brands: Array.from(brandSet).sort((a, b) => a.localeCompare(b)),
      });
    }

    let catalog = products.slice(0, 300).map((p: any) => {
      const variants = stockMap[p.id] || [];
      const prodThumb = buildUploadUrl(p.thumbnail_file_name);
      return {
        id: p.id,
        name: p.name,
        category: p.category_name || 'General',
        unit_price: Number(p.unit_price) || 0,
        purchase_price: Number(p.purchase_price) || 0,
        current_stock: Number(p.current_stock) || 0,
        barcode: p.barcode || '',
        sku: variants[0]?.sku || `PRD-${p.id}`,
        thumbnail_url: prodThumb,
        variations: variants.length > 0 ? variants : [{ variant: 'Standard', sku: p.barcode || `PRD-${p.id}`, price: Number(p.unit_price) || 0, qty: Number(p.current_stock) || 0, thumbnail_url: prodThumb }],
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
    order_source = 'walkin',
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
    // Match Active eCommerce CMS format: YYYYMMDD-HHmmssRR (8 digits after hyphen)
    const [datePart, timePart] = now.split(' ');
    const code = `${datePart.replace(/-/g, '')}-${timePart.replace(/:/g, '')}${Math.floor(10 + Math.random() * 90)}`;

    const itemsSubtotal = items.reduce(
      (sum: number, item: any) => sum + (Number(item.price) || 0) * Math.max(1, Number(item.quantity) || 1),
      0
    );
    const discountNum = Math.max(0, Number(discount) || 0);
    const shippingNum = Math.max(0, Number(shipping_cost) || 0);
    const grandTotal = Math.max(0, itemsSubtotal - discountNum + shippingNum);

    const shippingAddressJson = encodePhpJson({
      name: String(customer.name || '').trim(),
      email: customer.email || '',
      address: String(customer.address || 'POS Counter').trim(),
      country: 'Bangladesh',
      state: customer.city || '',
      city: customer.city || '',
      postal_code: '',
      phone: String(customer.phone || '').trim(),
    });

    const isRegisteredCustomer = Boolean(customer.is_registered || customer.user_id);
    const rawSource = String(order_source || '').trim().toLowerCase();
    // Registered customers leave orders.order_source empty ('') matching existing POS records;
    // non-registered customers keep their selected/previous channel ('walkin', 'facebook', 'whatsapp').
    const validOrderSource = isRegisteredCustomer || rawSource === 'registered'
      ? ''
      : ['walkin', 'facebook', 'whatsapp'].includes(rawSource)
        ? rawSource
        : rawSource === 'web'
          ? ''
          : 'walkin';

    const isCashPayment = String(payment_method || '').toLowerCase() === 'cash';
    const paymentType = isCashPayment ? 'cash' : 'cash_on_delivery';
    const paymentDetails = paymentType;
    const paymentStatus = isCashPayment ? 'paid' : 'unpaid';
    // Registered customer gets 'home_delivery' unless paying by cash; cash orders leave shipping_type empty ('').
    const shippingType = !isCashPayment && isRegisteredCustomer ? 'home_delivery' : '';

    let operatorId = 9;
    try {
      const token = req.cookies?.auth_token;
      if (token) {
        const session = getDb().prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token) as any;
        if (session?.user_id && new Date(session.expires_at) > new Date()) {
          const parsedId = Number(session.user_id);
          if (Number.isFinite(parsedId) && parsedId > 0) operatorId = parsedId;
        }
      }
    } catch {
      // Fallback to default operator ID 9
    }

    const [orderInsert]: any = await connection.query(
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
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'pending', ?, ?, ?)`,
        [newOrderId, 9, pid, item.variation || null, linePrice, perItemShipping, qty, paymentStatus, shippingType || null, now, now]
      );

      await connection.query(
        'UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` - ?), `num_of_sale` = `num_of_sale` + ?, `updated_at` = ? WHERE `id` = ?',
        [qty, qty, now, pid]
      );

      const stockId = item.stock_id ? Number(item.stock_id) : null;
      const variationStr = String(item.variation || '').trim();
      if (stockId) {
        await connection.query(
          'UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` - ?), `updated_at` = ? WHERE `id` = ? AND `product_id` = ?',
          [qty, now, stockId, pid]
        );
      } else if (variationStr && variationStr !== 'Standard') {
        await connection.query(
          'UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` - ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?',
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
