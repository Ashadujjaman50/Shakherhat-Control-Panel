import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { getCurrentDateTime, mergeDeliveryHistory, parseShippingJson } from '../utils/orderParsers.js';
import { getSteadfastCredentials } from '../utils/steadfastConfig.js';

const router = express.Router();

const STATUS_MAP: Record<string, { delivery_status: string, pathao_status: string, history_key: string }> = {
  "pending": { delivery_status: 'pending', pathao_status: 'Pending', history_key: 'pending' },
  "confirmed": { delivery_status: 'confirmed', pathao_status: 'Pending', history_key: 'confirmed' },
  "in transit": { delivery_status: 'on_the_way', pathao_status: 'In Transit', history_key: 'in_transit' },
  "assigned for delivery": { delivery_status: 'on_the_way', pathao_status: 'Assigned for Delivery', history_key: 'assigned_for_delivery' },
  "at delivery hub": { delivery_status: 'on_the_way', pathao_status: 'At Delivery Hub', history_key: 'at_delivery_hub' },
  "on hold": { delivery_status: 'on_the_way', pathao_status: 'On Hold', history_key: 'on_hold' },
  "paid return": { delivery_status: 'cancelled', pathao_status: 'Paid Return', history_key: 'paid_return' },
  "return": { delivery_status: 'cancelled', pathao_status: 'Return', history_key: 'return' },
  "partial delivery": { delivery_status: 'delivered', pathao_status: 'Partial Delivery', history_key: 'partial_delivery' },
  "delivered": { delivery_status: 'delivered', pathao_status: 'Delivered', history_key: 'delivered' }
};

const ORDER_COLUMNS = '`id`, `combined_order_id`, `user_id`, `guest_id`, `seller_id`, `assign_delivery_boy`, `shipping_address`, `billing_address`, `additional_info`, `shipping_type`, `shipping_method`, `order_from`, `order_source`, `operator`, `pickup_point_id`, `carrier_id`, `delivery_status`, `delivery_status_update_datetime`, `payment_type`, `payment_status`, `payment_details`, `grand_total`, `coupon_discount`, `code`, `invoice_number`, `order_note`, `tracking_code`, `shiprocket_order_id`, `shiprocket_shipment_id`, `shiprocket_status`, `shiprocket_order_status`, `shiprocket_status_code`, `pickup_address_id`, `shiprocket_awb`, `shiprocket_courier_id`, `shiprocket_courier_name`, `awb_assigned_at`, `shiprocket_label_url`, `shiprocket_manifest_url`, `pickup_scheduled_at`, `pickup_token`, `steadfast_consignment_id`, `steadfast_tracking_code`, `steadfast_status`, `pathao_consignment_id`, `pathao_status`, `redx_tracking_id`, `redx_status`, `redx_charge`, `pathao_delivery_fee`, `date`, `viewed`, `delivery_viewed`, `cancel_request`, `cancel_request_at`, `payment_status_viewed`, `commission_calculated`, `delivery_history_date`, `notified`, `delivered_date`, `created_at`, `updated_at`';

// Helper to fetch Pathao info securely inside backend
async function fetchPathaoStatusBackend(consignment_id: string) {
  const db = getDb();
  const creds = db.prepare('SELECT * FROM pathao_credentials WHERE id = 1').get() as any;

  const envPath = path.resolve(process.cwd(), '.env');
  let currentEnv = process.env;
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath));
    currentEnv = { ...process.env, ...parsed };
  }

  const is_sandbox = currentEnv.PATHAO_IS_SANDBOX === 'true';
  const baseUrl = is_sandbox ? 'https://courier-api-sandbox.pathao.com' : 'https://api-hermes.pathao.com';
  const access_token = creds ? (is_sandbox ? creds.sandbox_access_token : creds.access_token) : null;

  if (!access_token) {
    throw new Error("Missing Pathao access token in Settings.");
  }

  const response = await fetch(`${baseUrl}/aladdin/api/v1/orders/${consignment_id}/info`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${access_token}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    }
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || data.error?.description || 'Failed to sync with Pathao');
  }

  return data;
}

