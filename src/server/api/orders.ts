import express from 'express';
import pool from '../db.js';
import { getCourierFeeDefaults, getDb } from '../sqlite.js';
import { calculateOrderFinance, computeAutoCodCommission, classifyOrderOutcome } from '../utils/courierFinance.js';
import { buildUploadUrl, getCurrentDateTime, getLocalDateString, mergeDeliveryHistory, parseShippingJson } from '../utils/orderParsers.js';
import { getSteadfastCredentials } from '../utils/steadfastConfig.js';
import { getPathaoEnvConfig, pathaoRequest } from '../utils/pathaoClient.js';

const router = express.Router();

const STATUS_MAP: Record<string, { delivery_status: string, pathao_status: string, history_key: string }> = {
  "pending": { delivery_status: 'pending', pathao_status: 'Pending', history_key: 'pending' },
  "confirmed": { delivery_status: 'confirmed', pathao_status: 'Pending', history_key: 'confirmed' },
  "picked": { delivery_status: 'picked_up', pathao_status: 'Picked', history_key: 'picked_up' },
  "picked up": { delivery_status: 'picked_up', pathao_status: 'Picked Up', history_key: 'picked_up' },
  "on the way to delivery hub": { delivery_status: 'on_the_way', pathao_status: 'On the Way To Delivery Hub', history_key: 'in_transit' },
  "in transit": { delivery_status: 'on_the_way', pathao_status: 'In Transit', history_key: 'in_transit' },
  "on the way": { delivery_status: 'on_the_way', pathao_status: 'On The Way', history_key: 'on_the_way' },
  "assigned for delivery": { delivery_status: 'on_the_way', pathao_status: 'Assigned for Delivery', history_key: 'assigned_for_delivery' },
  "at delivery hub": { delivery_status: 'on_the_way', pathao_status: 'At Delivery Hub', history_key: 'at_delivery_hub' },
  "on hold": { delivery_status: 'on_the_way', pathao_status: 'On Hold', history_key: 'on_hold' },
  "paid return": { delivery_status: 'cancelled', pathao_status: 'Paid Return', history_key: 'paid_return' },
  "return": { delivery_status: 'cancelled', pathao_status: 'Return', history_key: 'return' },
  "partial delivery": { delivery_status: 'delivered', pathao_status: 'Partial Delivery', history_key: 'partial_delivery' },
  "delivered": { delivery_status: 'delivered', pathao_status: 'Delivered', history_key: 'delivered' }
};

const ORDER_COLUMNS = '`id`, `combined_order_id`, `user_id`, `guest_id`, `seller_id`, `assign_delivery_boy`, `shipping_address`, `billing_address`, `additional_info`, `shipping_type`, `shipping_method`, `order_from`, `order_source`, `operator`, `pickup_point_id`, `carrier_id`, `delivery_status`, `delivery_status_update_datetime`, `payment_type`, `payment_status`, `payment_details`, `grand_total`, `coupon_discount`, `code`, `invoice_number`, `order_note`, `tracking_code`, `shiprocket_order_id`, `shiprocket_shipment_id`, `shiprocket_status`, `shiprocket_order_status`, `shiprocket_status_code`, `pickup_address_id`, `shiprocket_awb`, `shiprocket_courier_id`, `shiprocket_courier_name`, `awb_assigned_at`, `shiprocket_label_url`, `shiprocket_manifest_url`, `pickup_scheduled_at`, `pickup_token`, `steadfast_consignment_id`, `steadfast_tracking_code`, `steadfast_status`, `pathao_consignment_id`, `pathao_status`, `redx_tracking_id`, `redx_status`, `redx_charge`, `pathao_delivery_fee`, `date`, `viewed`, `delivery_viewed`, `cancel_request`, `cancel_request_at`, `payment_status_viewed`, `commission_calculated`, `delivery_history_date`, `notified`, `delivered_date`, `created_at`, `updated_at`';

// Helper to fetch Pathao info securely inside backend (auto-issues/refreshes token on 401)
async function fetchPathaoStatusBackend(consignment_id: string) {
  return pathaoRequest(`/aladdin/api/v1/orders/${encodeURIComponent(consignment_id)}/info`, {
    method: 'GET',
  });
}

function formatBdPhoneForCourier(rawPhone: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2, 13);
  }
  if (digits.startsWith('01') && digits.length >= 11) {
    return digits.slice(0, 11);
  }
  if (digits.startsWith('1') && digits.length === 10) {
    return `0${digits}`;
  }
  return digits || '01700000000';
}

function computeOrderPaymentLedger(order: any, dbInstance?: any) {
  const db = dbInstance || getDb();
  const orderIdStr = String(order?.id || '');
  const grandTotal = Math.max(0, Number(order?.grand_total) || 0);
  const isPaid = String(order?.payment_status || '').trim().toLowerCase() === 'paid';

  let payments: any[] = [];
  let exchanges: any[] = [];
  try {
    payments = db
      .prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY payment_date DESC, id DESC')
      .all(orderIdStr) as any[];
    exchanges = db
      .prepare('SELECT id, previous_total, new_total, extra_payable, extra_collected FROM order_exchanges WHERE order_id = ? ORDER BY id ASC')
      .all(orderIdStr) as any[];
  } catch {
    // Ignore SQLite read error
  }

  const ledgerPaid = payments.reduce((sum, p) => sum + Math.max(0, Number(p.amount) || 0), 0);

  if (!isPaid) {
    const exchangeExtraCollected = exchanges.reduce((sum, ex) => sum + Math.max(0, Number(ex.extra_collected) || 0), 0);
    // Avoid double-counting: only count exchange.extra_collected if no matching 'exchange' row exists in order_payments
    const hasExchangeLedgerRows = payments.some((p) => p.source === 'exchange');
    const totalPaid = Math.round((ledgerPaid + (hasExchangeLedgerRows ? 0 : exchangeExtraCollected)) * 100) / 100;
    const remainingDue = Math.max(0, Math.round((grandTotal - totalPaid) * 100) / 100);
    return {
      grand_total: grandTotal,
      total_paid: totalPaid,
      remaining_due: remainingDue,
      is_partial: totalPaid > 0 && remainingDue > 0,
      payments,
    };
  }

  // Order is already Marked Paid: check if any exchange created an unpaid extra balance
  if (ledgerPaid >= grandTotal && grandTotal > 0) {
    return {
      grand_total: grandTotal,
      total_paid: ledgerPaid,
      remaining_due: 0,
      is_partial: false,
      payments,
    };
  }

  const extraDueFromExchange =
    exchanges.length > 0 ? Math.max(0, grandTotal - (Number(exchanges[0].previous_total) || 0)) : 0;
  const remainingDue = Math.max(0, Math.round((extraDueFromExchange - ledgerPaid) * 100) / 100);
  const totalPaid = Math.max(0, Math.round((grandTotal - remainingDue) * 100) / 100);
  return {
    grand_total: grandTotal,
    total_paid: totalPaid,
    remaining_due: remainingDue,
    is_partial: remainingDue > 0,
    payments,
  };
}

function computeDefaultOrderCodAmount(order: any, exchangeRow?: any): number {
  const isPaid = String(order?.payment_status || '').trim().toLowerCase() === 'paid';
  const ledger = computeOrderPaymentLedger(order);

  if (exchangeRow) {
    if (isPaid) {
      const extraPayable = Math.max(0, (Number(exchangeRow.new_total) || 0) - (Number(exchangeRow.previous_total) || 0));
      const extraCollected = Math.max(0, Number(exchangeRow.extra_collected) || 0);
      return Math.max(0, Math.round(Math.min(extraPayable - extraCollected, ledger.remaining_due)));
    }
    const baseRemaining = Math.max(0, Number(exchangeRow.new_total ?? order?.grand_total) || 0);
    return Math.max(0, Math.round(Math.min(baseRemaining, ledger.remaining_due)));
  }

  return Math.max(0, Math.round(ledger.remaining_due));
}

// Helper to create Pathao order (auto-issues/refreshes token on 401)
async function createPathaoOrderBackend(
  order: any,
  storeIdOverride?: string | number,
  options?: { merchantOrderId?: string; amountToCollect?: number; specialInstruction?: string }
) {
  const cfg = getPathaoEnvConfig();
  const resolvedStoreId = Number(storeIdOverride || cfg.storeId);
  if (!resolvedStoreId) {
    throw new Error('Missing Pathao Store ID. Please select a store or configure it in Settings.');
  }

  const shipping = parseShippingJson(order.shipping_address);
  const rawName = String(shipping.name || '').trim();
  const recipientName = rawName.length >= 3 ? rawName.slice(0, 100) : `${rawName || 'Customer'} Customer`.slice(0, 100);
  const recipientPhone = formatBdPhoneForCourier(shipping.phone);

  const addrParts = [
    shipping.address && shipping.address !== 'N/A' ? shipping.address : '',
    shipping.city,
    shipping.state,
  ]
    .map((p) => String(p || '').trim())
    .filter(Boolean);
  const dedupedAddr = addrParts.filter(
    (p, idx, arr) => arr.findIndex((x) => x.toLowerCase() === p.toLowerCase()) === idx
  );
  let recipientAddress = dedupedAddr.join(', ');
  if (recipientAddress.length < 10) {
    recipientAddress = [recipientAddress || 'Customer Address', 'Bangladesh'].filter(Boolean).join(', ');
  }

  const defaultCod = computeDefaultOrderCodAmount(order);
  const resolvedCod =
    options?.amountToCollect !== undefined ? Math.max(0, Math.round(Number(options.amountToCollect) || 0)) : defaultCod;

  const payload = {
    store_id: resolvedStoreId,
    merchant_order_id: String(options?.merchantOrderId || order.code || order.id),
    recipient_name: recipientName,
    recipient_phone: recipientPhone,
    recipient_address: recipientAddress.slice(0, 220),
    delivery_type: 48,
    item_type: 2,
    special_instruction: String(options?.specialInstruction || order.order_note || 'Standard Delivery').slice(0, 500),
    item_quantity: 1,
    item_weight: 0.5,
    amount_to_collect: resolvedCod,
  };

  const data = await pathaoRequest('/aladdin/api/v1/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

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

function isSteadfastPartialReturnStatus(rawStatus: any): boolean {
  const norm = String(rawStatus || '').trim().replace(/[\s_()-]+/g, ' ').toLowerCase();
  return norm.includes('partial');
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
  if (norm === 'partial delivered return proccessing' || norm === 'partial delivered return processing') {
    return { delivery_status: 'cancelled', steadfast_status: 'Partial Delivered (Return Processing)' };
  }
  if (norm === 'partial delivered return rider assigned') {
    return { delivery_status: 'cancelled', steadfast_status: 'Partial Delivered (Rider Returning)' };
  }
  if (norm === 'partial delivered return received') {
    return { delivery_status: 'cancelled', steadfast_status: 'Partial Delivered (Return Received)' };
  }
  if (norm.startsWith('partial delivered return')) {
    return { delivery_status: 'cancelled', steadfast_status: rawStatus };
  }
  if (norm === 'cancelled return proccessing' || norm === 'cancelled return processing') {
    return { delivery_status: 'cancelled', steadfast_status: 'Cancelled (Return Processing)' };
  }
  if (norm === 'cancelled return rider assigned') {
    return { delivery_status: 'cancelled', steadfast_status: 'Cancelled (Rider Returning)' };
  }
  if (norm === 'cancelled return received') {
    return { delivery_status: 'cancelled', steadfast_status: 'Cancelled (Return Received)' };
  }
  if (norm.startsWith('cancelled return')) {
    return { delivery_status: 'cancelled', steadfast_status: rawStatus };
  }
  if (s === 'exceptional') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Exceptional' };
  }
  if (s === 'unknown') {
    return { delivery_status: 'on_the_way', steadfast_status: 'Unknown' };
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
  const src = responseData?.data && typeof responseData.data === 'object' ? responseData.data : responseData;
  let order_status = src?.order_status ?? src?.order_status_slug ?? src?.status ?? '';
  if (order_status === null || order_status === undefined || order_status === 'null' || order_status === 'undefined') {
    order_status = '';
  }

  let payment_status = src?.payment_status ?? '';
  if (payment_status === null || payment_status === undefined || payment_status === 'null' || payment_status === 'undefined') {
    payment_status = '';
  }

  return {
    raw_status: String(order_status).trim(),
    lower_status: String(order_status).trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase(),
    payment_status: String(payment_status).trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase()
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
    const [rows] = await pool.query(`SELECT ${ORDER_COLUMNS} FROM \`orders\` ORDER BY id DESC`);
    return res.json({ data: rows, total: (rows as any[]).length });
  } catch (error: any) {
    console.error("Error fetching orders from MySQL database:", error);
    res.status(500).json({ error: error.message || "Database Error" });
  }
});

async function getSiteCustomerOrderHistory(normalizedPhone: string) {
  const core10 = normalizedPhone.slice(-10);
  const [rows]: any = await pool.query(
    `SELECT o.id, o.code, o.delivery_status, o.payment_status, o.grand_total, o.pathao_status, o.steadfast_status, o.shipping_address, o.created_at, u.phone AS user_phone
     FROM \`orders\` o
     LEFT JOIN \`users\` u ON u.id = o.user_id
     WHERE o.shipping_address LIKE ? OR u.phone LIKE ?
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT 200`,
    [`%${core10}%`, `%${core10}%`]
  );

  const matched = (rows || []).filter((r: any) => {
    const shipPhone = formatBdPhoneForCourier(parseShippingJson(r.shipping_address).phone || '');
    const usrPhone = formatBdPhoneForCourier(r.user_phone || '');
    return shipPhone === normalizedPhone || usrPhone === normalizedPhone;
  });

  let delivered = 0;
  let cancelled = 0;
  let active = 0;
  let totalSpent = 0;

  for (const r of matched) {
    const ds = String(r.delivery_status || 'pending').toLowerCase().trim();
    const ps = String(r.pathao_status || '').toLowerCase().trim();
    const ss = String(r.steadfast_status || '').toLowerCase().trim();

    if (
      ['cancel', 'cancelled'].includes(ds) ||
      ['return', 'returned', 'paid return'].includes(ps) ||
      ['return', 'returned', 'cancelled'].includes(ss) ||
      ss.includes('return')
    ) {
      cancelled += 1;
    } else if (
      ds === 'delivered' ||
      ps === 'delivered' ||
      ps === 'partial delivery' ||
      ss === 'delivered' ||
      (ss.startsWith('partial delivered') && !ss.includes('return'))
    ) {
      delivered += 1;
      totalSpent += Number(r.grand_total) || 0;
    } else {
      active += 1;
      totalSpent += Number(r.grand_total) || 0;
    }
  }

  return {
    total: matched.length,
    delivered,
    active,
    cancelled,
    total_spent: Math.round(totalSpent * 100) / 100,
    recent_orders: matched.slice(0, 5).map((r: any) => ({
      id: r.id,
      code: r.code,
      delivery_status: r.delivery_status,
      payment_status: r.payment_status,
      grand_total: Number(r.grand_total) || 0,
      created_at: r.created_at,
    })),
  };
}

// GET customer's previous order statuses on this site by phone (local DB only)
router.get('/customer-history/:phone', async (req, res) => {
  try {
    const normalizedPhone = formatBdPhoneForCourier(String(req.params.phone || ''));
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return res.json({ success: true, site_orders: { total: 0, delivered: 0, active: 0, cancelled: 0, total_spent: 0, recent_orders: [] } });
    }
    const siteOrders = await getSiteCustomerOrderHistory(normalizedPhone);
    res.json({ success: true, site_orders: siteOrders });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET Steadfast fraud score / customer delivery record + site previous order statuses by phone
router.get('/fraud-check/:phone', async (req, res) => {
  try {
    const sf = getSteadfastConfig();
    const normalizedPhone = formatBdPhoneForCourier(String(req.params.phone || ''));
    if (!/^01[3-9]\d{8}$/.test(normalizedPhone)) {
      return res.status(400).json({ error: 'Valid 11-digit BD mobile number (013–019) is required.' });
    }
    const [sfRes, siteOrders] = await Promise.all([
      fetch(`${sf.baseUrl}/fraud_check/score/${encodeURIComponent(normalizedPhone)}`, {
        method: 'GET',
        headers: {
          'Api-Key': sf.apiKey,
          'Secret-Key': sf.secretKey,
          'Content-Type': 'application/json',
        },
      }),
      getSiteCustomerOrderHistory(normalizedPhone),
    ]);
    const data: any = await sfRes.json();
    if (sfRes.status === 429) {
      return res.status(429).json({
        error: 'Steadfast fraud-check rate limit reached. Please try again shortly.',
        site_orders: siteOrders,
      });
    }
    if (!sfRes.ok || data?.status === 401 || data?.status === 403) {
      throw new Error(data?.message || 'Fraud check failed');
    }
    res.json({
      success: true,
      data: {
        phone: data.phone || normalizedPhone,
        delivery_ratio: data.delivery_ratio ?? null,
        cancellation_ratio: data.cancellation_ratio ?? null,
        volume_band: data.volume_band ?? null,
        volume_range: data.volume_range ?? null,
        delivered_count: data.delivered_count ?? null,
        cancelled_count: data.cancelled_count ?? null,
        total_reports: Number(data.total_reports) || 0,
        fraud_categories: data.fraud_categories && !Array.isArray(data.fraud_categories) ? data.fraud_categories : {},
        doubtful_reports: Boolean(data.doubtful_reports),
        scoring_disabled: Boolean(data.scoring_disabled ?? true),
        site_orders: siteOrders,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET Pathao merchant store list via live Pathao API
router.get('/pathao/stores', async (_req, res) => {
  try {
    const data = await pathaoRequest('/aladdin/api/v1/stores', { method: 'GET' });
    const stores = Array.isArray(data?.data?.data) ? data.data.data : [];
    res.json({ success: true, stores });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch Pathao stores' });
  }
});

// Safe image proxy for PDF canvas rendering of product thumbnails hosted on shakherhat.com
router.get('/proxy-image', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    const parsed = new URL(rawUrl);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.hostname !== 'shakherhat.com') {
      return res.status(400).json({ error: 'Invalid image host' });
    }
    const upstream = await fetch(parsed.toString());
    if (!upstream.ok) {
      return res.status(upstream.status).end();
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Image fetch failed' });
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

// Mark order as viewed in MySQL (`orders.viewed = 1`) when opened on the Order Detail page
router.post('/:id/mark-viewed', async (req, res) => {
  try {
    const orderId = req.params.id;
    const order = await fetchOrder(pool, orderId);
    if (Number(order.viewed) !== 1) {
      await pool.query('UPDATE `orders` SET `viewed` = 1 WHERE `id` = ?', [order.id]);
    }
    res.json({ success: true, id: order.id, viewed: 1 });
  } catch (error: any) {
    res.status(404).json({ error: error.message || 'Order not found in database' });
  }
});

// Shared idempotent helper to restore `order_details` quantities back to `products.current_stock`
async function restoreOrderStockIfNeeded(connection: any, orderId: number | string) {
  const db = getDb();
  const alreadyRestored = db
    .prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')")
    .get(String(orderId));

  if (alreadyRestored) {
    return { restored: false, alreadyRestored: true, restoredItems: [] as { product_id: number; qty: number }[] };
  }

  const [detailRows]: any = await connection.query(
    'SELECT product_id, variation, quantity FROM `order_details` WHERE `order_id` = ?',
    [orderId]
  );

  const qtyMap = new Map<number, number>();
  const variantMap = new Map<string, { product_id: number; variant: string; qty: number }>();
  for (const d of detailRows) {
    const pid = Number(d.product_id);
    const qty = Number(d.quantity) || 0;
    const variantName = String(d.variation || '').trim();
    if (pid && qty > 0) {
      qtyMap.set(pid, (qtyMap.get(pid) || 0) + qty);
      const vKey = `${pid}::${variantName.toLowerCase()}`;
      const existing = variantMap.get(vKey);
      if (existing) {
        existing.qty += qty;
      } else {
        variantMap.set(vKey, { product_id: pid, variant: variantName, qty });
      }
    }
  }

  const now = getCurrentDateTime();
  const restoredItems: { product_id: number; qty: number }[] = [];
  for (const [pid, qty] of qtyMap.entries()) {
    await connection.query(
      'UPDATE `products` SET `current_stock` = `current_stock` + ?, `updated_at` = ? WHERE `id` = ?',
      [qty, now, pid]
    );
    restoredItems.push({ product_id: pid, qty });
  }

  for (const v of variantMap.values()) {
    await adjustProductStockVariant(connection, v.product_id, v.variant, v.qty, now);
  }

  return { restored: true, alreadyRestored: false, restoredItems };
}

async function adjustProductStockVariant(
  connection: any,
  productId: number,
  variation: string,
  delta: number,
  now: string
) {
  if (!productId || !delta) return;
  const variantStr = String(variation || '').trim();
  if (variantStr && variantStr !== 'Standard') {
    await connection.query(
      'UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?',
      [delta, now, productId, variantStr]
    );
  } else {
    await connection.query(
      "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
      [delta, now, productId]
    );
  }
}

function recordStockRestoredEvent(
  orderId: number | string,
  restoredItems: { product_id: number; qty: number }[],
  note: string,
  eventType: 'restored' | 'partial_restored' = 'restored'
) {
  const db = getDb();
  db.prepare(
    'INSERT INTO order_stock_events (order_id, event_type, items_json, note) VALUES (?, ?, ?, ?)'
  ).run(String(orderId), eventType, JSON.stringify(restoredItems), note);
}

// POST sync live Pathao status
router.post('/:id/sync-pathao', async (req, res) => {
  try {
    const consignment_id = req.body.consignment_id;
    if (!consignment_id) {
      return res.status(400).json({ error: 'Missing consignment_id' });
    }

    const order = await fetchOrder(pool, req.params.id);
    const data = await fetchPathaoStatusBackend(consignment_id);
    const mapped = mapCourierStatus(order, data?.data || data);
    return res.json({ ...data, mapped_delivery_status: mapped.delivery_status });
  } catch (error: any) {
    console.error('Sync Pathao Error:', error);
    res.status(500).json({ error: error.message });
  }
});

function extractServerLocalCalendarDate(raw: any): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m) return m[1];
  }
  const d = raw instanceof Date ? raw : new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return getLocalDateString(d);
}

function getOrderItemEditEligibility(order: any): { allowed: boolean; reason?: string } {
  const ds = String(order?.delivery_status || '').toLowerCase().trim();
  const isCourierBooked = Boolean(
    String(order?.pathao_consignment_id || '').trim() ||
      String(order?.steadfast_consignment_id || '').trim() ||
      String(order?.steadfast_tracking_code || '').trim()
  );

  let bookedRaw: any = order?.created_at;
  try {
    const history =
      typeof order?.delivery_status_update_datetime === 'string' && order.delivery_status_update_datetime.trim()
        ? JSON.parse(order.delivery_status_update_datetime)
        : order?.delivery_status_update_datetime;
    if (history && typeof history === 'object' && history.courier_booked) {
      bookedRaw = history.courier_booked;
    }
  } catch {
    // fallback to created_at
  }

  const bookedDate = extractServerLocalCalendarDate(bookedRaw);
  const todayDate = getLocalDateString(new Date());

  if (['delivered', 'cancelled'].includes(ds)) {
    return { allowed: false, reason: `Order is already ${ds}. Item editing is locked — use Exchange instead.` };
  }
  if (isCourierBooked && bookedDate && bookedDate !== todayDate) {
    return {
      allowed: false,
      reason: `Order was booked with courier on ${bookedDate}. Items can only be edited before booking or on the same day — please use Exchange instead.`,
    };
  }
  return { allowed: true };
}

// POST manual consignment ID update in MySQL orders table
router.post('/:id/manual-consignment', async (req, res) => {
  const orderId = req.params.id;
  const { consignment_id } = req.body;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });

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
  const requestedStoreId = req.body?.store_id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    if (String(order.delivery_status || '').trim().toLowerCase() === 'delivered') {
      await connection.rollback();
      return res.status(400).json({ error: 'Order is delivered and cannot be booked to Pathao.' });
    }

    // Call real Pathao API
    const pathaoData = await createPathaoOrderBackend(order, requestedStoreId);
    const consignmentId = pathaoData.consignment_id;
    const deliveryFee = Number(pathaoData.delivery_fee) || 0;
    const pathaoStatus = String(pathaoData.order_status || 'Pending');
    const now = getCurrentDateTime();

    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });

    await updateDatabase(connection, order.id, {
      pathao_consignment_id: consignmentId,
      shipping_method: 'pathao',
      delivery_status: 'confirmed',
      pathao_status: pathaoStatus,
      pathao_delivery_fee: deliveryFee,
      delivery_status_update_datetime: newDatesJson
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    // Save Pathao store_id & delivery_fee in SQLite order_expenses so store origin (Savar/Ashuganj) is preserved
    try {
      const cfg = getPathaoEnvConfig();
      const savedStoreId = String(requestedStoreId || cfg.storeId || '');
      const db = getDb();
      const feeDefaults = getCourierFeeDefaults(db);
      const autoCod = computeAutoCodCommission({
        provider: 'pathao',
        outcome: 'active',
        grandTotal: Number(order.grand_total) || 0,
        deliveryFee,
        customerPaidDeliveryFee: 0,
        commissionPct: feeDefaults.cod_commission_pct,
      });
      db.prepare(`
        INSERT INTO order_expenses (
          order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
          customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, pathao_store_id, updated_at
        )
        VALUES (?, 'pathao', ?, 0, ?, 0, 0, ?, 0, 0, 0, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(order_id) DO UPDATE SET
          courier_provider = 'pathao',
          delivery_fee = CASE WHEN excluded.delivery_fee > 0 THEN excluded.delivery_fee ELSE order_expenses.delivery_fee END,
          pathao_store_id = CASE WHEN excluded.pathao_store_id != '' THEN excluded.pathao_store_id ELSE order_expenses.pathao_store_id END,
          updated_at = CURRENT_TIMESTAMP
      `).run(String(order.id), deliveryFee, autoCod, feeDefaults.packaging_cost, savedStoreId);
    } catch {
      // Non-fatal SQLite expense seed error
    }

    stampLatestExchangeCourierBooking(order.id, {
      provider: 'pathao',
      consignmentId: String(consignmentId || ''),
      trackingCode: String(verifiedOrder?.tracking_code || ''),
      status: pathaoStatus,
      deliveryFee,
    });

    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_PATHAO',
      'SUCCESS',
      `Order #${order.code} (Store ${requestedStoreId || 'default'}) -> CID: ${consignmentId}`
    );

    res.json({
      success: true,
      consignment_id: verifiedOrder.pathao_consignment_id,
      delivery_fee: verifiedOrder.pathao_delivery_fee,
      updated_dates: JSON.parse(newDatesJson),
      order: verifiedOrder
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    try {
      getDb().prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
        'SEND_PATHAO',
        'ERROR',
        err.message
      );
    } catch {
      // ignore SQLite log failure
    }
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
    const currentPayment = String(order.payment_status || '').trim().toLowerCase();
    const nextPayment = String(paymentStatus || '').trim().toLowerCase();
    if (currentPayment === 'paid' && nextPayment !== 'paid') {
      await connection.rollback();
      return res.status(400).json({ error: 'Payment status is already paid and cannot be changed.' });
    }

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
    const restoreStock = req.body.restore_stock === true;
    await updateDatabase(connection, order.id, {
      pathao_status: mapped.pathao_status,
      delivery_status: mapped.delivery_status,
      payment_status: mapped.payment_status,
      delivered_date: mapped.delivered_date,
      delivery_status_update_datetime: newDatesJson
    });

    const now = getCurrentDateTime();
    await connection.query(
      'UPDATE `order_details` SET `delivery_status` = ?, `payment_status` = ?, `updated_at` = ? WHERE `order_id` = ?',
      [mapped.delivery_status, mapped.payment_status, now, order.id]
    );

    let stockResult = { restored: false, alreadyRestored: false, restoredItems: [] as { product_id: number; qty: number }[] };
    if (mapped.delivery_status === 'cancelled' && restoreStock) {
      stockResult = await restoreOrderStockIfNeeded(connection, order.id);
    }

    const returnRes = req.body.return_resolution;
    const hasPathaoReturnRes =
      mapped.delivery_status === 'cancelled' && returnRes && typeof returnRes === 'object';

    if (hasPathaoReturnRes && returnRes.customer_paid_delivery_fee !== undefined && Number(returnRes.customer_paid_delivery_fee) > 0) {
      await syncCancelledOrderShippingInMysql(connection, order, Math.max(0, Number(returnRes.customer_paid_delivery_fee) || 0), now);
    }

    // COMMIT
    await connection.commit();

    if (hasPathaoReturnRes) {
      const db = getDb();
      const feeDefaults = getCourierFeeDefaults(db);
      const existingExp = db.prepare('SELECT * FROM order_expenses WHERE order_id = ?').get(String(order.id)) as any;
      const pDelivery = Math.max(
        0,
        Number(returnRes.delivery_fee ?? pathaoResponseData?.delivery_fee ?? order.pathao_delivery_fee ?? existingExp?.delivery_fee) || 0
      );
      const pReturn = Math.max(
        0,
        returnRes.return_fee !== undefined && returnRes.return_fee !== null && String(returnRes.return_fee).trim() !== ''
          ? Number(returnRes.return_fee) || 0
          : pDelivery > 0 && pDelivery < 110
            ? Math.round(pDelivery * 0.5 * 100) / 100
            : Math.max(feeDefaults.pathao_return_fee, Math.round(pDelivery * 0.5 * 100) / 100)
      );
      const pCustomerPaid = Math.max(0, Number(returnRes.customer_paid_delivery_fee) || 0);
      const pPackaging = Math.max(0, Number(returnRes.packaging_cost ?? existingExp?.packaging_cost) || 0);
      const pCod = computeAutoCodCommission({
        provider: 'pathao',
        outcome: 'returned',
        grandTotal: Number(order.grand_total) || 0,
        deliveryFee: pDelivery,
        customerPaidDeliveryFee: pCustomerPaid,
        commissionPct: feeDefaults.cod_commission_pct,
      });
      db.prepare(`
        INSERT INTO order_expenses (
          order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
          customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, pathao_store_id, updated_at
        )
        VALUES (?, 'pathao', ?, ?, ?, 0, ?, ?, ?, 1, 1, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(order_id) DO UPDATE SET
          courier_provider = 'pathao',
          delivery_fee = excluded.delivery_fee,
          return_fee = excluded.return_fee,
          cod_commission = excluded.cod_commission,
          cod_commission_manual = 0,
          customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
          packaging_cost = excluded.packaging_cost,
          is_return_loss = 1,
          is_manual = 1,
          updated_at = CURRENT_TIMESTAMP
      `).run(
        String(order.id),
        pDelivery,
        pReturn,
        pCod,
        pCustomerPaid,
        pPackaging,
        Number(existingExp?.other_cost) || 0,
        String(existingExp?.pathao_store_id || '')
      );
    }

    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Pathao sync (${mapped.pathao_status}) restored stock.`);
    }

    // VERIFY
    const verifiedOrder = await verifyDatabase(connection, order.id);

    return res.json({
      success: true,
      message: 'Order status and payment_status updated successfully in database.',
      order: verifiedOrder,
      updated_dates: JSON.parse(newDatesJson),
      delivery_status: verifiedOrder.delivery_status,
      payment_status: verifiedOrder.payment_status,
      pathao_status: verifiedOrder.pathao_status,
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems,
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
      `SELECT od.*, p.name AS product_name, p.barcode AS product_barcode, p.unit_price AS catalog_price, p.purchase_price, p.current_stock, p.variations AS product_variations,
              u.file_name AS thumbnail_file_name
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       WHERE od.order_id = ?
       ORDER BY od.id ASC`,
      [order.id]
    );

    const productIds = Array.from(new Set(items.map((i: any) => i.product_id).filter(Boolean)));
    const stocksByProduct: Record<number, string[]> = {};
    const stockMetaByProduct: Record<number, { variant: string; sku: string; qty: number; variant_image_file_name: string | null }[]> = {};
    if (productIds.length > 0) {
      const placeholders = productIds.map(() => '?').join(',');
      const [stockRows]: any = await pool.query(
        `SELECT ps.product_id, ps.variant, ps.sku, ps.qty, ps_u.file_name AS variant_image_file_name
         FROM \`product_stocks\` ps
         LEFT JOIN \`uploads\` ps_u ON ps_u.id = ps.image
         WHERE ps.product_id IN (${placeholders})`,
        productIds
      );
      for (const s of stockRows) {
        if (!stocksByProduct[s.product_id]) stocksByProduct[s.product_id] = [];
        if (!stockMetaByProduct[s.product_id]) stockMetaByProduct[s.product_id] = [];
        if (s.variant) stocksByProduct[s.product_id].push(s.variant);
        stockMetaByProduct[s.product_id].push({
          variant: String(s.variant || '').trim(),
          sku: String(s.sku || '').trim(),
          qty: Number(s.qty) || 0,
          variant_image_file_name: s.variant_image_file_name || null,
        });
      }
    }

    const enriched = items.map((item: any) => {
      const metaList = stockMetaByProduct[item.product_id] || [];
      const itemVar = String(item.variation || '').trim().toLowerCase();
      const matchedStock =
        metaList.find((m) => m.variant.toLowerCase() === itemVar) ||
        (metaList.length === 1 ? metaList[0] : undefined);
      const imageFile = matchedStock?.variant_image_file_name || item.thumbnail_file_name;

      return {
        ...item,
        sku: matchedStock?.sku || item.product_barcode || '',
        thumbnail_url: buildUploadUrl(imageFile),
        available_stock: matchedStock ? matchedStock.qty : Number(item.current_stock) || 0,
        available_variation_stocks: metaList.length > 0
          ? metaList.map((m) => ({ variant: m.variant || 'Standard', qty: m.qty }))
          : [{ variant: item.variation || 'Standard', qty: Number(item.current_stock) || 0 }],
        available_variations: stocksByProduct[item.product_id]?.length
          ? stocksByProduct[item.product_id]
          : item.variation
            ? [item.variation]
            : ['Standard'],
      };
    });

    const db = getDb();
    const editHistory = db
      .prepare('SELECT * FROM order_item_edit_history WHERE order_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(String(order.id));
    const alreadyStockRestored = Boolean(
      db
        .prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')")
        .get(String(order.id))
    );

    res.json({
      success: true,
      order_id: order.id,
      items: enriched,
      edit_history: editHistory,
      already_stock_restored: alreadyStockRestored,
    });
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
    const eligibility = getOrderItemEditEligibility(order);
    if (!eligibility.allowed) {
      await connection.rollback();
      return res.status(403).json({ error: eligibility.reason || 'Order items cannot be edited; please use Exchange.' });
    }
    const [existingRows]: any = await connection.query(
      'SELECT * FROM `order_details` WHERE `order_id` = ?',
      [order.id]
    );

    const stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, incomingItems, getCurrentDateTime());

    // Preserve existing order-level shipping_cost if caller didn't supply explicit shipping override
    const previousShipping = existingRows.reduce((sum: number, r: any) => sum + (Number(r.shipping_cost) || 0), 0);
    const hasExplicitShippingTotal = req.body?.shipping_total !== undefined && req.body?.shipping_total !== null;
    const hasPerItemShipping = incomingItems.some((it: any) => it.shipping_cost !== undefined);
    const orderShippingTotal = hasExplicitShippingTotal
      ? Math.max(0, Number(req.body.shipping_total) || 0)
      : hasPerItemShipping
        ? incomingItems.reduce((sum: number, it: any) => sum + (Number(it.shipping_cost) || 0), 0)
        : previousShipping;

    // Replace order_details lines cleanly inside transaction
    const existingById = new Map<number, any>(existingRows.map((r: any) => [Number(r.id), r]));
    const keptIds = new Set<number>();
    const now = getCurrentDateTime();
    let newGrossTotal = 0;
    let itemCouponTotal = 0;

    for (let idx = 0; idx < incomingItems.length; idx++) {
      const item = incomingItems[idx];
      const qty = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Math.max(0, Number(item.price) || 0);
      const lineTotal = unitPrice * qty;
      const existingId = item.order_detail_id ? Number(item.order_detail_id) : null;
      const existingRow = existingId ? existingById.get(existingId) : null;
      const shippingCost = hasExplicitShippingTotal
        ? idx === 0
          ? orderShippingTotal
          : 0
        : item.shipping_cost !== undefined
          ? Math.max(0, Number(item.shipping_cost) || 0)
          : idx === 0
            ? orderShippingTotal
            : 0;
      const tax = item.tax !== undefined ? Number(item.tax) || 0 : Number(existingRow?.tax) || 0;
      const couponDiscount =
        item.coupon_discount !== undefined ? Number(item.coupon_discount) || 0 : Number(existingRow?.coupon_discount) || 0;
      newGrossTotal += lineTotal + shippingCost + tax;
      itemCouponTotal += couponDiscount;

      if (existingId && existingRow) {
        keptIds.add(existingId);
        await connection.query(
          `UPDATE \`order_details\`
           SET \`product_id\` = ?, \`variation\` = ?, \`price\` = ?, \`shipping_cost\` = ?, \`tax\` = ?, \`coupon_discount\` = ?, \`quantity\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ? AND \`order_id\` = ?`,
          [Number(item.product_id), item.variation || null, lineTotal, shippingCost, tax, couponDiscount, qty, now, existingId, order.id]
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
    const effectiveDiscount =
      orderCoupon > 0 && itemCouponTotal > 0 ? Math.max(orderCoupon, itemCouponTotal) : orderCoupon + itemCouponTotal;
    const newGrandTotal = Math.max(0, newGrossTotal - effectiveDiscount);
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
    res.status(err?.message?.includes('Insufficient stock') ? 400 : 500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// DELETE order (removes order & order_details inside MySQL transaction, restoring stock if not already restored)
router.delete('/:id', async (req, res) => {
  const orderId = req.params.id;
  const restoreStock = req.body?.restore_stock !== false;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    const stockResult = restoreStock
      ? await restoreOrderStockIfNeeded(connection, order.id)
      : { restored: false, alreadyRestored: false, restoredItems: [] as { product_id: number; qty: number }[] };

    await connection.query('DELETE FROM `order_details` WHERE `order_id` = ?', [order.id]);
    await connection.query('DELETE FROM `orders` WHERE `id` = ?', [order.id]);

    await connection.commit();

    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Order #${order.code} deleted; stock restored.`);
    }

    res.json({
      success: true,
      deleted_id: order.id,
      stock_restored: stockResult.restored,
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Delete Order Error:', err);
    res.status(err.message?.includes('not found') ? 404 : 500).json({ error: err.message });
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
    const currentDelivery = String(order.delivery_status || '').trim().toLowerCase();
    if ((currentDelivery === 'delivered' || currentDelivery === 'cancelled') && nextStatus !== currentDelivery) {
      await connection.rollback();
      return res.status(400).json({ error: `Delivery status is ${currentDelivery} and cannot be changed.` });
    }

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

// PUT update order detail header fields (payment_status, delivery_status, shipping_method, tracking_code)
router.put('/:id/details', async (req, res) => {
  const orderId = req.params.id;
  const { payment_status, delivery_status, shipping_method, tracking_code } = req.body || {};

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const currentDelivery = String(order.delivery_status || '').trim().toLowerCase();
    const currentPayment = String(order.payment_status || '').trim().toLowerCase();

    const now = getCurrentDateTime();
    const updates: Record<string, any> = {};

    let normalizedDelivery: string | null = null;
    if (typeof delivery_status === 'string' && delivery_status.trim()) {
      normalizedDelivery = delivery_status.trim().toLowerCase();
      if ((currentDelivery === 'delivered' || currentDelivery === 'cancelled') && normalizedDelivery !== currentDelivery) {
        await connection.rollback();
        return res.status(400).json({ error: `Delivery status is ${currentDelivery} and cannot be changed.` });
      }
      updates.delivery_status = normalizedDelivery;
      updates.delivery_status_update_datetime = mergeDeliveryHistory(order.delivery_status_update_datetime, {
        [normalizedDelivery]: now,
      });
      if (normalizedDelivery === 'delivered' && (!order.delivered_date || order.delivered_date === 'null')) {
        updates.delivered_date = now;
      }
    }

    let normalizedPayment: string | null = null;
    if (typeof payment_status === 'string' && payment_status.trim()) {
      normalizedPayment = payment_status.trim().toLowerCase() === 'paid' ? 'paid' : 'unpaid';
      if (currentPayment === 'paid' && normalizedPayment !== 'paid') {
        await connection.rollback();
        return res.status(400).json({ error: 'Payment status is already paid and cannot be changed.' });
      }
      updates.payment_status = normalizedPayment;
    }

    if (shipping_method !== undefined) {
      const cleanedMethod = String(shipping_method || '').trim();
      if (currentDelivery === 'delivered' && cleanedMethod !== String(order.shipping_method || '').trim()) {
        await connection.rollback();
        return res.status(400).json({ error: 'Order is delivered and shipping system cannot be changed.' });
      }
      updates.shipping_method = cleanedMethod || null;
    }

    if (tracking_code !== undefined) {
      const cleanedTracking = String(tracking_code || '').trim();
      if (currentDelivery === 'delivered' && cleanedTracking !== String(order.tracking_code || '').trim()) {
        await connection.rollback();
        return res.status(400).json({ error: 'Order is delivered and tracking code cannot be changed.' });
      }
      updates.tracking_code = cleanedTracking || null;
    }

    if (Object.keys(updates).length > 0) {
      await updateDatabase(connection, order.id, updates);
    }

    if (normalizedDelivery || normalizedPayment) {
      const detailSets: string[] = [];
      const detailVals: any[] = [];
      if (normalizedDelivery) {
        detailSets.push('`delivery_status` = ?');
        detailVals.push(normalizedDelivery);
      }
      if (normalizedPayment) {
        detailSets.push('`payment_status` = ?');
        detailVals.push(normalizedPayment);
      }
      detailSets.push('`updated_at` = ?');
      detailVals.push(now, order.id);
      await connection.query(
        `UPDATE \`order_details\` SET ${detailSets.join(', ')} WHERE \`order_id\` = ?`,
        detailVals
      );
    }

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
    const currentDelivery = String(order.delivery_status || '').trim().toLowerCase();
    if (currentDelivery === 'delivered') {
      await connection.rollback();
      return res.status(400).json({ error: 'Delivered order status cannot be changed.' });
    }

    const now = getCurrentDateTime();

    const stockResult = restoreStock
      ? await restoreOrderStockIfNeeded(connection, order.id)
      : { restored: false, alreadyRestored: false, restoredItems: [] as { product_id: number; qty: number }[] };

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

    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, 'Order cancelled without deletion; stock restored.');
    }

    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({
      success: true,
      order: verifiedOrder,
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems,
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Cancel Order Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

async function createSteadfastOrderBackend(
  order: any,
  options?: {
    invoice?: string;
    codAmount?: number;
    note?: string;
    exchange?: boolean;
    itemDescription?: string;
    totalLot?: number;
    alternativePhone?: string;
    recipientEmail?: string;
  }
) {
  const sf = getSteadfastConfig();
  const shipping = parseShippingJson(order.shipping_address);
  const defaultCod = computeDefaultOrderCodAmount(order);
  const resolvedCod =
    options?.codAmount !== undefined ? Math.max(0, Math.round(Number(options.codAmount) || 0)) : defaultCod;

  let itemDescription = options?.itemDescription ? String(options.itemDescription).trim() : '';
  let totalLot = options?.totalLot !== undefined ? Math.max(1, Number(options.totalLot) || 1) : 0;
  if ((!itemDescription || !totalLot) && order?.id) {
    try {
      const [detailRows]: any = await pool.query(
        `SELECT od.variation, od.quantity, p.name AS product_name
         FROM \`order_details\` od
         LEFT JOIN \`products\` p ON p.id = od.product_id
         WHERE od.order_id = ?`,
        [order.id]
      );
      if (Array.isArray(detailRows) && detailRows.length > 0) {
        if (!totalLot) {
          totalLot = Math.max(1, detailRows.reduce((s: number, r: any) => s + (Number(r.quantity) || 0), 0));
        }
        if (!itemDescription) {
          itemDescription = detailRows
            .map((r: any) => `${r.product_name || 'Item'}${r.variation ? ` (${r.variation})` : ''} x${Number(r.quantity) || 1}`)
            .join(', ');
        }
      }
    } catch {
      // ignore description lookup errors
    }
  }

  const rawInvoice = String(options?.invoice || order.code || order.id).replace(/[^a-zA-Z0-9_-]/g, '-');
  const phone = formatBdPhoneForCourier(shipping.phone || '');
  const altPhoneRaw = String(options?.alternativePhone || '').trim();
  const altPhone = /^01[3-9]\d{8}$/.test(formatBdPhoneForCourier(altPhoneRaw)) && altPhoneRaw ? formatBdPhoneForCourier(altPhoneRaw) : '';
  const emailRaw = String(options?.recipientEmail || shipping.email || '').trim();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : '';

  const payload: Record<string, any> = {
    invoice: sanitizeSteadfastText(rawInvoice, 100),
    recipient_name: sanitizeSteadfastText(shipping.name || 'Customer', 100),
    recipient_phone: sanitizeSteadfastText(phone, 40),
    recipient_address: sanitizeSteadfastText(shipping.address || 'Dhaka, Bangladesh', 490),
    cod_amount: Math.min(1000000, Math.max(0, resolvedCod)),
    note: sanitizeSteadfastText(options?.note || order.order_note || '', 480),
    total_lot: totalLot || 1,
  };
  if (itemDescription) {
    payload.item_description = sanitizeSteadfastText(itemDescription, 255);
  }
  if (options?.exchange) {
    payload.exchange = true;
  }
  if (altPhone && altPhone !== phone) {
    payload.alternative_phone = altPhone;
  }
  if (validEmail) {
    payload.recipient_email = validEmail;
  }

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
    if (sfData?.code === 'SERVICE_TEMPORARILY_SUSPENDED') {
      throw new Error(`Steadfast delivery temporarily suspended to destination: ${sfData?.message || 'Service disruption'}`);
    }
    if (sfData?.errors && typeof sfData.errors === 'object') {
      const errList = Object.values(sfData.errors).flat().map((v) => String(v || '').trim()).filter(Boolean);
      if (errList.length > 0) throw new Error(errList.join(' '));
    }
    throw new Error(sfData?.message || 'Failed to create Steadfast consignment');
  }
  return {
    ...(sfData.consignment || {}),
    service_alert: sfData.service_alert || null,
  };
}

// POST book order with Steadfast Courier
router.post('/:id/send-steadfast', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    if (String(order.delivery_status || '').trim().toLowerCase() === 'delivered') {
      await connection.rollback();
      return res.status(400).json({ error: 'Order is delivered and cannot be booked to Steadfast.' });
    }

    const consignment = await createSteadfastOrderBackend(order);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });

    await updateDatabase(connection, order.id, {
      steadfast_consignment_id: String(consignment.consignment_id || ''),
      steadfast_tracking_code: String(consignment.tracking_code || ''),
      steadfast_status: String(consignment.status || 'in_review'),
      shipping_method: 'steadfast',
      delivery_status: 'confirmed',
      delivery_status_update_datetime: newDatesJson,
    });
    await connection.query(
      "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
      [now, order.id]
    );

    await connection.commit();
    const verifiedOrder = await verifyDatabase(connection, order.id);

    stampLatestExchangeCourierBooking(order.id, {
      provider: 'steadfast',
      consignmentId: String(consignment.consignment_id || ''),
      trackingCode: String(consignment.tracking_code || ''),
      status: String(consignment.status || 'in_review'),
      deliveryFee: 0,
    });

    const db = getDb();
    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      'SEND_STEADFAST',
      'SUCCESS',
      `Order #${order.code} -> CID: ${consignment.consignment_id}`
    );

    res.json({ success: true, consignment, service_alert: consignment.service_alert || null, order: verifiedOrder });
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

// GET Steadfast parcel tracking timeline by invoice
router.get('/:id/steadfast-trackings', async (req, res) => {
  try {
    const sf = getSteadfastConfig();
    const order = await fetchOrder(pool, req.params.id);
    const invoice = String(req.query.invoice || order.code || order.id).trim();
    const sfRes = await fetch(`${sf.baseUrl}/trackings_by_invoice/${encodeURIComponent(invoice)}`, {
      method: 'GET',
      headers: {
        'Api-Key': sf.apiKey,
        'Secret-Key': sf.secretKey,
        'Content-Type': 'application/json',
      },
    });
    const rawText = await sfRes.text();
    let data: any = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch {
      data = { message: rawText };
    }
    if (!sfRes.ok || data?.status === 401 || data?.status === 403 || !data || typeof data.tracking === 'undefined') {
      const msg = String(data?.message || rawText || 'Tracking timeline not found for this invoice.');
      return res.status(sfRes.status >= 400 ? sfRes.status : 404).json({
        error: msg.includes('Unauthorized')
          ? `Steadfast tracking unavailable for invoice ${invoice} (booked outside this API key or invoice mismatch).`
          : msg,
      });
    }
    res.json({
      success: true,
      invoice,
      tracking: Array.isArray(data?.tracking) ? data.tracking : [],
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Shared helper to query Steadfast live status
async function fetchSteadfastLiveStatus(order: any, inputCid?: string, inputTracking?: string) {
  const sf = getSteadfastConfig();
  const cid = String(inputCid || order.steadfast_consignment_id || '').trim();
  const trackingCode = String(inputTracking || order.steadfast_tracking_code || '').trim();
  const invoiceCode = String(order.code || '').trim();

  if (!cid && !trackingCode && !invoiceCode) {
    throw new Error('Provide a Steadfast Consignment ID, Tracking Code, or Order Invoice.');
  }

  const endpoint = cid
    ? `${sf.baseUrl}/status_with_return_status_by_cid/${encodeURIComponent(cid)}`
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

  const rawStatus = String(sfData.return_status || sfData.delivery_status || '');
  const mapped = mapSteadfastStatus(rawStatus);
  return {
    rawStatus,
    mapped,
    consignmentId: cid || (sfData.consignment_id ? String(sfData.consignment_id) : order.steadfast_consignment_id || ''),
    trackingCode: trackingCode || (sfData.tracking_code ? String(sfData.tracking_code) : order.steadfast_tracking_code || ''),
    sfData,
  };
}

// Shared helper to commit Steadfast mapped status inside an active transaction
async function commitSteadfastStatusUpdate(
  connection: any,
  order: any,
  rawStatus: string,
  consignmentId?: string,
  trackingCode?: string
) {
  const mapped = mapSteadfastStatus(rawStatus);
  const now = getCurrentDateTime();
  const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, {
    [mapped.delivery_status]: now,
  });

  const updates: Record<string, any> = {
    steadfast_consignment_id: consignmentId || order.steadfast_consignment_id,
    steadfast_tracking_code: trackingCode || order.steadfast_tracking_code,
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
  return { mapped, newDatesJson };
}

// POST attach manual Steadfast consignment ID when none exists yet
router.post('/:id/steadfast-consignment', async (req, res) => {
  const orderId = req.params.id;
  const consignmentId = String(req.body.consignment_id || '').trim();
  if (!consignmentId) {
    return res.status(400).json({ error: 'Missing consignment_id' });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const now = getCurrentDateTime();
    const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now, courier_booked: now });
    await updateDatabase(connection, order.id, {
      steadfast_consignment_id: consignmentId,
      shipping_method: 'steadfast',
      delivery_status_update_datetime: newDatesJson,
    });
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

// POST sync Steadfast status (supports `preview_only: true` for review-then-update confirmation)
router.post('/:id/sync-steadfast', async (req, res) => {
  const orderId = req.params.id;
  const previewOnly = Boolean(req.body.preview_only);
  const connection = await pool.getConnection();

  try {
    const order = await fetchOrder(connection, orderId);
    const live = await fetchSteadfastLiveStatus(order, req.body.consignment_id, req.body.tracking_code);
    const requiresPartialResolution = isSteadfastPartialReturnStatus(live.rawStatus);

    if (previewOnly || (requiresPartialResolution && req.body.auto_commit !== true)) {
      return res.json({
        success: true,
        preview_only: true,
        requires_partial_resolution: requiresPartialResolution,
        live_status: live.rawStatus,
        mapped: live.mapped,
        consignment_id: live.consignmentId,
        tracking_code: live.trackingCode,
      });
    }

    await connection.beginTransaction();
    await commitSteadfastStatusUpdate(connection, order, live.rawStatus, live.consignmentId, live.trackingCode);
    await connection.commit();

    const verifiedOrder = await verifyDatabase(connection, order.id);
    res.json({ success: true, live_status: live.rawStatus, order: verifiedOrder });
  } catch (err: any) {
    if (connection) await connection.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// PUT confirmed Steadfast status update in ONE transaction
router.put('/:id/steadfast-status', async (req, res) => {
  const orderId = req.params.id;
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);
    const incoming = req.body.steadfast_data;

    let rawStatus = incoming?.live_status;
    let cid = incoming?.consignment_id;
    let tracking = incoming?.tracking_code;

    if (!rawStatus) {
      const live = await fetchSteadfastLiveStatus(order);
      rawStatus = live.rawStatus;
      cid = live.consignmentId;
      tracking = live.trackingCode;
    }

    const restoreStock = req.body.restore_stock === true;
    const partialResolution = req.body.partial_resolution;

    if (isSteadfastPartialReturnStatus(rawStatus) && partialResolution && typeof partialResolution === 'object') {
      const [existingRows]: any = await connection.query(
        `SELECT od.*, p.name AS product_name
         FROM \`order_details\` od
         LEFT JOIN \`products\` p ON p.id = od.product_id
         WHERE od.order_id = ?
         ORDER BY od.id ASC`,
        [order.id]
      );

      const keptByDetailId = new Map<number, number>();
      const rawItems = Array.isArray(partialResolution.items) ? partialResolution.items : [];
      for (const item of rawItems) {
        if (item?.order_detail_id !== undefined) {
          keptByDetailId.set(Number(item.order_detail_id), Math.max(0, Math.floor(Number(item.kept_qty) || 0)));
        }
      }

      const resolvedKeptRows = existingRows
        .map((r: any) => {
          const origQty = Math.max(1, Number(r.quantity) || 1);
          const requestedKept = keptByDetailId.has(Number(r.id)) ? keptByDetailId.get(Number(r.id))! : 0;
          const keptQty = Math.min(origQty, Math.max(0, requestedKept));
          return { row: r, origQty, keptQty };
        })
        .filter((x: any) => x.keptQty > 0);

      const totalKeptQty = resolvedKeptRows.reduce((sum: number, x: any) => sum + x.keptQty, 0);
      const isPartialDelivery = partialResolution.mode !== 'return_all' && totalKeptQty > 0;
      const previousShippingTotal = existingRows.reduce((sum: number, r: any) => sum + (Number(r.shipping_cost) || 0), 0);
      const hasDeliveryChargeOverride =
        partialResolution.delivery_charge !== undefined &&
        partialResolution.delivery_charge !== null &&
        String(partialResolution.delivery_charge).trim() !== '';
      const deliveryCharge = hasDeliveryChargeOverride
        ? Math.max(0, Number(partialResolution.delivery_charge) || 0)
        : previousShippingTotal;
      const hasDiscountOverride =
        partialResolution.discount !== undefined &&
        partialResolution.discount !== null &&
        String(partialResolution.discount).trim() !== '';
      const discountOverride = hasDiscountOverride ? Math.max(0, Number(partialResolution.discount) || 0) : null;

      const db = getDb();
      const now = getCurrentDateTime();

      if (isPartialDelivery) {
        const alreadyRestored = Boolean(
          db
            .prepare("SELECT id FROM order_stock_events WHERE order_id = ? AND event_type IN ('restored', 'partial_restored')")
            .get(String(order.id))
        );

        const keptIncomingPayload = resolvedKeptRows.map((x: any, idx: number) => {
          const r = x.row;
          const unitPrice = (Number(r.price) || 0) / x.origQty;
          const lineTotal = Math.round(unitPrice * x.keptQty * 100) / 100;
          const tax = Math.round(((Number(r.tax) || 0) / x.origQty) * x.keptQty * 100) / 100;
          const couponDiscount = Math.round(((Number(r.coupon_discount) || 0) / x.origQty) * x.keptQty * 100) / 100;
          return {
            order_detail_id: Number(r.id),
            product_id: Number(r.product_id),
            product_name: r.product_name || `Product #${r.product_id}`,
            variation: r.variation || '',
            quantity: x.keptQty,
            price: unitPrice,
            line_total: lineTotal,
            tax,
            coupon_discount: couponDiscount,
            shipping_cost: idx === 0 ? deliveryCharge : 0,
          };
        });

        let stockAdjustments: any[] = [];
        if (!alreadyRestored && restoreStock) {
          stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, keptIncomingPayload, now);
        }

        const keptIds = new Set(keptIncomingPayload.map((k: any) => k.order_detail_id));
        const markPaid = Boolean(partialResolution.mark_paid);
        const targetPaymentStatus = markPaid ? 'paid' : order.payment_status || 'unpaid';

        for (const r of existingRows) {
          if (!keptIds.has(Number(r.id))) {
            await connection.query('DELETE FROM `order_details` WHERE `id` = ? AND `order_id` = ?', [r.id, order.id]);
          }
        }

        let newGrossTotal = 0;
        let keptItemCouponTotal = 0;
        for (const k of keptIncomingPayload) {
          const itemCoupon = discountOverride !== null ? 0 : k.coupon_discount;
          newGrossTotal += k.line_total + k.shipping_cost + k.tax;
          keptItemCouponTotal += itemCoupon;
          await connection.query(
            `UPDATE \`order_details\`
             SET \`price\` = ?, \`shipping_cost\` = ?, \`tax\` = ?, \`coupon_discount\` = ?, \`quantity\` = ?, \`delivery_status\` = 'delivered', \`payment_status\` = ?, \`updated_at\` = ?
             WHERE \`id\` = ? AND \`order_id\` = ?`,
            [
              k.line_total,
              k.shipping_cost,
              k.tax,
              itemCoupon,
              k.quantity,
              targetPaymentStatus,
              now,
              k.order_detail_id,
              order.id,
            ]
          );
        }

        const existingItemCouponTotal = existingRows.reduce((s: number, r: any) => s + (Number(r.coupon_discount) || 0), 0);
        const orderCoupon = Number(order.coupon_discount) || 0;
        const effectiveDiscount =
          discountOverride !== null
            ? discountOverride
            : existingItemCouponTotal > 0
              ? keptItemCouponTotal
              : orderCoupon;
        const newGrandTotal = Math.max(0, Math.round((newGrossTotal - effectiveDiscount) * 100) / 100);

        const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { delivered: now });
        const orderUpdates: Record<string, any> = {
          steadfast_consignment_id: cid || order.steadfast_consignment_id,
          steadfast_tracking_code: tracking || order.steadfast_tracking_code,
          steadfast_status: 'Partial Delivered',
          shipping_method: 'steadfast',
          delivery_status: 'delivered',
          grand_total: newGrandTotal,
          delivery_status_update_datetime: newDatesJson,
        };
        if (discountOverride !== null) {
          orderUpdates.coupon_discount = effectiveDiscount;
        }
        if (markPaid) {
          orderUpdates.payment_status = 'paid';
        }
        if (!order.delivered_date || order.delivered_date === 'null') {
          orderUpdates.delivered_date = now;
        }
        await updateDatabase(connection, order.id, orderUpdates);
        await connection.commit();

        const restoredItems = stockAdjustments
          .filter((a: any) => Number(a.delta) > 0)
          .map((a: any) => ({ product_id: a.product_id, qty: a.delta, variation: a.variation }));
        if (restoredItems.length > 0) {
          recordStockRestoredEvent(
            order.id,
            restoredItems,
            `Steadfast partial delivery (${rawStatus}) restored returned items to stock.`,
            'partial_restored'
          );
        }

        db.prepare(
          `INSERT INTO order_item_edit_history (order_id, action, old_items_json, new_items_json, old_total, new_total, edited_by)
           VALUES (?, 'partial_delivery_return', ?, ?, ?, ?, ?)`
        ).run(
          String(order.id),
          JSON.stringify(existingRows),
          JSON.stringify(keptIncomingPayload),
          Number(order.grand_total) || 0,
          newGrandTotal,
          'admin'
        );

        const verifiedOrder = await verifyDatabase(connection, order.id);
        return res.json({
          success: true,
          partial_resolution_mode: 'partial',
          order: verifiedOrder,
          mapped: { delivery_status: 'delivered', steadfast_status: 'Partial Delivered', ...(markPaid ? { payment_status: 'paid' } : {}) },
          updated_dates: JSON.parse(newDatesJson),
          stock_restored: restoredItems.length > 0,
          already_restored: alreadyRestored,
          restored_items: restoredItems,
        });
      }

      // Return-all with delivery charge only: keep all products in MySQL order_details untouched, only update statuses + restore stock + save delivery charge
      const { mapped, newDatesJson } = await commitSteadfastStatusUpdate(connection, order, rawStatus, cid, tracking);
      if (mapped.delivery_status !== 'cancelled') {
        await updateDatabase(connection, order.id, { delivery_status: 'cancelled' });
        await connection.query(
          'UPDATE `order_details` SET `delivery_status` = ?, `updated_at` = ? WHERE `order_id` = ?',
          ['cancelled', now, order.id]
        );
        mapped.delivery_status = 'cancelled';
      }
      if (hasDeliveryChargeOverride) {
        await syncCancelledOrderShippingInMysql(connection, order, deliveryCharge, now);
      }
      let stockResult = { restored: false, alreadyRestored: false, restoredItems: [] as { product_id: number; qty: number }[] };
      if (restoreStock) {
        stockResult = await restoreOrderStockIfNeeded(connection, order.id);
      }
      await connection.commit();

      if (stockResult.restored) {
        recordStockRestoredEvent(
          order.id,
          stockResult.restoredItems,
          `Steadfast return-all with delivery charge (${mapped.steadfast_status}) restored stock.`
        );
      }

      const hasCourierDeliveryOverride =
        partialResolution.courier_delivery_fee !== undefined &&
        partialResolution.courier_delivery_fee !== null &&
        String(partialResolution.courier_delivery_fee).trim() !== '';
      const hasPackagingOverride =
        partialResolution.packaging_cost !== undefined &&
        partialResolution.packaging_cost !== null &&
        String(partialResolution.packaging_cost).trim() !== '';

      if (hasDeliveryChargeOverride || hasCourierDeliveryOverride || hasPackagingOverride) {
        const existingExp = db.prepare('SELECT * FROM order_expenses WHERE order_id = ?').get(String(order.id)) as any;
        const feeDefaults = getCourierFeeDefaults(db);
        const courierDeliveryFee = hasCourierDeliveryOverride
          ? Math.max(0, Number(partialResolution.courier_delivery_fee) || 0)
          : existingExp && Number(existingExp.delivery_fee) > 0
            ? Number(existingExp.delivery_fee)
            : feeDefaults.steadfast_delivery_fee;
        const packagingCostVal = hasPackagingOverride
          ? Math.max(0, Number(partialResolution.packaging_cost) || 0)
          : Number(existingExp?.packaging_cost) || 0;
        const autoCod = computeAutoCodCommission({
          provider: 'steadfast',
          outcome: 'returned',
          grandTotal: Number(order.grand_total) || 0,
          deliveryFee: courierDeliveryFee,
          customerPaidDeliveryFee: deliveryCharge,
          commissionPct: feeDefaults.cod_commission_pct,
        });
        db.prepare(`
          INSERT INTO order_expenses (
            order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
            customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, updated_at
          )
          VALUES (?, 'steadfast', ?, ?, ?, 0, ?, ?, ?, 1, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(order_id) DO UPDATE SET
            courier_provider = 'steadfast',
            delivery_fee = excluded.delivery_fee,
            cod_commission = excluded.cod_commission,
            customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
            packaging_cost = excluded.packaging_cost,
            is_return_loss = 1,
            is_manual = 1,
            updated_at = CURRENT_TIMESTAMP
        `).run(
          String(order.id),
          courierDeliveryFee,
          Number(existingExp?.return_fee) || 0,
          autoCod,
          deliveryCharge,
          packagingCostVal,
          Number(existingExp?.other_cost) || 0
        );
      }

      const verifiedOrder = await verifyDatabase(connection, order.id);
      return res.json({
        success: true,
        partial_resolution_mode: 'return_all',
        order: verifiedOrder,
        mapped,
        updated_dates: JSON.parse(newDatesJson),
        stock_restored: stockResult.restored,
        already_restored: stockResult.alreadyRestored,
        restored_items: stockResult.restoredItems,
      });
    }

    const { mapped, newDatesJson } = await commitSteadfastStatusUpdate(connection, order, rawStatus, cid, tracking);

    let stockResult = { restored: false, alreadyRestored: false, restoredItems: [] as { product_id: number; qty: number }[] };
    if (mapped.delivery_status === 'cancelled' && restoreStock) {
      stockResult = await restoreOrderStockIfNeeded(connection, order.id);
    }

    await connection.commit();

    if (stockResult.restored) {
      recordStockRestoredEvent(order.id, stockResult.restoredItems, `Steadfast sync (${mapped.steadfast_status}) restored stock.`);
    }

    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({
      success: true,
      order: verifiedOrder,
      mapped,
      updated_dates: JSON.parse(newDatesJson),
      stock_restored: stockResult.restored,
      already_restored: stockResult.alreadyRestored,
      restored_items: stockResult.restoredItems,
    });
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
    const feeDefaults = getCourierFeeDefaults(db);
    const [shipRows]: any = await pool.query(
      'SELECT COALESCE(SUM(shipping_cost), 0) AS shipping_total FROM `order_details` WHERE `order_id` = ?',
      [order.id]
    );
    const shippingTotal = Number(shipRows?.[0]?.shipping_total) || 0;
    const finance = calculateOrderFinance({ order, savedExp: row, defaults: feeDefaults });

    res.json({
      success: true,
      order_shipping_cost: shippingTotal,
      fee_defaults: feeDefaults,
      finance,
      expense: {
        order_id: String(order.id),
        courier_provider: finance.provider,
        delivery_fee: finance.delivery_fee,
        return_fee: finance.return_fee,
        cod_commission: finance.cod_commission,
        cod_commission_manual: finance.cod_commission_manual ? 1 : 0,
        customer_paid_delivery_fee: finance.customer_paid_delivery_fee,
        packaging_cost: finance.packaging_cost,
        other_cost: finance.other_cost,
        is_return_loss: finance.outcome === 'returned' ? 1 : 0,
        is_manual: finance.is_manual_saved ? 1 : 0,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

async function syncCancelledOrderShippingInMysql(connection: any, order: any, newDeliveryFee: number, now: string) {
  const deliveryFee = Math.max(0, Math.round((Number(newDeliveryFee) || 0) * 100) / 100);
  const [detailRows]: any = await connection.query(
    'SELECT `id`, `price`, `tax`, `coupon_discount`, `shipping_cost` FROM `order_details` WHERE `order_id` = ? ORDER BY `id` ASC',
    [order.id]
  );
  if (!Array.isArray(detailRows) || detailRows.length === 0) {
    return;
  }

  let itemsPrice = 0;
  let totalTax = 0;
  let itemDiscountSum = 0;
  for (let idx = 0; idx < detailRows.length; idx++) {
    const row = detailRows[idx];
    const rowShipping = idx === 0 ? deliveryFee : 0;
    itemsPrice += Number(row.price) || 0;
    totalTax += Number(row.tax) || 0;
    itemDiscountSum += Number(row.coupon_discount) || 0;
    await connection.query(
      'UPDATE `order_details` SET `shipping_cost` = ?, `updated_at` = ? WHERE `id` = ? AND `order_id` = ?',
      [rowShipping, now, row.id, order.id]
    );
  }

  const orderDiscount = Number(order.coupon_discount) || 0;
  const effectiveDiscount =
    orderDiscount > 0 && itemDiscountSum > 0
      ? Math.max(orderDiscount, itemDiscountSum)
      : orderDiscount + itemDiscountSum;
  const newGrandTotal = Math.max(0, Math.round((itemsPrice + deliveryFee + totalTax - effectiveDiscount) * 100) / 100);

  await updateDatabase(connection, order.id, { grand_total: newGrandTotal });
}

router.put('/:id/expenses', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const db = getDb();
    const feeDefaults = getCourierFeeDefaults(db);
    const {
      courier_provider = order.shipping_method || 'manual',
      delivery_fee = 0,
      return_fee = 0,
      cod_commission,
      cod_commission_manual = false,
      customer_paid_delivery_fee = 0,
      packaging_cost = 0,
      other_cost = 0,
      is_return_loss = 0,
      sync_customer_shipping_to_mysql = false,
    } = req.body;

    const providerNorm: 'pathao' | 'steadfast' | 'manual' =
      String(courier_provider).toLowerCase() === 'pathao'
        ? 'pathao'
        : String(courier_provider).toLowerCase() === 'steadfast'
          ? 'steadfast'
          : 'manual';
    const outcome = classifyOrderOutcome(order);
    const deliveryFeeNum = Math.max(0, Number(delivery_fee) || 0);
    const returnFeeNum = Math.max(0, Number(return_fee) || 0);
    const customerPaidNum = Math.max(0, Number(customer_paid_delivery_fee) || 0);
    const isCodManual = Boolean(cod_commission_manual);
    const codCommissionNum = isCodManual
      ? Math.max(0, Number(cod_commission) || 0)
      : computeAutoCodCommission({
          provider: providerNorm,
          outcome,
          grandTotal: Number(order.grand_total) || 0,
          deliveryFee: deliveryFeeNum,
          customerPaidDeliveryFee: customerPaidNum,
          commissionPct: feeDefaults.cod_commission_pct,
        });
    const isCancelled = outcome === 'returned';

    db.prepare(`
      INSERT INTO order_expenses (
        order_id, courier_provider, delivery_fee, return_fee, cod_commission, cod_commission_manual,
        customer_paid_delivery_fee, packaging_cost, other_cost, is_return_loss, is_manual, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(order_id) DO UPDATE SET
        courier_provider = excluded.courier_provider,
        delivery_fee = excluded.delivery_fee,
        return_fee = excluded.return_fee,
        cod_commission = excluded.cod_commission,
        cod_commission_manual = excluded.cod_commission_manual,
        customer_paid_delivery_fee = excluded.customer_paid_delivery_fee,
        packaging_cost = excluded.packaging_cost,
        other_cost = excluded.other_cost,
        is_return_loss = excluded.is_return_loss,
        is_manual = 1,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      String(order.id),
      providerNorm,
      deliveryFeeNum,
      returnFeeNum,
      codCommissionNum,
      isCodManual ? 1 : 0,
      customerPaidNum,
      Math.max(0, Number(packaging_cost) || 0),
      Math.max(0, Number(other_cost) || 0),
      is_return_loss || isCancelled ? 1 : 0
    );

    let updatedOrder: any = null;
    if (isCancelled && sync_customer_shipping_to_mysql) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await syncCancelledOrderShippingInMysql(connection, order, customerPaidNum, getCurrentDateTime());
        await connection.commit();
        updatedOrder = await verifyDatabase(connection, order.id);
      } catch (mysqlErr) {
        await connection.rollback();
        throw mysqlErr;
      } finally {
        connection.release();
      }
    }

    const saved = db.prepare('SELECT * FROM order_expenses WHERE order_id = ?').get(String(order.id));
    const finance = calculateOrderFinance({ order: updatedOrder || order, savedExp: saved, defaults: feeDefaults });
    res.json({
      success: true,
      expense: saved,
      finance,
      ...(updatedOrder ? { order: updatedOrder, order_shipping_cost: customerPaidNum } : {}),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

function parseJsonSafe<T>(raw: any, fallback: T): T {
  try {
    if (typeof raw === 'string' && raw.trim()) return JSON.parse(raw);
    if (Array.isArray(raw) || (raw && typeof raw === 'object')) return raw as T;
  } catch {
    // ignore parse failure
  }
  return fallback;
}

function stampLatestExchangeCourierBooking(
  orderId: number | string,
  info: { provider: string; consignmentId: string; trackingCode?: string; status: string; deliveryFee?: number }
) {
  try {
    const db = getDb();
    const latestUnbooked = db
      .prepare("SELECT id FROM order_exchanges WHERE order_id = ? AND (courier_consignment_id IS NULL OR courier_consignment_id = '') ORDER BY id DESC LIMIT 1")
      .get(String(orderId)) as any;
    if (latestUnbooked?.id) {
      db.prepare(
        `UPDATE order_exchanges
         SET courier_provider = ?,
             courier_consignment_id = ?,
             courier_tracking_code = ?,
             courier_status = ?,
             courier_delivery_fee = ?,
             courier_booked_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        info.provider,
        info.consignmentId,
        info.trackingCode || '',
        info.status,
        Number(info.deliveryFee) || 0,
        latestUnbooked.id
      );
    }
  } catch {
    // Non-fatal SQLite stamp error
  }
}

async function applyOrderLineItemStockDeltas(
  connection: any,
  oldRows: any[],
  incomingItems: any[],
  stockNow: string
) {
  const oldVariantQty = new Map<string, { product_id: number; product_name: string; variant: string; qty: number }>();
  const oldProductQty = new Map<number, number>();
  for (const row of oldRows) {
    const pid = Number(row.product_id);
    const variantName = String(row.variation || '').trim();
    const vKey = `${pid}::${variantName.toLowerCase()}`;
    const qty = Number(row.quantity) || 0;
    oldProductQty.set(pid, (oldProductQty.get(pid) || 0) + qty);
    const cur = oldVariantQty.get(vKey);
    if (cur) cur.qty += qty;
    else oldVariantQty.set(vKey, { product_id: pid, product_name: String(row.product_name || `Product #${pid}`), variant: variantName, qty });
  }

  const newVariantQty = new Map<string, { product_id: number; product_name: string; variant: string; qty: number }>();
  const newProductQty = new Map<number, number>();
  for (const item of incomingItems) {
    const pid = Number(item.product_id);
    const variantName = String(item.variation ?? item.variant ?? '').trim();
    const vKey = `${pid}::${variantName.toLowerCase()}`;
    const qty = Math.max(1, Number(item.quantity) || 1);
    newProductQty.set(pid, (newProductQty.get(pid) || 0) + qty);
    const cur = newVariantQty.get(vKey);
    if (cur) cur.qty += qty;
    else newVariantQty.set(vKey, { product_id: pid, product_name: String(item.product_name || `Product #${pid}`), variant: variantName, qty });
  }

  const adjustments: {
    product_id: number;
    product_name: string;
    variation: string;
    old_qty: number;
    new_qty: number;
    delta: number;
    direction: 'increased' | 'decreased';
  }[] = [];

  const allVariantKeys = new Set([...oldVariantQty.keys(), ...newVariantQty.keys()]);
  // Validate stock sufficiency before deducting when any variant increases in quantity
  for (const vKey of allVariantKeys) {
    const oldEntry = oldVariantQty.get(vKey);
    const newEntry = newVariantQty.get(vKey);
    const oldQ = oldEntry?.qty || 0;
    const newQ = newEntry?.qty || 0;
    const needed = newQ - oldQ;
    if (needed > 0 && newEntry) {
      const [stockRows]: any = await connection.query(
        'SELECT `qty` FROM `product_stocks` WHERE `product_id` = ? AND LOWER(TRIM(`variant`)) = LOWER(TRIM(?)) LIMIT 1',
        [newEntry.product_id, newEntry.variant]
      );
      let availableQty: number | null = null;
      if (stockRows && stockRows.length > 0) {
        availableQty = Number(stockRows[0].qty) || 0;
      } else {
        const [cntRows]: any = await connection.query(
          'SELECT COUNT(*) AS cnt FROM `product_stocks` WHERE `product_id` = ?',
          [newEntry.product_id]
        );
        if (Number(cntRows?.[0]?.cnt || 0) === 0) {
          const [prodRows]: any = await connection.query(
            'SELECT `current_stock` FROM `products` WHERE `id` = ? LIMIT 1',
            [newEntry.product_id]
          );
          availableQty = Number(prodRows?.[0]?.current_stock) || 0;
        } else {
          availableQty = 0;
        }
      }
      if (availableQty < needed) {
        throw new Error(
          `Insufficient stock for ${newEntry.product_name} (${newEntry.variant || 'Standard'}). Available: ${availableQty}, needed: ${needed}.`
        );
      }
    }
  }

  for (const vKey of allVariantKeys) {
    const oldEntry = oldVariantQty.get(vKey);
    const newEntry = newVariantQty.get(vKey);
    const oldQ = oldEntry?.qty || 0;
    const newQ = newEntry?.qty || 0;
    const delta = oldQ - newQ;
    if (delta !== 0) {
      const ref = newEntry || oldEntry!;
      await adjustProductStockVariant(connection, ref.product_id, ref.variant, delta, stockNow);
      adjustments.push({
        product_id: ref.product_id,
        product_name: ref.product_name,
        variation: ref.variant || 'Standard',
        old_qty: oldQ,
        new_qty: newQ,
        delta,
        direction: delta > 0 ? 'increased' : 'decreased',
      });
    }
  }

  const allProductIds = new Set([...oldProductQty.keys(), ...newProductQty.keys()]);
  for (const pid of allProductIds) {
    const [sumRows]: any = await connection.query(
      'SELECT COUNT(*) AS cnt, COALESCE(SUM(`qty`), 0) AS total_qty FROM `product_stocks` WHERE `product_id` = ?',
      [pid]
    );
    const hasStockRows = Number(sumRows?.[0]?.cnt || 0) > 0;
    if (hasStockRows) {
      await connection.query(
        'UPDATE `products` SET `current_stock` = ?, `updated_at` = ? WHERE `id` = ?',
        [Number(sumRows?.[0]?.total_qty || 0), stockNow, pid]
      );
    } else {
      const pDelta = (oldProductQty.get(pid) || 0) - (newProductQty.get(pid) || 0);
      if (pDelta !== 0) {
        await connection.query(
          'UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` + ?), `updated_at` = ? WHERE `id` = ?',
          [pDelta, stockNow, pid]
        );
      }
    }
  }

  return adjustments;
}

// GET exchange history for an order from SQLite
router.get('/:id/exchanges', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM order_exchanges WHERE order_id = ? ORDER BY id DESC')
      .all(String(order.id)) as any[];

    const exchanges = rows.map((r) => ({
      ...r,
      previous_items: parseJsonSafe(r.previous_items_json, []),
      new_items: parseJsonSafe(r.new_items_json, []),
      stock_adjustments: parseJsonSafe(r.stock_adjustments_json, []),
    }));

    res.json({ success: true, order_id: order.id, exchanges });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST perform an order exchange (swap products / update qty, adjust discount, sync MySQL stock & save full audit in SQLite)
router.post('/:id/exchange', async (req, res) => {
  const orderId = req.params.id;
  const incomingItems = Array.isArray(req.body?.items) ? req.body.items : [];
  if (incomingItems.length === 0) {
    return res.status(400).json({ error: 'Exchange order must contain at least one product.' });
  }

  const exchangeNote = String(req.body?.exchange_note || '').trim();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    const order = await fetchOrder(connection, orderId);

    // Fetch rich previous items BEFORE exchange
    const [existingRows]: any = await connection.query(
      `SELECT od.*, p.name AS product_name, p.barcode AS product_barcode, u.file_name AS thumbnail_file_name
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       WHERE od.order_id = ?
       ORDER BY od.id ASC`,
      [order.id]
    );

    const allPids = Array.from(
      new Set([
        ...existingRows.map((r: any) => Number(r.product_id)).filter(Boolean),
        ...incomingItems.map((it: any) => Number(it.product_id)).filter(Boolean),
      ])
    );

    const productMetaById = new Map<number, { name: string; sku: string; current_stock: number; thumbnail_url: string | null }>();
    const variantMetaByKey = new Map<string, { sku: string; qty: number; thumbnail_url: string | null }>();
    const hasVariantStockRowsByPid = new Set<number>();
    if (allPids.length > 0) {
      const ph = allPids.map(() => '?').join(',');
      const [prodRows]: any = await connection.query(
        `SELECT p.id, p.name, p.barcode, p.current_stock, u.file_name AS thumbnail_file_name
         FROM \`products\` p
         LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
         WHERE p.id IN (${ph})`,
        allPids
      );
      for (const pr of prodRows) {
        productMetaById.set(Number(pr.id), {
          name: String(pr.name || `Product #${pr.id}`),
          sku: String(pr.barcode || ''),
          current_stock: Number(pr.current_stock) || 0,
          thumbnail_url: buildUploadUrl(pr.thumbnail_file_name),
        });
      }

      const [stockRows]: any = await connection.query(
        `SELECT ps.product_id, ps.variant, ps.sku, ps.qty, ps_u.file_name AS variant_image_file_name
         FROM \`product_stocks\` ps
         LEFT JOIN \`uploads\` ps_u ON ps_u.id = ps.image
         WHERE ps.product_id IN (${ph})`,
        allPids
      );
      for (const sr of stockRows) {
        hasVariantStockRowsByPid.add(Number(sr.product_id));
        const key = `${Number(sr.product_id)}::${String(sr.variant || '').trim().toLowerCase()}`;
        variantMetaByKey.set(key, {
          sku: String(sr.sku || '').trim(),
          qty: Number(sr.qty) || 0,
          thumbnail_url: sr.variant_image_file_name ? buildUploadUrl(sr.variant_image_file_name) : null,
        });
      }
    }

    const previousItemsSnapshot = existingRows.map((row: any) => {
      const pid = Number(row.product_id);
      const qty = Math.max(1, Number(row.quantity) || 1);
      const lineTotal = Number(row.price) || 0;
      const vKey = `${pid}::${String(row.variation || '').trim().toLowerCase()}`;
      const vMeta = variantMetaByKey.get(vKey);
      const pMeta = productMetaById.get(pid);
      return {
        order_detail_id: Number(row.id),
        product_id: pid,
        product_name: String(row.product_name || pMeta?.name || `Product #${pid}`),
        variation: String(row.variation || '').trim() || 'Standard',
        sku: vMeta?.sku || String(row.product_barcode || pMeta?.sku || ''),
        thumbnail_url: vMeta?.thumbnail_url || pMeta?.thumbnail_url || buildUploadUrl(row.thumbnail_file_name),
        unit_price: lineTotal / qty,
        quantity: qty,
        line_total: lineTotal,
        shipping_cost: Number(row.shipping_cost) || 0,
        tax: Number(row.tax) || 0,
        coupon_discount: Number(row.coupon_discount) || 0,
      };
    });

    const previousSubtotal = existingRows.reduce((sum: number, r: any) => sum + (Number(r.price) || 0), 0);
    const previousTax = existingRows.reduce((sum: number, r: any) => sum + (Number(r.tax) || 0), 0);
    const previousShipping = existingRows.reduce((sum: number, r: any) => sum + (Number(r.shipping_cost) || 0), 0);
    const existingItemCoupons = existingRows.reduce((sum: number, r: any) => sum + (Number(r.coupon_discount) || 0), 0);
    const orderCoupon = Number(order.coupon_discount) || 0;
    const previousTotal =
      order.grand_total !== undefined && order.grand_total !== null
        ? Number(order.grand_total) || 0
        : Math.max(0, previousSubtotal + previousTax + previousShipping - (orderCoupon || existingItemCoupons));
    const impliedDiscount = Math.max(0, previousSubtotal + previousTax + previousShipping - previousTotal);
    const previousDiscount =
      orderCoupon > 0 ? orderCoupon : impliedDiscount > 0 ? impliedDiscount : existingItemCoupons;

    const newShippingTotal =
      req.body?.shipping_cost !== undefined ? Math.max(0, Number(req.body.shipping_cost) || 0) : previousShipping;
    const newDiscount =
      req.body?.discount_adjustment !== undefined
        ? Math.max(0, previousDiscount + (Number(req.body.discount_adjustment) || 0))
        : req.body?.discount !== undefined
          ? Math.max(0, Number(req.body.discount) || 0)
          : previousDiscount;

    const normalizedIncoming = incomingItems.map((item: any, idx: number) => {
      const pid = Number(item.product_id);
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const unitPrice = Math.max(0, Number(item.price) || 0);
      const lineTotal = unitPrice * qty;
      const variationStr = String(item.variation ?? item.variant ?? '').trim();
      const vKey = `${pid}::${variationStr.toLowerCase()}`;
      const vMeta = variantMetaByKey.get(vKey);
      const pMeta = productMetaById.get(pid);
      return {
        order_detail_id: item.order_detail_id ? Number(item.order_detail_id) : null,
        product_id: pid,
        product_name: String(item.product_name || pMeta?.name || `Product #${pid}`),
        variation: variationStr,
        sku: vMeta?.sku || String(item.sku || pMeta?.sku || ''),
        thumbnail_url: vMeta?.thumbnail_url || pMeta?.thumbnail_url || item.thumbnail_url || null,
        unit_price: unitPrice,
        quantity: qty,
        price: unitPrice,
        line_total: lineTotal,
        shipping_cost: idx === 0 ? newShippingTotal : 0,
        tax: idx === 0 ? previousTax : 0,
        coupon_discount: 0,
      };
    });

    // Validate stock availability before applying deductions (new/changed/increased items)
    const oldQtyByVar = new Map<string, number>();
    for (const r of existingRows) {
      const varNorm = String(r.variation || '').trim();
      const k = `${Number(r.product_id)}::${(varNorm === 'Standard' ? '' : varNorm).toLowerCase()}`;
      oldQtyByVar.set(k, (oldQtyByVar.get(k) || 0) + (Number(r.quantity) || 0));
    }
    const newQtyByVar = new Map<string, { pid: number; product_name: string; variant: string; qty: number }>();
    for (const it of normalizedIncoming) {
      const varNorm = it.variation === 'Standard' ? '' : it.variation;
      const k = `${it.product_id}::${varNorm.toLowerCase()}`;
      const cur = newQtyByVar.get(k);
      if (cur) cur.qty += it.quantity;
      else newQtyByVar.set(k, { pid: it.product_id, product_name: it.product_name, variant: varNorm, qty: it.quantity });
    }
    for (const [k, reqEntry] of newQtyByVar.entries()) {
      const oldQ = oldQtyByVar.get(k) || 0;
      const neededExtra = reqEntry.qty - oldQ;
      if (neededExtra > 0) {
        const availableQty = hasVariantStockRowsByPid.has(reqEntry.pid)
          ? (variantMetaByKey.get(k)?.qty ?? 0)
          : (productMetaById.get(reqEntry.pid)?.current_stock ?? 0);
        if (availableQty < neededExtra) {
          await connection.rollback();
          return res.status(400).json({
            error: `Insufficient stock for ${reqEntry.product_name} (${reqEntry.variant || 'Standard'}). Available stock: ${availableQty}, needed: ${neededExtra}.`,
          });
        }
      }
    }

    const stockNow = getCurrentDateTime();
    const stockAdjustments = await applyOrderLineItemStockDeltas(connection, existingRows, normalizedIncoming, stockNow);

    // Sync MySQL order_details cleanly inside transaction
    const existingById = new Map<number, any>(existingRows.map((r: any) => [Number(r.id), r]));
    const keptIds = new Set<number>();
    const now = stockNow;

    for (const item of normalizedIncoming) {
      if (item.order_detail_id && existingById.has(item.order_detail_id)) {
        keptIds.add(item.order_detail_id);
        await connection.query(
          `UPDATE \`order_details\`
           SET \`product_id\` = ?, \`variation\` = ?, \`price\` = ?, \`coupon_discount\` = 0, \`tax\` = ?, \`shipping_cost\` = ?, \`quantity\` = ?, \`updated_at\` = ?
           WHERE \`id\` = ? AND \`order_id\` = ?`,
          [
            item.product_id,
            item.variation && item.variation !== 'Standard' ? item.variation : null,
            item.line_total,
            item.tax,
            item.shipping_cost,
            item.quantity,
            now,
            item.order_detail_id,
            order.id,
          ]
        );
      } else {
        await connection.query(
          `INSERT INTO \`order_details\`
           (\`order_id\`, \`seller_id\`, \`product_id\`, \`variation\`, \`price\`, \`coupon_discount\`, \`tax\`, \`shipping_cost\`, \`quantity\`, \`payment_status\`, \`delivery_status\`, \`shipping_type\`, \`created_at\`, \`updated_at\`)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.id,
            order.seller_id || 9,
            item.product_id,
            item.variation && item.variation !== 'Standard' ? item.variation : null,
            item.line_total,
            item.tax,
            item.shipping_cost,
            item.quantity,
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

    const newSubtotal = normalizedIncoming.reduce((sum, it) => sum + it.line_total, 0);
    const newGrandTotal = Math.max(0, newSubtotal + newShippingTotal + previousTax - newDiscount);
    const extraPayable = Math.max(0, newGrandTotal - previousTotal);
    const rawCollected = Math.max(0, Number(req.body?.extra_collected) || 0);
    const isPaidOrder = String(order.payment_status || '').trim().toLowerCase() === 'paid';
    const maxCollectible = isPaidOrder ? extraPayable : newGrandTotal;
    const extraCollected = Math.min(maxCollectible, rawCollected);
    const extraPaymentMethod =
      extraCollected > 0 ? String(req.body?.extra_payment_method || 'cash').trim().slice(0, 40) : '';
    const extraCollectedAt = extraCollected > 0 ? getCurrentDateTime() : null;
    const paymentStatusSnapshot = String(order.payment_status || 'unpaid').trim().toLowerCase();

    await updateDatabase(connection, order.id, {
      coupon_discount: newDiscount,
      grand_total: newGrandTotal,
    });

    await connection.commit();

    // Persist full exchange snapshot + audit log in SQLite
    const parsedShip = parseShippingJson(order.shipping_address);
    const db = getDb();
    const newItemsSnapshot = normalizedIncoming.map((it) => ({
      product_id: it.product_id,
      product_name: it.product_name,
      variation: it.variation || 'Standard',
      sku: it.sku,
      thumbnail_url: it.thumbnail_url,
      unit_price: it.unit_price,
      quantity: it.quantity,
      line_total: it.line_total,
      shipping_cost: it.shipping_cost,
      tax: it.tax,
      coupon_discount: 0,
    }));

    const info = db
      .prepare(
        `INSERT INTO order_exchanges (
          order_id, order_code, customer_name, customer_phone,
          previous_items_json, new_items_json, stock_adjustments_json,
          previous_subtotal, new_subtotal, previous_discount, new_discount,
          shipping_cost, previous_total, new_total,
          extra_payable, extra_collected, extra_payment_method, extra_collected_at, payment_status_snapshot,
          exchange_note, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(order.id),
        String(order.code || order.id),
        parsedShip.name || '',
        parsedShip.phone || '',
        JSON.stringify(previousItemsSnapshot),
        JSON.stringify(newItemsSnapshot),
        JSON.stringify(stockAdjustments),
        previousSubtotal,
        newSubtotal,
        previousDiscount,
        newDiscount,
        newShippingTotal,
        previousTotal,
        newGrandTotal,
        extraPayable,
        extraCollected,
        extraPaymentMethod,
        extraCollectedAt,
        paymentStatusSnapshot,
        exchangeNote,
        'admin'
      );

    db.prepare(
      `INSERT INTO order_item_edit_history (order_id, action, old_items_json, new_items_json, old_total, new_total, edited_by)
       VALUES (?, 'exchange', ?, ?, ?, ?, ?)`
    ).run(
      String(order.id),
      JSON.stringify(previousItemsSnapshot),
      JSON.stringify(newItemsSnapshot),
      previousTotal,
      newGrandTotal,
      'admin'
    );

    if (extraCollected > 0) {
      db.prepare(
        `INSERT INTO order_payments (order_id, order_code, amount, payment_method, payment_date, note, source, created_by)
         VALUES (?, ?, ?, ?, ?, ?, 'exchange', 'admin')`
      ).run(
        String(order.id),
        String(order.code || order.id),
        extraCollected,
        extraPaymentMethod || 'cash',
        getLocalDateString(),
        exchangeNote ? `Exchange extra payment: ${exchangeNote}` : 'Exchange extra payment collected'
      );
    }

    const savedExchangeRow = db.prepare('SELECT * FROM order_exchanges WHERE id = ?').get(info.lastInsertRowid) as any;
    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({
      success: true,
      order: verifiedOrder,
      exchange: {
        ...savedExchangeRow,
        previous_items: previousItemsSnapshot,
        new_items: newItemsSnapshot,
        stock_adjustments: stockAdjustments,
      },
      stock_adjustments: stockAdjustments,
    });
  } catch (err: any) {
    if (connection) await connection.rollback();
    console.error('Order Exchange Error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// POST book a courier parcel specifically for an Exchange record (even if original order was already delivered/booked)
router.post('/:id/exchanges/:exchangeId/send-courier', async (req, res) => {
  const orderId = req.params.id;
  const exchangeId = Number(req.params.exchangeId);
  const provider = String(req.body?.provider || '').trim().toLowerCase();
  const storeIdOverride = req.body?.store_id;
  const codOverride = req.body?.cod_amount !== undefined ? Math.max(0, Number(req.body.cod_amount) || 0) : undefined;

  if (!['pathao', 'steadfast'].includes(provider)) {
    return res.status(400).json({ error: 'Provider must be either pathao or steadfast.' });
  }
  if (!exchangeId) {
    return res.status(400).json({ error: 'Invalid exchange ID.' });
  }

  const connection = await pool.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const ex = db
      .prepare('SELECT * FROM order_exchanges WHERE id = ? AND order_id = ?')
      .get(exchangeId, String(order.id)) as any;
    if (!ex) {
      return res.status(404).json({ error: 'Exchange record not found for this order.' });
    }

    const alreadyHasOrderBooking = Boolean(
      order.pathao_consignment_id || order.steadfast_consignment_id || order.steadfast_tracking_code
    );
    const uniqueRef = alreadyHasOrderBooking ? `${order.code || order.id}-EX${ex.id}` : String(order.code || order.id);
    const resolvedCodAmount =
      codOverride !== undefined ? codOverride : computeDefaultOrderCodAmount(order, ex);
    const exchangeNoteText = [ex.exchange_note ? `Exchange: ${ex.exchange_note}` : 'Exchange Order', order.order_note || '']
      .filter(Boolean)
      .join(' | ');

    let bookedProvider = provider;
    let consignmentId = '';
    let trackingCode = '';
    let courierStatus = '';
    let deliveryFee = 0;

    if (provider === 'pathao') {
      const pathaoData = await createPathaoOrderBackend(order, storeIdOverride, {
        merchantOrderId: uniqueRef,
        amountToCollect: resolvedCodAmount,
        specialInstruction: exchangeNoteText,
      });
      consignmentId = String(pathaoData.consignment_id || '');
      courierStatus = String(pathaoData.order_status || 'Pending');
      deliveryFee = Number(pathaoData.delivery_fee) || 0;
    } else {
      const consignment = await createSteadfastOrderBackend(order, {
        invoice: uniqueRef,
        codAmount: resolvedCodAmount,
        note: exchangeNoteText,
        exchange: true,
      });
      consignmentId = String(consignment.consignment_id || '');
      trackingCode = String(consignment.tracking_code || '');
      courierStatus = String(consignment.status || 'in_review');
    }

    // Only write MySQL orders courier columns if the order itself was not previously booked;
    // otherwise keep original delivered consignment intact and save the exchange parcel in SQLite.
    if (!alreadyHasOrderBooking && consignmentId) {
      const now = getCurrentDateTime();
      const newDatesJson = mergeDeliveryHistory(order.delivery_status_update_datetime, { confirmed: now });
      if (provider === 'pathao') {
        await updateDatabase(connection, order.id, {
          pathao_consignment_id: consignmentId,
          shipping_method: 'pathao',
          delivery_status: 'confirmed',
          pathao_status: courierStatus,
          pathao_delivery_fee: deliveryFee,
          delivery_status_update_datetime: newDatesJson,
        });
      } else {
        await updateDatabase(connection, order.id, {
          steadfast_consignment_id: consignmentId,
          steadfast_tracking_code: trackingCode,
          steadfast_status: courierStatus,
          shipping_method: 'steadfast',
          delivery_status: 'confirmed',
          delivery_status_update_datetime: newDatesJson,
        });
      }
      await connection.query(
        "UPDATE `order_details` SET `delivery_status` = 'confirmed', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }

    db.prepare(
      `UPDATE order_exchanges
       SET courier_provider = ?,
           courier_consignment_id = ?,
           courier_tracking_code = ?,
           courier_status = ?,
           courier_delivery_fee = ?,
           courier_booked_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(bookedProvider, consignmentId, trackingCode, courierStatus, deliveryFee, ex.id);

    db.prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)').run(
      provider === 'pathao' ? 'SEND_PATHAO_EXCHANGE' : 'SEND_STEADFAST_EXCHANGE',
      'SUCCESS',
      `Order #${order.code} Exchange #${ex.id} (${uniqueRef}) -> CID: ${consignmentId}`
    );

    const updatedEx = db.prepare('SELECT * FROM order_exchanges WHERE id = ?').get(ex.id) as any;
    const verifiedOrder = await verifyDatabase(connection, order.id);

    res.json({
      success: true,
      consignment_id: consignmentId,
      tracking_code: trackingCode,
      exchange: {
        ...updatedEx,
        previous_items: parseJsonSafe(updatedEx.previous_items_json, []),
        new_items: parseJsonSafe(updatedEx.new_items_json, []),
        stock_adjustments: parseJsonSafe(updatedEx.stock_adjustments_json, []),
      },
      order: verifiedOrder,
    });
  } catch (err: any) {
    try {
      getDb()
        .prepare('INSERT INTO pathao_api_logs (action, status, details) VALUES (?, ?, ?)')
        .run(
          provider === 'pathao' ? 'SEND_PATHAO_EXCHANGE' : 'SEND_STEADFAST_EXCHANGE',
          'ERROR',
          err.message
        );
    } catch {
      // ignore SQLite log error
    }
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// GET payment history & due summary for an order (SQLite ledger + MySQL payment_status)
router.get('/:id/payments', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    const ledger = computeOrderPaymentLedger(order);
    res.json({ success: true, order_id: order.id, ...ledger });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record a full or partial payment in SQLite order_payments, auto-marking MySQL paid when settled
router.post('/:id/payments', async (req, res) => {
  const orderId = req.params.id;
  const amountNum = Number(req.body?.amount);
  const paymentMethod = String(req.body?.payment_method || 'cash').trim().slice(0, 40) || 'cash';
  const paymentDate = String(req.body?.payment_date || '').trim() || getLocalDateString();
  const note = String(req.body?.note || '').trim().slice(0, 240);

  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    return res.status(400).json({ error: 'Payment amount must be greater than zero.' });
  }

  const connection = await pool.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const beforeLedger = computeOrderPaymentLedger(order, db);

    if (beforeLedger.remaining_due <= 0) {
      return res.status(400).json({ error: 'This order has no remaining due amount.' });
    }

    const appliedAmount = Math.round(Math.min(amountNum, beforeLedger.remaining_due) * 100) / 100;
    db.prepare(
      `INSERT INTO order_payments (order_id, order_code, amount, payment_method, payment_date, note, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'manual', 'admin')`
    ).run(String(order.id), String(order.code || order.id), appliedAmount, paymentMethod, paymentDate, note);

    const newRemaining = Math.max(0, Math.round((beforeLedger.remaining_due - appliedAmount) * 100) / 100);
    if (newRemaining <= 0 && String(order.payment_status || '').toLowerCase() !== 'paid') {
      const now = getCurrentDateTime();
      await updateDatabase(connection, order.id, { payment_status: 'paid' });
      await connection.query(
        "UPDATE `order_details` SET `payment_status` = 'paid', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }

    const verifiedOrder = await verifyDatabase(connection, order.id);
    const updatedLedger = computeOrderPaymentLedger(verifiedOrder, db);

    res.json({
      success: true,
      order: verifiedOrder,
      ...updatedLedger,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

// DELETE a recorded payment entry and re-sync MySQL payment_status if due becomes > 0
router.delete('/:id/payments/:paymentId', async (req, res) => {
  const orderId = req.params.id;
  const paymentId = Number(req.params.paymentId);
  if (!paymentId) return res.status(400).json({ error: 'Invalid payment ID.' });

  const connection = await pool.getConnection();
  try {
    const order = await fetchOrder(connection, orderId);
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM order_payments WHERE id = ? AND order_id = ?')
      .get(paymentId, String(order.id)) as any;
    if (!row) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }

    db.prepare('DELETE FROM order_payments WHERE id = ?').run(paymentId);

    // Re-evaluate unpaid vs paid when a manual payment is removed
    const tempOrder = { ...order, payment_status: 'unpaid' };
    const evalLedger = computeOrderPaymentLedger(tempOrder, db);
    if (evalLedger.remaining_due > 0 && String(order.payment_status || '').toLowerCase() === 'paid') {
      const now = getCurrentDateTime();
      await updateDatabase(connection, order.id, { payment_status: 'unpaid' });
      await connection.query(
        "UPDATE `order_details` SET `payment_status` = 'unpaid', `updated_at` = ? WHERE `order_id` = ?",
        [now, order.id]
      );
    }

    const verifiedOrder = await verifyDatabase(connection, order.id);
    const updatedLedger = computeOrderPaymentLedger(verifiedOrder, db);
    res.json({ success: true, order: verifiedOrder, ...updatedLedger });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  } finally {
    if (connection) connection.release();
  }
});

export default router;