// Helper to create Pathao order
async function createPathaoOrderBackend(order: any) {
  const db = getDb();
  const creds = db.prepare('SELECT * FROM pathao_credentials WHERE id = 1').get() as any;

  const envPath = path.resolve(process.cwd(), '.env');
  let currentEnv = process.env;
  if (fs.existsSync(envPath)) {
    const parsed = dotenv.parse(fs.readFileSync(envPath));
    currentEnv = { ...process.env, ...parsed };
  }

  const is_sandbox = currentEnv.PATHAO_IS_SANDBOX === 'true';
  const baseUrl = is_sandbox ? 'https://courier-api-sandbox.pathao.com' : 'https://api-hermes.pathao.com';
  const access_token = creds ? (is_sandbox ? creds.sandbox_access_token : creds.access_token) : null;
  const store_id = is_sandbox ? currentEnv.PATHAO_SANDBOX_STORE_ID || currentEnv.PATHAO_STORE_ID : currentEnv.PATHAO_STORE_ID;

  if (!access_token || !store_id) {
    throw new Error("Missing Pathao access token or store ID in Settings.");
  }

  const shipping = parseShippingJson(order.shipping_address);

  const payload = {
    store_id: store_id,
    merchant_order_id: order.code || order.id,
    sender_name: "Store",
    sender_phone: "01000000000",
    recipient_name: shipping.name || 'Unknown',
    recipient_phone: shipping.phone || 'Unknown',
    recipient_address: shipping.address || 'N/A',
    recipient_city: 1,
    recipient_zone: 1,
    delivery_type: 48,
    item_type: 2,
    special_instruction: order.order_note || "Standard Delivery",
    item_quantity: 1,
    item_weight: 0.5,
    amount_to_collect: order.grand_total || 0
  };

  const response = await fetch(`${baseUrl}/aladdin/api/v1/orders`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${access_token}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message || data.error?.description || data.errors?.[0]?.message || 'Failed to create Pathao order');
  }

  return data.data;
}

// Helper to get Steadfast credentials from .env (with SQLite fallback)
function getSteadfastConfig() {
  const { apiKey, secretKey, baseUrl } = getSteadfastCredentials();
  if (!apiKey || !secretKey) {
    throw new Error('Missing STEADFAST_API_KEY or STEADFAST_SECRET_KEY in .env.');
  }
  return { apiKey, secretKey, baseUrl };
}

function sanitizeSteadfastText(value: string, maxLen: number): string {
  return String(value || '')
    .replace(/[{};<>$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function mapSteadfastStatus(rawStatus: string): {
  delivery_status: string;
  steadfast_status: string;
  payment_status?: 'paid';
} {
  const s = String(rawStatus || '').trim().toLowerCase();
  const norm = s.replace(/[\s_]+/g, ' ');
  if (s === 'delivered') {
    return { delivery_status: 'delivered', steadfast_status: 'Delivered', payment_status: 'paid' };
  }
  if (s === 'delivered_approval_pending' || s === 'delivered (pending approval)') {
    return { delivery_status: 'delivered', steadfast_status: 'Delivered (Pending Approval)' };
  }
  if (s === 'partial_delivered') {
    return { delivery_status: 'delivered', steadfast_status: 'Partial Delivered' };
  }
  if (s === 'partial_delivered_approval_pending') {
    return { delivery_status: 'delivered', steadfast_status: 'Partial Delivered (Pending Approval)' };
  }
  if (s === 'cancelled') {
    return { delivery_status: 'cancelled', steadfast_status: 'Cancelled' };
  }
  if (s === 'cancelled_approval_pending') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Cancelled (Pending Approval)' };
  }
  if (s === 'unknown_approval_pending') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Pending Approval' };
  }
  if (s === 'hold') {
    return { delivery_status: 'on_the_way', steadfast_status: 'On Hold' };
  }
  if (norm === 'in review') {
    return { delivery_status: 'confirmed', steadfast_status: 'In Review' };
  }
  if (s === 'pending') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Pending' };
  }
  if (norm.startsWith('cancelled return') || norm.startsWith('partial delivered return')) {
    return { delivery_status: 'cancelled', steadfast_status: rawStatus };
  }
  if (s === 'exceptional') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Exceptional' };
  }
  return { delivery_status: 'on_the_way', steadfast_status: rawStatus || 'In Transit' };
}

// Ensure single DB fetch by ID
async function fetchOrder(connection: any, orderId: string) {
  const [rows]: any = await connection.query(
    `SELECT ${ORDER_COLUMNS} FROM \`orders\` WHERE \`id\` = ? OR \`code\` = ? OR \`pathao_consignment_id\` = ? OR \`steadfast_consignment_id\` = ?`,
    [orderId, orderId, orderId, orderId]
  );
  if (!rows || rows.length === 0) {
    throw new Error(`Order not found for identifier: ${orderId}`);
  }
  return rows[0];
}

// Normalize Pathao API Response
function normalizeApiResponse(responseData: any) {
  let order_status = responseData?.order_status ?? responseData?.order_status_slug ?? responseData?.status ?? '';
  if (order_status === null || order_status === undefined || order_status === 'null' || order_status === 'undefined') {
    order_status = '';
  }

  let payment_status = responseData?.payment_status ?? '';
  if (payment_status === null || payment_status === undefined || payment_status === 'null' || payment_status === 'undefined') {
    payment_status = '';
  }

  return {
    raw_status: String(order_status).trim(),
    lower_status: String(order_status).trim().replace(/\s+/g, " ").toLowerCase(),
    payment_status: String(payment_status).trim().replace(/\s+/g, " ").toLowerCase()
  };
}

// Update Database Row
async function updateDatabase(connection: any, id: string, updates: Record<string, any>) {
  const keys = Object.keys(updates);
  if (keys.length === 0) return;

  updates['updated_at'] = getCurrentDateTime();
  const setClause = keys.concat('updated_at').map(k => `\`${k}\` = ?`).join(', ');
  const values = keys.map(k => updates[k]).concat([updates['updated_at'], id]);

  const sql = `UPDATE \`orders\` SET ${setClause} WHERE \`id\` = ?`;
  console.log(`[SQL DEBUG] Params:`, JSON.stringify(values));
  await connection.query(sql, values);
}

// Verify Database Row After Commit
async function verifyDatabase(connection: any, id: string) {
  const [rows]: any = await connection.query(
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

// Map Courier Status Logic
function mapCourierStatus(currentOrder: any, apiResponse: any) {
  const now = getCurrentDateTime();
  const normalized = normalizeApiResponse(apiResponse);

  console.log(`[DEBUG] Incoming API Response:`, JSON.stringify(apiResponse));
  console.log(`[DEBUG] Normalized Status:`, normalized);

  let newDeliveryStatus = currentOrder.delivery_status;
  let newPathaoStatus = currentOrder.pathao_status;
  let newPaymentStatus = currentOrder.payment_status;
  let finalDeliveredDate = currentOrder.delivered_date;
  const historyUpdates: Record<string, string> = {};

  // Status mapping
  if (normalized.lower_status && STATUS_MAP[normalized.lower_status]) {
    const mapping = STATUS_MAP[normalized.lower_status];
    newDeliveryStatus = mapping.delivery_status;
    newPathaoStatus = mapping.pathao_status;
    historyUpdates[mapping.history_key] = now;

    // Set delivered date if applicable and currently empty
    if (mapping.history_key === 'delivered' || mapping.history_key === 'partial_delivery') {
      if (!finalDeliveredDate || finalDeliveredDate === '' || finalDeliveredDate === 'null') {
        finalDeliveredDate = now;
      }
    }
  }

  // Payment mapping: VERY IMPORTANT
  if (normalized.payment_status === 'paid') {
    newPaymentStatus = 'paid';
    historyUpdates['paid'] = now;
  }

  // Business Rule: If Live Pathao Status is Return and payment status is paid,
  // set pathao_status to "Paid Return" and payment_status to "unpaid"
  const isReturnStatus = ['return', 'returned', 'paid return'].includes(normalized.lower_status);
  const isPaidPayment = normalized.payment_status === 'paid';
  if (isReturnStatus && isPaidPayment) {
    newPathaoStatus = 'Paid Return';
    newPaymentStatus = 'unpaid';
    newDeliveryStatus = 'cancelled';
    historyUpdates['paid_return'] = now;
  }

  // Fallback protection for pathao_status
  if (!newPathaoStatus || newPathaoStatus === 'Pending') {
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

// ---------------------------------------------------------
// API ENDPOINTS
// ---------------------------------------------------------

// GET all orders from MySQL database
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(`SELECT ${ORDER_COLUMNS} FROM \`orders\` ORDER BY created_at DESC`);
    return res.json({ data: rows, total: (rows as any[]).length });
  } catch (error: any) {
    console.error("Error fetching orders from MySQL database:", error);
    res.status(500).json({ error: error.message || "Database Error" });
  }
});

// GET Steadfast fraud score / customer delivery record by phone
router.get('/fraud-check/:phone', async (req, res) => {
  try {
    const sf = getSteadfastConfig();
    const phone = encodeURIComponent(String(req.params.phone || '').trim());
    const sfRes = await fetch(`${sf.baseUrl}/fraud_check/score/${phone}`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey,
        'Secret-Key': sf.secretKey,
        'Content-Type': 'application/json',
      },
    });
    const data: any = await sfRes.json();
    if (!sfRes.ok) {
      throw new Error(data?.message || 'Fraud check failed');
    }
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET single order by id or code from MySQL database
router.get('/:id', async (req, res) => {
  try {
    const orderId = req.params.id;
    const row = await fetchOrder(pool, orderId);
    return res.json(row);
  } catch (error: any) {
    console.error("Error fetching order by ID from MySQL database:", error);
    res.status(404).json({ error: error.message || "Order not found in database" });
  }
});

// POST sync live Pathao status
router.post('/:id/sync-pathao', async (req, res) => {
  try {
    const consignment_id = req.body.consignment_id;
    if (!consignment_id) {
      return res.status(400).json({ error: 'Missing consignment_id' });
    }

    const data = await fetchPathaoStatusBackend(consignment_id);
    return res.json(data);
  } catch (error: any) {
    console.error('Sync Pathao Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST manual consignment ID update in MySQL orders table
router.post('/:id/manual-consignment', async (req, res) => {
  const orderId = req.params.id;
  const { consignment_id } = req.body;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { "confirmed": getCurrentDateTime() });

    await updateDatabase(connection, order.id, {
      pathao_consignment_id: consignment_id,
      shipping_method: 'pathao',
      delivery_status_update_datetime: newDatesJson
    });

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({ success: true, updated_dates: JSON.parse(newDatesJson), order: verifiedOrder });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error("Manual Consignment Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// POST Send to Courier (Pathao) update in MySQL orders table
router.post('/:id/send-pathao', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    // Call real Pathao API
    const pathaoData = await createPathaoOrderBackend(order);
    const consignmentId = pathaoData.consignment_id;
    const deliveryFee = pathaoData.delivery_fee || 60; // fallback if fee is not provided

    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { "confirmed": getCurrentDateTime() });

    await updateDatabase(connection, order.id, {
      pathao_consignment_id: consignmentId,
      shipping_method: 'pathao',
      delivery_status: 'confirmed',
      pathao_status: 'Pending',
      pathao_delivery_fee: deliveryFee,
      delivery_status_update_datetime: newDatesJson
    });

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({
      success: true,
      consignment_id: verifiedOrder.pathao_consignment_id,
      delivery_fee: verifiedOrder.pathao_delivery_fee,
      updated_dates: JSON.parse(newDatesJson),
      order: verifiedOrder
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error("Send To Pathao Error:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// PUT Explicit payment-status update in MySQL orders table
router.put('/:id/payment-status', async (req, res) => {
  const orderId = req.params.id;
  const paymentStatus = req.body.payment_status || 'paid';
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    await updateDatabase(connection, order.id, {
      payment_status: paymentStatus
    });

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({ success: true, message: 'payment_status updated successfully in MySQL database', payment_status: verifiedOrder.payment_status });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error("Error updating payment_status:", err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// PUT Update Status & Payment Status from Pathao Sync inside ONE single database transaction
router.put('/:id/pathao-status', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // STEP-1: Fetch existing order
    const order = await fetchOrder(connection, orderId);
    if (!order.pathao_consignment_id) {
      throw new Error("Order does not have a pathao_consignment_id");
    }

    // STEP-2: Read incoming Pathao Status from Frontend or fetch live if empty
    let pathaoResponseData = req.body.pathao_data;
    if (!pathaoResponseData || Object.keys(pathaoResponseData).length === 0) {
      pathaoResponseData = await fetchPathaoStatusBackend(order.pathao_consignment_id);
    }

    // STEP-3 & 4: MAPPING
    const mapped = mapCourierStatus(order, pathaoResponseData);
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, mapped.historyUpdates);

    // STEP-5: UPDATE
    await updateDatabase(connection, order.id, {
      pathao_status: mapped.pathao_status,
      delivery_status: mapped.delivery_status,
      payment_status: mapped.payment_status,
      delivered_date: mapped.delivered_date,
      delivery_status_update_datetime: newDatesJson
    });

    // COMMIT
    await connection.commit();

    // VERIFY
    const verifiedOrder = await verifyDatabase(connection, order.id);

    return res.json({
      success: true,
      message: 'Order status and payment_status updated successfully in database.',
      order: verifiedOrder,
      updated_dates: JSON.parse(newDatesJson),
      delivery_status: verifiedOrder.delivery_status,
      payment_status: verifiedOrder.payment_status,
      pathao_status: verifiedOrder.pathao_status
    });

  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error("Order Transaction Error:", err);
    return res.status(err.message.includes('not have a pathao_consignment_id') ? 400 : 500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// ---------------------------------------------------------
// NEW ENDPOINTS: ORDER ITEMS, CANCEL & RESTORE, STEADFAST, EXPENSES
// ---------------------------------------------------------

// GET order items from MySQL order_details joined with read-only products & product_stocks
router.get('/:id/items', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const [items]: any = await pool.query(
      `SELECT od.*, p.name AS product_name, p.unit_price AS catalog_price, p.purchase_price, p.current_stock, p.variations AS product_variations
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id
       WHERE od.order_id = ?
       ORDER BY od.id ASC`,
      [order.id]
    );

    const productIds = Array.from(new Set(items.map((i: any) => i.product_id).filter(Boolean)));
    const stocksByProduct: Record<number, string[]> = {};
    if (productIds.length > 0) {
      const placeholders = productIds.map(() => '?').join(',');
      const [stockRows]: any = await pool.query(
        `SELECT product_id, variant FROM \`product_stocks\` WHERE product_id IN (${placeholders})`,
        productIds
      );
      for (const s of stockRows) {
        if (!stocksByProduct[s.product_id]) stocksByProduct[s.product_id] = [];
        if (s.variant) stocksByProduct[s.product_id].push(s.variant);
      }
    }

    const enriched = items.map((item: any) => ({
      ...item,
      available_variations: stocksByProduct[item.product_id]?.length
        ? stocksByProduct[item.product_id]
        : item.variation
          ? [item.variation]
          : ['Standard'],
    }));

    const db = getDb();
    const editHistory = db
      .prepare('SELECT * FROM order_item_edit_history WHERE order_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(String(order.id));

    res.json({ success: true, order_id: order.id, items: enriched, edit_history: editHistory });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT edit order items (add/delete/quantity/variation) inside MySQL transaction + SQLite audit
router.put('/:id/items', async (req, res) => {
  const orderId = req.params.id;
  const incomingItems = Array.isArray(req.body.items) ? req.body.items : [];
  if (incomingItems.length === 0) {
    return res.status(400).json({ error: 'Order must contain at least one item.' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const [existingRows]: any = await connection.query(
      'SELECT * FROM `order_details` WHERE `order_id` = ?',
      [order.id]
    );

    const oldQtyByProduct = new Map<number, number>();
    for (const row of existingRows) {
      oldQtyByProduct.set(row.product_id, (oldQtyByProduct.get(row.product_id) || 0) + (Number(row.quantity) || 0));
    }

    const newQtyByProduct = new Map<number, number>();
    for (const item of incomingItems) {
      const pid = Number(item.product_id);
      const qty = Math.max(1, Number(item.quantity) || 1);
      newQtyByProduct.set(pid, (newQtyByProduct.get(pid) || 0) + qty);
    }

    // Apply net stock delta on products.current_stock ONLY
    const allProductIds = new Set([...oldQtyByProduct.keys(), ...newQtyByProduct.keys()]);
    for (const pid of allProductIds) {
      const delta = (oldQtyByProduct.get(pid) || 0) - (newQtyByProduct.get(pid) || 0);
      if (delta !== 0) {
        await connection.query(
          'UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` + ?), `updated_at` = ? WHERE `id` = ?',
          [delta, getCurrentDateTime(), pid]
        );
      }
    }

    // Replace order_details lines cleanly inside transaction
    const existingById = new Map<number, any>(existingRows.map((r: any) => [Number(r.id), r]));
    const keptIds = new Set<number>();
    const now = getCurrentDateTime();
    let newItemsTotal = 0;

    for (const item of incomingItems) {
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Math.max(0, Number(item.price) || 0);
      const lineTotal = unitPrice * qty;
      const shippingCost = Number(item.shipping_cost) || 0;
      const tax = Number(item.tax) || 0;
      const couponDiscount = Number(item.coupon_discount) || 0;
      newItemsTotal += lineTotal + shippingCost + tax - couponDiscount;

      const existingId = item.order_detail_id ? Number(item.order_detail_id) : null;
      if (existingId && existingById.has(existingId)) {
        keptIds.add(existingId);
        await connection.query(
          `UPDATE \`order_details\`
           SET \`product_id\` = ?, \`variation\` = ?, \`price\` = ?, \`quantity\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ? AND \`order_id\` = ?`,
          [Number(item.product_id), item.variation || null, lineTotal, qty, now, existingId, order.id]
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
            order.payment_status || 'unpaid',
            order.delivery_status || 'pending',
            order.shipping_type || 'home_delivery',
            now,
            now,
          ]
        );
      }
    }

    for (const row of existingRows) {
      if (!keptIds.has(Number(row.id))) {
        await connection.query('DELETE FROM `order_details` WHERE `id` = ? AND `order_id` = ?', [row.id, order.id]);
      }
    }

    const orderCoupon = Number(order.coupon_discount) || 0;
    const newGrandTotal = Math.max(0, newItemsTotal - orderCoupon);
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
      'admin'
    );

    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder, grand_total: newGrandTotal });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Edit Order Items Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// PUT direct order status update (pending / confirmed / picked_up / on_the_way / delivered / cancelled)
router.put('/:id/status', async (req, res) => {
  const orderId = req.params.id;
  const nextStatus = String(req.body.delivery_status || '').trim().toLowerCase();
  if (!nextStatus) {
    return res.status(400).json({ error: 'Missing delivery_status' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { [nextStatus]: now });

    const updates: Record<string, any> = {
      delivery_status: nextStatus,
      delivery_status_update_datetime: newDatesJson,
    };
    if (nextStatus === 'delivered' && (!order.delivered_date || order.delivered_date === 'null')) {
      updates.delivered_date = now;
    }

    await updateDatabase(connection, order.id, updates);
    await connection.query(
      'UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?',
      [nextStatus, now, order.id]
    );

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, order: verifiedOrder });
  } catch (err: any) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// POST cancel order without deleting it + idempotently restore stock to MySQL products
router.post('/:id/cancel', async (req, res) => {
  const orderId = req.params.id;
  const restoreStock = req.body.restore_stock !== false;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const now = getCurrentDateTime();
    const db = getDb();

    const alreadyRestored = db
      .prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type = 'restored'")
      .get(String(order.id));

    const [detailRows]: any = await connection.query(
      'SELECT product_id, quantity FROM `order_details` WHERE `order_id` = ?',
      [order.id]
    );

    const restoredItems: { product_id: number; qty: number }[] = [];
    if (restoreStock && !alreadyRestored) {
      const qtyMap = new Map<number, number>();
      for (const d of detailRows) {
        const pid = Number(d.product_id);
        const qty = Number(d.quantity) || 0;
        if (pid && qty > 0) {
          qtyMap.set(pid, (qtyMap.get(pid) || 0) + qty);
        }
      }
      for (const [pid, qty] of qtyMap.entries()) {
        await connection.query(
          'UPDATE `products` SET `current_stock` = `current_stock` + ?, `updated_at` = ? WHERE `id` = ?',
          [qty, now, pid]
        );
        restoredItems.push({ product_id: pid, qty });
      }
    }

    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { cancelled: now });
    await updateDatabase(connection, order.id, {
      delivery_status: 'cancelled',
      delivery_status_update_datetime: newDatesJson,
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'cancelled', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );

    await connection.commit();

    if (restoreStock && !alreadyRestored) {
      db.prepare(
        "INSERT INTO order_stock_events (order_id, event_type, items_json, note) VALUES (?, 'restored', ?, ?)"
      ).run(String(order.id), JSON.stringify(restoredItems), 'Order cancelled without deletion; stock restored.');
    }

    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      order: verifiedOrder,
      stock_restored: Boolean(restoreStock && !alreadyRestored),
      already_restored: Boolean(alreadyRestored),
      restored_items: restoredItems,
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Cancel Order Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// POST book order with Steadfast Courier
router.post('/:id/send-steadfast', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    const sf = getSteadfastConfig();
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const shipping = parseShippingJson(order.shipping_address);

    const payload = {
      invoice: sanitizeSteadfastText(String(order.code || order.id), 100),
      recipient_name: sanitizeSteadfastText(shipping.name || 'Customer', 100),
      recipient_phone: sanitizeSteadfastText(shipping.phone || '01700000000', 40),
      recipient_address: sanitizeSteadfastText(shipping.address || 'Dhaka, Bangladesh', 490),
      cod_amount: order.payment_status === 'paid' ? 0 : Number(order.grand_total) || 0,
      note: sanitizeSteadfastText(order.order_note || '', 480),
    };

    const sfRes = await fetch(`${sf.baseUrl}/create_order`, {
      method: 'POST',
      headers: {
        'Api-Key': sf.apiKey,
        'Secret-Key': sf.secretKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const sfData: any = await sfRes.json();
    if (!sfRes.ok || sfData?.status !== 200) {
      throw new Error(sfData?.message || 'Failed to create Steadfast consignment');
    }

    const consignment = sfData.consignment || {};
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now });

    await updateDatabase(connection, order.id, {
      steadfast_consignment_id: String(consignment.consignment_id || ''),
      steadfast_tracking_code: String(consignment.tracking_code || ''),
      steadfast_status: String(consignment.status || 'in_review'),
      shipping_method: 'steadfast',
      delivery_status: 'confirmed',
      delivery_status_update_datetime: newDatesJson,
    });

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_STEADFAST',
      'SUCCESS',
      `Order #${order.code} -> CID: ${consignment.consignment_id}`
    );

    res.json({ success: true, consignment, order: verifiedOrder });
  } catch (err: any) {
    if (connection) await connection.rollback();
    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_STEADFAST',
      'ERROR',
      err.message
    );
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// POST/PUT sync Steadfast consignment status (or attach manual consignment ID)
router.post('/:id/sync-steadfast', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    const sf = getSteadfastConfig();
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    const inputCid = String(req.body.consignment_id || order.steadfast_consignment_id || '').trim();
    const trackingCode = String(req.body.tracking_code || order.steadfast_tracking_code || '').trim();
    const invoiceCode = String(order.code || '').trim();

    if (!inputCid && !trackingCode && !invoiceCode) {
      throw new Error('Provide a Steadfast Consignment ID, Tracking Code, or Order Invoice.');
    }

    const endpoint = inputCid
      ? `${sf.baseUrl}/status_with_return_status_by_cid/${encodeURIComponent(inputCid)}`
      : trackingCode
        ? `${sf.baseUrl}/status_by_trackingcode/${encodeURIComponent(trackingCode)}`
        : `${sf.baseUrl}/status_by_invoice/${encodeURIComponent(invoiceCode)}`;

    const sfRes = await fetch(endpoint, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey,
        'Secret-Key': sf.secretKey,
        'Content-Type': 'application/json',
      },
    });
    const sfData: any = await sfRes.json();
    if (!sfRes.ok || sfData?.status !== 200) {
      throw new Error(sfData?.message || 'Failed to fetch Steadfast delivery status');
    }

    const rawStatus = sfData.return_status || sfData.delivery_status;
    const mapped = mapSteadfastStatus(rawStatus);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, {
      [mapped.delivery_status]: now,
    });

    const updates: Record<string, any> = {
      steadfast_consignment_id: inputCid || (sfData.consignment_id ? String(sfData.consignment_id) : order.steadfast_consignment_id),
      steadfast_tracking_code: trackingCode || (sfData.tracking_code ? String(sfData.tracking_code) : order.steadfast_tracking_code),
      steadfast_status: mapped.steadfast_status,
      shipping_method: 'steadfast',
      delivery_status: mapped.delivery_status,
      delivery_status_update_datetime: newDatesJson,
    };
    if (mapped.payment_status === 'paid') {
      updates.payment_status = 'paid';
    }
    if (mapped.delivery_status === 'delivered' && (!order.delivered_date || order.delivered_date === 'null')) {
      updates.delivered_date = now;
    }

    await updateDatabase(connection, order.id, updates);
    if (mapped.payment_status === 'paid') {
      await connection.query(
        "UPDATE `order_details` SET `delivery_status` = ?, `payment_status` = 'paid', `updated_at` = ? WHERE `order_id` = ?",
        [mapped.delivery_status, now, order.id]
      );
    } else {
      await connection.query(
        'UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?',
        [mapped.delivery_status, now, order.id]
      );
    }
    await connection.commit();

    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, live_status: sfData.delivery_status, order: verifiedOrder });
  } catch (err: any) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// GET & PUT per-order courier and packaging expenses in SQLite
router.get('/:id/expenses', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const db = getDb();
    const row = db.prepare('SELECT * FROM order_expenses WHERE order_id = ?').get(String(order.id)) as any;
    const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get() as any;

    res.json({
      success: true,
      expense: row || {
        order_id: String(order.id),
        courier_provider: order.shipping_method || (order.pathao_consignment_id ? 'pathao' : order.steadfast_consignment_id ? 'steadfast' : 'manual'),
        delivery_fee: Number(order.pathao_delivery_fee) || Number(order.redx_charge) || 0,
        return_fee: 0,
        packaging_cost: Number(def?.default_packaging_cost ?? 15),
        other_cost: 0,
        is_return_loss: ['cancelled', 'cancel'].includes(String(order.delivery_status).toLowerCase()) ? 1 : 0,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/:id/expenses', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const db = getDb();
    const {
      courier_provider = order.shipping_method || 'manual',
      delivery_fee = 0,
      return_fee = 0,
      packaging_cost = 15,
      other_cost = 0,
      is_return_loss = 0,
    } = req.body;

    db.prepare(`
      INSERT INTO order_expenses (order_id, courier_provider, delivery_fee, return_fee, packaging_cost, other_cost, is_return_loss, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(order_id) DO UPDATE SET
        courier_provider = excluded.courier_provider,
        delivery_fee = excluded.delivery_fee,
        return_fee = excluded.return_fee,
        packaging_cost = excluded.packaging_cost,
        other_cost = excluded.other_cost,
        is_return_loss = excluded.is_return_loss,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      String(order.id),
      String(courier_provider),
      Number(delivery_fee) || 0,
      Number(return_fee) || 0,
      Number(packaging_cost) || 0,
      Number(other_cost) || 0,
      is_return_loss ? 1 : 0
    );

    const saved = db.prepare('SELECT * FROM order_expenses WHERE order_id = ?').get(String(order.id));
    res.json({ success: true, expense: saved });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
