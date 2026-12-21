import express from 'express';
import pool from '../db.js';
import { getDb, getPurchasePricingConfig } from '../sqlite.js';
import { buildUploadUrl, getCurrentDateTime, getLocalDateString } from '../utils/orderParsers.js';
import { calculatePurchaseCosts } from '../../utils/purchaseCalculator.js';

const router = express.Router();

interface BatchVariationLine {
  stock_id: number | null;
  variation: string;
  sku?: string;
  qty: number;
}

function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function parseItemsJsonField(rawJson: any, fallbackQty?: any, fallbackVariation?: any): BatchVariationLine[] {
  try {
    const arr = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (Array.isArray(arr) && arr.length > 0) {
      return arr
        .map((it: any) => ({
          stock_id: it?.stock_id ? Number(it.stock_id) : null,
          variation: String(it?.variation ?? '').trim(),
          sku: String(it?.sku ?? '').trim(),
          qty: Math.max(0, Math.floor(Number(it?.qty) || 0)),
        }))
        .filter((it) => it.qty > 0);
    }
  } catch {
    // Fallback to legacy single variation row
  }
  const q = Math.max(0, Math.floor(Number(fallbackQty) || 0));
  if (q <= 0) return [];
  return [
    {
      stock_id: null,
      variation: String(fallbackVariation || '').trim(),
      sku: '',
      qty: q,
    },
  ];
}

function parsePurchaseItems(raw: any): BatchVariationLine[] {
  return parseItemsJsonField(raw?.items_json, raw?.qty, raw?.variation);
}

function buildVariationDeltaList(oldItems: BatchVariationLine[], newItems: BatchVariationLine[]) {
  const deltaMap = new Map<string, { stock_id: number | null; variation: string; delta: number }>();
  const makeKey = (it: { stock_id: number | null; variation: string }) =>
    it.stock_id ? `sid:${it.stock_id}` : `var:${it.variation.toLowerCase()}`;

  for (const oldIt of oldItems) {
    const k = makeKey(oldIt);
    const cur = deltaMap.get(k);
    if (cur) cur.delta -= oldIt.qty;
    else deltaMap.set(k, { stock_id: oldIt.stock_id, variation: oldIt.variation, delta: -oldIt.qty });
  }
  for (const newIt of newItems) {
    const k = makeKey(newIt);
    const cur = deltaMap.get(k);
    if (cur) cur.delta += newIt.qty;
    else deltaMap.set(k, { stock_id: newIt.stock_id, variation: newIt.variation, delta: newIt.qty });
  }
  return Array.from(deltaMap.values());
}

function normalizeOrderStatus(p: any): 'ordered' | 'received' | 'cancelled' {
  const s = String(p?.status || 'active').toLowerCase();
  const os = String(p?.order_status || 'received').toLowerCase();
  if (s === 'cancelled' || os === 'cancelled') return 'cancelled';
  if (os === 'ordered') return 'ordered';
  return 'received';
}

function syncParentPoStatus(db: any, poId: number | null | undefined) {
  if (!poId) return;
  const rows = db
    .prepare('SELECT status, order_status FROM product_purchases WHERE po_id = ?')
    .all(Number(poId)) as any[];
  if (rows.length === 0) return;

  let orderedCount = 0;
  let receivedCount = 0;
  let cancelledCount = 0;
  for (const r of rows) {
    const st = normalizeOrderStatus(r);
    if (st === 'cancelled') cancelledCount += 1;
    else if (st === 'ordered') orderedCount += 1;
    else receivedCount += 1;
  }

  let nextStatus = 'ordered';
  if (cancelledCount === rows.length) nextStatus = 'cancelled';
  else if (orderedCount === 0 && receivedCount > 0) nextStatus = 'received';
  else if (orderedCount > 0 && receivedCount > 0) nextStatus = 'partial';

  db.prepare('UPDATE purchase_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    nextStatus,
    Number(poId)
  );
}

export function computeDefaultSupplierBill(p: any): number {
  const netProduct = Math.max(0, (Number(p?.product_price_total) || 0) - (Number(p?.discount_amount) || 0));
  const mode = String(p?.supplier_bill_mode || 'full_logistics').toLowerCase();
  if (mode === 'product_only') {
    return roundMoney(netProduct + (Number(p?.cn_courier_cost) || 0));
  }
  return roundMoney(
    netProduct +
      (Number(p?.cn_courier_cost) || 0) +
      (Number(p?.shipping_cost_total) || 0) +
      (Number(p?.bd_transport_total) || 0)
  );
}

function computePurchasePaymentSummary(p: any, paymentRows: any[]) {
  const orderStatus = normalizeOrderStatus(p);
  const status = orderStatus === 'cancelled' ? 'cancelled' : 'active';
  const defaultBill = computeDefaultSupplierBill(p);
  const hasCustomBill =
    p?.supplier_bill_amount !== null && p?.supplier_bill_amount !== undefined && p?.supplier_bill_amount !== '';
  const originalBill = hasCustomBill ? Math.max(0, roundMoney(Number(p.supplier_bill_amount))) : defaultBill;
  const effectiveBill = status === 'cancelled' ? 0 : originalBill;

  let paidTotal = 0;
  let refundedTotal = 0;
  for (const row of paymentRows) {
    const amt = Math.max(0, Number(row?.amount) || 0);
    if (String(row?.entry_type || 'payment').toLowerCase() === 'refund') refundedTotal += amt;
    else paidTotal += amt;
  }
  paidTotal = roundMoney(paidTotal);
  refundedTotal = roundMoney(refundedTotal);
  const netPaid = roundMoney(paidTotal - refundedTotal);
  const dueAmount = status === 'cancelled' ? 0 : Math.max(0, roundMoney(effectiveBill - netPaid));
  const refundDue =
    status === 'cancelled' ? Math.max(0, netPaid) : Math.max(0, roundMoney(netPaid - effectiveBill));

  return {
    status,
    order_status: orderStatus,
    default_supplier_bill: defaultBill,
    supplier_bill: originalBill,
    has_custom_bill: hasCustomBill,
    paid_total: paidTotal,
    refunded_total: refundedTotal,
    net_paid: netPaid,
    due_amount: dueAmount,
    refund_due: refundDue,
  };
}

function enrichPurchaseRow(
  p: any,
  paymentsByPurchase: Map<number, any[]>,
  adjustmentsByPurchase: Map<number, any[]>,
  latestPurchaseByProduct: Map<number, number>,
  thumbByProductId: Map<number, string | null>
) {
  const parsedItems = parsePurchaseItems(p);
  const orderedItems = parseItemsJsonField(p.ordered_items_json || p.items_json, p.ordered_qty || p.qty, p.variation);
  const orderedQty = Number(p.ordered_qty) > 0 ? Number(p.ordered_qty) : Number(p.qty) || 0;
  const pid = Number(p.product_id);
  const paymentRows = paymentsByPurchase.get(Number(p.id)) || [];
  const adjRows = adjustmentsByPurchase.get(Number(p.id)) || [];
  const paySummary = computePurchasePaymentSummary(p, paymentRows);
  return {
    ...p,
    ...paySummary,
    ordered_qty: orderedQty,
    ordered_items: orderedItems,
    qty_variance: (Number(p.qty) || 0) - orderedQty,
    items: parsedItems,
    payments: paymentRows,
    qty_adjustments: adjRows,
    is_latest: paySummary.status !== 'cancelled' && latestPurchaseByProduct.get(pid) === Number(p.id),
    thumbnail_url: thumbByProductId.get(pid) || null,
  };
}

async function fetchCatalogProductsMap(): Promise<{
  catalogProducts: any[];
  thumbByProductId: Map<number, string | null>;
}> {
  let catalogProducts: any[] = [];
  const thumbByProductId = new Map<number, string | null>();
  try {
    const [rows]: any = await pool.query(
      `SELECT p.id, p.name, p.unit_price, p.purchase_price, p.current_stock, u.file_name AS thumbnail_file_name
       FROM \`products\` p
       LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
       ORDER BY p.name ASC`
    );
    const [stockRows]: any = await pool.query(
      `SELECT id, product_id, variant, sku, qty
       FROM \`product_stocks\`
       ORDER BY id ASC`
    );
    const variationsByProduct = new Map<number, any[]>();
    for (const s of stockRows) {
      const pid = Number(s.product_id);
      if (!variationsByProduct.has(pid)) variationsByProduct.set(pid, []);
      variationsByProduct.get(pid)!.push({
        stock_id: Number(s.id),
        variant: String(s.variant || '').trim() || 'Standard',
        raw_variant: String(s.variant || '').trim(),
        sku: String(s.sku || '').trim(),
        qty: Number(s.qty) || 0,
      });
    }
    catalogProducts = rows.map((r: any) => {
      const thumbnail_url = buildUploadUrl(r.thumbnail_file_name);
      thumbByProductId.set(Number(r.id), thumbnail_url);
      const vars = variationsByProduct.get(Number(r.id)) || [];
      const totalStock =
        vars.length > 0
          ? vars.reduce((sum, v) => sum + (Number(v.qty) || 0), 0)
          : Number(r.current_stock) || 0;
      return {
        id: r.id,
        name: r.name,
        unit_price: r.unit_price,
        purchase_price: r.purchase_price,
        current_stock: totalStock,
        thumbnail_url,
        variations: vars,
      };
    });
  } catch {
    catalogProducts = [];
  }
  return { catalogProducts, thumbByProductId };
}

function getLatestActivePurchaseMap(db: any) {
  const allLatestRows = db
    .prepare(
      "SELECT id, product_id FROM product_purchases WHERE COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' ORDER BY purchase_date DESC, id DESC"
    )
    .all() as any[];
  const latestPurchaseByProduct = new Map<number, number>();
  for (const r of allLatestRows) {
    const pid = Number(r.product_id);
    if (!latestPurchaseByProduct.has(pid)) {
      latestPurchaseByProduct.set(pid, Number(r.id));
    }
  }
  return latestPurchaseByProduct;
}

function insertPurchaseLineItem(
  db: any,
  params: {
    poId: number | null;
    orderCode: string;
    productId: number;
    productName: string;
    supplier: string;
    dateStr: string;
    note: string;
    lineItems: BatchVariationLine[];
    calc: ReturnType<typeof calculatePurchaseCosts>;
    customBill: number | null;
    supplierBillMode?: string;
    saveAsOrdered: boolean;
  }
): number {
  const itemsJsonStr = JSON.stringify(params.lineItems);
  const variationSummary = formatVariationSummary(params.lineItems);
  const orderStatus = params.saveAsOrdered ? 'ordered' : 'received';
  const syncedFlag = params.saveAsOrdered ? 0 : 1;
  const receivedAt = params.saveAsOrdered ? null : getCurrentDateTime();
  const billMode = params.supplierBillMode === 'product_only' ? 'product_only' : 'full_logistics';

  const info = db
    .prepare(
      `INSERT INTO product_purchases (
        po_id, order_code, product_id, product_name, variation, items_json, ordered_items_json, supplier, qty, ordered_qty,
        rate_per_pcs, product_price_total, discount_amount, cn_courier_cost, weight, shipping_rate,
        shipping_cost_total, shipping_cost_per_product, bd_transport_per_pc, bd_transport_total,
        packaging_per_pc, packaging_total, platform_charge_per_pc, demurrage_charge_per_pc,
        marketing_cost_per_product, marketing_total, sub_total, final_per_product_cost,
        profit_margin_25, profit_margin_28, marketing_pct, profit_margin_1_pct, profit_margin_2_pct,
        final_price, unit_cost, total_cost, supplier_bill_amount, supplier_bill_mode, status, order_status, received_at,
        purchase_date, synced_to_mysql, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    )
    .run(
      params.poId,
      params.orderCode,
      params.productId,
      params.productName,
      variationSummary,
      itemsJsonStr,
      itemsJsonStr,
      params.supplier,
      params.calc.qty,
      params.calc.qty,
      params.calc.ratePerPcs,
      params.calc.productPriceTotal,
      params.calc.discountAmount,
      params.calc.cnCourierCost,
      params.calc.weight,
      params.calc.shippingRate,
      params.calc.shippingCostTotal,
      params.calc.shippingCostPerProduct,
      params.calc.bdTransportPerPc,
      params.calc.bdTransportTotal,
      params.calc.packagingPerPc,
      params.calc.packagingTotal,
      params.calc.platformChargePerPc,
      params.calc.demurrageChargePerPc,
      params.calc.marketingCostPerProduct,
      params.calc.marketingTotal,
      params.calc.subTotal,
      params.calc.finalPerProductCost,
      params.calc.profitMargin25,
      params.calc.profitMargin28,
      params.calc.marketingPct,
      params.calc.profitMargin1Pct,
      params.calc.profitMargin2Pct,
      params.calc.finalPrice,
      params.calc.finalPerProductCost > 0 ? params.calc.finalPerProductCost : params.calc.ratePerPcs,
      params.calc.subTotal,
      params.customBill,
      billMode,
      orderStatus,
      receivedAt,
      params.dateStr,
      syncedFlag,
      params.note
    );

  return Number(info.lastInsertRowid);
}

function getPaymentsByPurchaseMap(db: any) {
  const rows = db
    .prepare('SELECT * FROM supplier_payments WHERE purchase_id IS NOT NULL ORDER BY payment_date DESC, id DESC')
    .all() as any[];
  const map = new Map<number, any[]>();
  for (const r of rows) {
    const pid = Number(r.purchase_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid)!.push(r);
  }
  return map;
}

function getAdjustmentsByPurchaseMap(db: any) {
  const rows = db
    .prepare('SELECT * FROM purchase_qty_adjustments ORDER BY created_at DESC, id DESC')
    .all() as any[];
  const map = new Map<number, any[]>();
  for (const r of rows) {
    const pid = Number(r.purchase_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid)!.push(r);
  }
  return map;
}

function updatePurchaseCalculatedFields(
  db: any,
  id: number,
  meta: {
    orderCode: string;
    variationSummary: string;
    itemsJson: string;
    supplier: string;
    dateStr: string;
    note: string;
    qtyAdjustmentNote?: string;
    orderedQty?: number;
    orderedItemsJson?: string;
    supplierBillMode?: string;
  },
  calc: ReturnType<typeof calculatePurchaseCosts>
) {
  db.prepare(
    `UPDATE product_purchases SET
      order_code = ?, variation = ?, items_json = ?, supplier = ?, qty = ?,
      rate_per_pcs = ?, product_price_total = ?, discount_amount = ?, cn_courier_cost = ?, weight = ?, shipping_rate = ?,
      shipping_cost_total = ?, shipping_cost_per_product = ?, bd_transport_per_pc = ?, bd_transport_total = ?,
      packaging_per_pc = ?, packaging_total = ?, platform_charge_per_pc = ?, demurrage_charge_per_pc = ?,
      marketing_cost_per_product = ?, marketing_total = ?, sub_total = ?, final_per_product_cost = ?,
      profit_margin_25 = ?, profit_margin_28 = ?, marketing_pct = ?, profit_margin_1_pct = ?, profit_margin_2_pct = ?,
      final_price = ?, unit_cost = ?, total_cost = ?,
      purchase_date = ?, note = ?,
      qty_adjustment_note = COALESCE(?, qty_adjustment_note),
      ordered_qty = COALESCE(?, ordered_qty),
      ordered_items_json = COALESCE(?, ordered_items_json),
      supplier_bill_mode = COALESCE(?, supplier_bill_mode),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?`
  ).run(
    meta.orderCode,
    meta.variationSummary,
    meta.itemsJson,
    meta.supplier,
    calc.qty,
    calc.ratePerPcs,
    calc.productPriceTotal,
    calc.discountAmount,
    calc.cnCourierCost,
    calc.weight,
    calc.shippingRate,
    calc.shippingCostTotal,
    calc.shippingCostPerProduct,
    calc.bdTransportPerPc,
    calc.bdTransportTotal,
    calc.packagingPerPc,
    calc.packagingTotal,
    calc.platformChargePerPc,
    calc.demurrageChargePerPc,
    calc.marketingCostPerProduct,
    calc.marketingTotal,
    calc.subTotal,
    calc.finalPerProductCost,
    calc.profitMargin25,
    calc.profitMargin28,
    calc.marketingPct,
    calc.profitMargin1Pct,
    calc.profitMargin2Pct,
    calc.finalPrice,
    calc.finalPerProductCost > 0 ? calc.finalPerProductCost : calc.ratePerPcs,
    calc.subTotal,
    meta.dateStr,
    meta.note,
    meta.qtyAdjustmentNote ?? null,
    meta.orderedQty ?? null,
    meta.orderedItemsJson ?? null,
    meta.supplierBillMode ?? null,
    id
  );
}

function formatVariationSummary(items: BatchVariationLine[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0].variation || 'Standard';
  return items.map((it) => `${it.variation || 'Standard'} (${it.qty})`).join(', ');
}

function normalizeItemsFromBody(body: any): BatchVariationLine[] {
  if (Array.isArray(body?.items)) {
    return body.items
      .map((it: any) => ({
        stock_id: it?.stock_id ? Number(it.stock_id) : null,
        variation: String(it?.variation ?? '').trim(),
        sku: String(it?.sku ?? '').trim(),
        qty: Math.max(0, Math.floor(Number(it?.qty) || 0)),
      }))
      .filter((it: BatchVariationLine) => it.qty > 0);
  }
  const singleQty = Math.max(0, Math.floor(Number(body?.qty) || 0));
  if (singleQty <= 0) return [];
  return [
    {
      stock_id: null,
      variation: String(body?.variation || '').trim(),
      sku: '',
      qty: singleQty,
    },
  ];
}

async function applyVariationStockDeltas(pid: number, deltas: { stock_id: number | null; variation: string; delta: number }[]) {
  const nonZero = deltas.filter((d) => d.delta !== 0);
  if (nonZero.length === 0) return;
  const now = getCurrentDateTime();
  const totalDelta = nonZero.reduce((sum, d) => sum + d.delta, 0);

  for (const d of nonZero) {
    if (d.stock_id) {
      await pool.query(
        'UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `id` = ? AND `product_id` = ?',
        [d.delta, now, d.stock_id, pid]
      );
    } else if (d.variation && d.variation !== 'Standard') {
      await pool.query(
        'UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?',
        [d.delta, now, pid, d.variation]
      );
    } else {
      await pool.query(
        "UPDATE `product_stocks` SET `qty` = GREATEST(0, `qty` + ?), `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
        [d.delta, now, pid]
      );
    }
  }

  // Only update qty/current_stock in MySQL; keep all purchase cost & selling calculations in SQLite.
  const [sumRows]: any = await pool.query(
    'SELECT COUNT(*) AS cnt, COALESCE(SUM(`qty`), 0) AS total_qty FROM `product_stocks` WHERE `product_id` = ?',
    [pid]
  );
  const hasStockRows = Number(sumRows?.[0]?.cnt || 0) > 0;
  const syncedTotalQty = Number(sumRows?.[0]?.total_qty || 0);

  if (hasStockRows) {
    await pool.query('UPDATE `products` SET `current_stock` = ?, `updated_at` = ? WHERE `id` = ?', [
      syncedTotalQty,
      now,
      pid,
    ]);
  } else {
    await pool.query('UPDATE `products` SET `current_stock` = GREATEST(0, `current_stock` + ?), `updated_at` = ? WHERE `id` = ?', [
      totalDelta,
      now,
      pid,
    ]);
  }
}

// GET all purchases from SQLite + product catalog options from read-only MySQL
router.get('/', async (req, res) => {
  try {
    const db = getDb();
    const filterProductId = req.query.product_id ? Number(req.query.product_id) : null;
    const purchases = db
      .prepare(
        filterProductId
          ? 'SELECT * FROM product_purchases WHERE product_id = ? ORDER BY purchase_date DESC, id DESC'
          : 'SELECT * FROM product_purchases ORDER BY purchase_date DESC, id DESC'
      )
      .all(...(filterProductId ? [filterProductId] : [])) as any[];

    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);

    const summaryMap = new Map<string, any>();
    for (const p of purchases) {
      if (normalizeOrderStatus(p) === 'cancelled') continue;
      const key = `${p.product_id}::${p.product_name}`;
      const existing = summaryMap.get(key);
      const effectiveCost = Number(p.final_per_product_cost || p.unit_cost) || 0;
      const effectiveTotal = Number(p.sub_total || p.total_cost) || 0;
      const isOrderedOnly = normalizeOrderStatus(p) === 'ordered';
      if (existing) {
        existing.count += 1;
        existing.orderedCount += isOrderedOnly ? 1 : 0;
        existing.totalQty += Number(p.qty) || 0;
        existing.totalCost += effectiveTotal;
        if (p.purchase_date >= existing.lastDate) {
          existing.lastDate = p.purchase_date;
          existing.lastCost = effectiveCost;
          existing.lastFinalPrice = Number(p.final_price) || 0;
        }
      } else {
        summaryMap.set(key, {
          product_id: p.product_id,
          name: p.product_name,
          count: 1,
          orderedCount: isOrderedOnly ? 1 : 0,
          totalQty: Number(p.qty) || 0,
          totalCost: effectiveTotal,
          lastDate: p.purchase_date,
          lastCost: effectiveCost,
          lastFinalPrice: Number(p.final_price) || 0,
        });
      }
    }

    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();

    const enrichedPurchases = purchases.map((p) =>
      enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );
    const enrichedSummary = Array.from(summaryMap.values()).map((s) => ({
      ...s,
      thumbnail_url: thumbByProductId.get(Number(s.product_id)) || null,
    }));

    const pricingConfig = getPurchasePricingConfig(db);

    res.json({
      success: true,
      purchases: enrichedPurchases,
      summary: enrichedSummary,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET Supplier-wise Purchase Orders grouped with their product items (including legacy batches)
router.get('/orders', async (_req, res) => {
  try {
    const db = getDb();
    const poRows = db
      .prepare('SELECT * FROM purchase_orders ORDER BY purchase_date DESC, id DESC')
      .all() as any[];
    const purchaseRows = db
      .prepare('SELECT * FROM product_purchases ORDER BY purchase_date DESC, id DESC')
      .all() as any[];

    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);
    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();

    const enrichedItems = purchaseRows.map((p) =>
      enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );

    const itemsByPoId = new Map<number, any[]>();
    const standaloneItems: any[] = [];
    for (const item of enrichedItems) {
      if (item.po_id) {
        const pid = Number(item.po_id);
        if (!itemsByPoId.has(pid)) itemsByPoId.set(pid, []);
        itemsByPoId.get(pid)!.push(item);
      } else {
        standaloneItems.push(item);
      }
    }

    const buildPoEnvelope = (header: any, items: any[], isLegacy = false) => {
      let orderedCount = 0;
      let receivedCount = 0;
      let cancelledCount = 0;
      let totalOrderedQty = 0;
      let totalReceivedQty = 0;
      let totalBill = 0;
      let totalPaid = 0;
      let totalRefunded = 0;
      let totalDue = 0;
      let totalRefundDue = 0;
      let totalLandedCost = 0;

      for (const it of items) {
        const st = normalizeOrderStatus(it);
        if (st === 'cancelled') cancelledCount += 1;
        else if (st === 'ordered') orderedCount += 1;
        else receivedCount += 1;

        if (st !== 'cancelled') {
          totalOrderedQty += Number(it.ordered_qty || it.qty) || 0;
          totalReceivedQty += st === 'received' ? Number(it.qty) || 0 : 0;
          totalBill += Number(it.supplier_bill) || 0;
          totalLandedCost += Number(it.sub_total || it.total_cost) || 0;
        }
        totalPaid += Number(it.paid_total) || 0;
        totalRefunded += Number(it.refunded_total) || 0;
        totalDue += Number(it.due_amount) || 0;
        totalRefundDue += Number(it.refund_due) || 0;
      }

      let derivedStatus = 'ordered';
      if (items.length > 0 && cancelledCount === items.length) derivedStatus = 'cancelled';
      else if (orderedCount === 0 && receivedCount > 0) derivedStatus = 'received';
      else if (orderedCount > 0 && receivedCount > 0) derivedStatus = 'partial';

      return {
        id: header.id,
        is_legacy: isLegacy,
        po_code: header.po_code || (items[0]?.order_code ? items[0].order_code : `PO-${Math.abs(Number(header.id))}`),
        supplier_name: header.supplier_name || items[0]?.supplier || 'Direct Supplier',
        purchase_date: header.purchase_date || items[0]?.purchase_date || '',
        status: derivedStatus,
        note: header.note || '',
        item_count: items.length,
        ordered_count: orderedCount,
        received_count: receivedCount,
        cancelled_count: cancelledCount,
        total_ordered_qty: totalOrderedQty,
        total_received_qty: totalReceivedQty,
        total_bill: roundMoney(totalBill),
        total_paid: roundMoney(totalPaid),
        total_refunded: roundMoney(totalRefunded),
        total_due: roundMoney(totalDue),
        total_refund_due: roundMoney(totalRefundDue),
        total_landed_cost: roundMoney(totalLandedCost),
        items,
      };
    };

    const orders: any[] = [];
    for (const po of poRows) {
      orders.push(buildPoEnvelope(po, itemsByPoId.get(Number(po.id)) || [], false));
    }
    for (const legacy of standaloneItems) {
      orders.push(
        buildPoEnvelope(
          {
            id: -Number(legacy.id),
            po_code: legacy.order_code || `#${legacy.id}`,
            supplier_name: legacy.supplier || 'Direct Supplier',
            purchase_date: legacy.purchase_date,
            note: legacy.note || '',
          },
          [legacy],
          true
        )
      );
    }

    orders.sort((a, b) => {
      if (a.purchase_date !== b.purchase_date) return a.purchase_date < b.purchase_date ? 1 : -1;
      return Math.abs(b.id) - Math.abs(a.id);
    });

    const pricingConfig = getPurchasePricingConfig(db);
    res.json({
      success: true,
      orders,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET Read-Only Purchase History isolated for a single product
router.get('/by-product/:productId', async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    if (!productId) return res.status(400).json({ error: 'Invalid product ID.' });

    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM product_purchases WHERE product_id = ? ORDER BY purchase_date DESC, id DESC')
      .all(productId) as any[];

    const latestPurchaseByProduct = getLatestActivePurchaseMap(db);
    const paymentsByPurchase = getPaymentsByPurchaseMap(db);
    const adjustmentsByPurchase = getAdjustmentsByPurchaseMap(db);
    const { catalogProducts, thumbByProductId } = await fetchCatalogProductsMap();

    const product = catalogProducts.find((c) => Number(c.id) === productId) || null;
    const history = rows.map((p) =>
      enrichPurchaseRow(p, paymentsByPurchase, adjustmentsByPurchase, latestPurchaseByProduct, thumbByProductId)
    );

    const pricingConfig = getPurchasePricingConfig(db);
    res.json({
      success: true,
      product,
      history,
      catalog_products: catalogProducts,
      pricing_config: pricingConfig,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST create a Supplier-wise multi-product Purchase Order (saved as 'ordered' -> MySQL untouched until Receive)
router.post('/orders', (req, res) => {
  try {
    const body = req.body || {};
    const poCode = String(body.po_code || body.order_code || '').trim();
    const supplier = String(body.supplier || body.supplier_name || '').trim() || 'Direct Supplier';
    const dateStr = String(body.purchase_date || '').trim() || getLocalDateString();
    const note = String(body.note || '').trim();
    const rawProducts = Array.isArray(body.products) ? body.products : [];

    if (rawProducts.length === 0) {
      return res.status(400).json({ error: 'Please check-mark at least one product for this Purchase Order.' });
    }

    const db = getDb();
    const pricingConfig = getPurchasePricingConfig(db);

    const preparedLines: {
      productId: number;
      productName: string;
      orderCode: string;
      lineItems: BatchVariationLine[];
      calc: ReturnType<typeof calculatePurchaseCosts>;
      note: string;
      supplierBillMode: string;
      initialPaymentAmount: number;
    }[] = [];

    for (const prod of rawProducts) {
      const pid = Number(prod.product_id);
      const pname = String(prod.product_name || '').trim();
      const lineOrderCode = String(prod.order_code || '').trim();
      const varItems = normalizeItemsFromBody(prod);
      if (!pid || !pname) {
        return res.status(400).json({ error: 'Every selected product must include a valid product ID and name.' });
      }
      if (varItems.length === 0) {
        return res.status(400).json({ error: `Please enter quantity for at least one variation of "${pname}".` });
      }

      const totalQtyNum = varItems.reduce((sum, it) => sum + it.qty, 0);
      const calc = calculatePurchaseCosts({
        ratePerPcs: prod.rate_per_pcs ?? 0,
        qty: totalQtyNum,
        discountAmount: prod.discount_amount ?? 0,
        cnCourierCost: prod.cn_courier_cost ?? 0,
        weight: prod.weight ?? 0,
        shippingRate: prod.shipping_rate ?? 0,
        bdTransportTotal: prod.bd_transport_total !== undefined ? prod.bd_transport_total : undefined,
        bdTransportPerPc: prod.bd_transport_per_pc ?? 0,
        packagingPerPc: prod.packaging_per_pc ?? 0,
        platformChargePerPc: prod.platform_charge_per_pc ?? 0,
        demurrageChargePerPc: prod.demurrage_charge_per_pc ?? 0,
        finalPrice: prod.final_price ?? 0,
        marketingPct: prod.marketing_pct ?? pricingConfig.marketing_cost_pct,
        profitMargin1Pct: prod.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
        profitMargin2Pct: prod.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
      });

      preparedLines.push({
        productId: pid,
        productName: pname,
        orderCode: lineOrderCode,
        lineItems: varItems,
        calc,
        note: String(prod.note || '').trim(),
        supplierBillMode: prod.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics',
        initialPaymentAmount: Math.max(0, roundMoney(Number(prod.initial_payment_amount) || 0)),
      });
    }

    const poInfo = db
      .prepare(
        `INSERT INTO purchase_orders (po_code, supplier_name, purchase_date, status, note)
         VALUES (?, ?, ?, 'ordered', ?)`
      )
      .run(poCode, supplier, dateStr, note);

    const poId = Number(poInfo.lastInsertRowid);
    const effectivePoCode = poCode || `PO-${poId}`;
    if (!poCode) {
      db.prepare('UPDATE purchase_orders SET po_code = ? WHERE id = ?').run(effectivePoCode, poId);
    }

    const createdLineIds: number[] = [];
    const initPayMethod = String(body.initial_payment_method || 'cash').trim() || 'cash';
    const initPayDate = String(body.initial_payment_date || '').trim() || dateStr;
    const initPayNote = String(body.initial_payment_note || 'Initial advance on PO').trim();

    for (const line of preparedLines) {
      const itemOrderCode = line.orderCode || effectivePoCode;
      const purchaseId = insertPurchaseLineItem(db, {
        poId,
        orderCode: itemOrderCode,
        productId: line.productId,
        productName: line.productName,
        supplier,
        dateStr,
        note: line.note || note,
        lineItems: line.lineItems,
        calc: line.calc,
        customBill: null,
        supplierBillMode: line.supplierBillMode,
        saveAsOrdered: true,
      });
      createdLineIds.push(purchaseId);

      if (line.initialPaymentAmount > 0) {
        db.prepare(
          `INSERT INTO supplier_payments (
            supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
          ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
        ).run(
          supplier,
          poId,
          purchaseId,
          itemOrderCode,
          line.initialPaymentAmount,
          initPayMethod,
          initPayDate,
          initPayNote
        );
      }
    }

    const createdPo = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(poId);
    res.json({
      success: true,
      po: createdPo,
      purchase_ids: createdLineIds,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record a single-product purchase (defaults to 'ordered' -> stock synced on Receive)
router.post('/', async (req, res) => {
  try {
    const body = req.body || {};
    const pid = Number(body.product_id);
    const productName = String(body.product_name || '').trim();
    const orderCode = String(body.order_code || '').trim();
    const supplier = String(body.supplier || '').trim() || 'Direct Supplier';
    const dateStr = String(body.purchase_date || '').trim() || getLocalDateString();
    const saveAsOrdered = body.save_as_ordered !== false && body.receive_immediately !== true;
    const syncMysqlStock = !saveAsOrdered && body.sync_mysql_stock !== false;
    const note = String(body.note || '').trim();

    if (!pid || !productName) {
      return res.status(400).json({ error: 'Product selection is required.' });
    }

    const lineItems = normalizeItemsFromBody(body);
    if (lineItems.length === 0) {
      return res.status(400).json({ error: 'Please enter quantity for at least one variation.' });
    }

    const db = getDb();
    const pricingConfig = getPurchasePricingConfig(db);
    const totalQtyNum = lineItems.reduce((sum, it) => sum + it.qty, 0);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? body.unit_cost ?? 0,
      qty: totalQtyNum,
      discountAmount: body.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? 0,
      weight: body.weight ?? 0,
      shippingRate: body.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total !== undefined ? body.bd_transport_total : undefined,
      bdTransportPerPc: body.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? 0,
      marketingPct: body.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: body.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: body.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
    });

    if (syncMysqlStock) {
      await applyVariationStockDeltas(
        pid,
        lineItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: it.qty }))
      );
    }

    const poInfo = db
      .prepare(
        `INSERT INTO purchase_orders (po_code, supplier_name, purchase_date, status, note)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(orderCode, supplier, dateStr, saveAsOrdered ? 'ordered' : 'received', note);
    const poId = Number(poInfo.lastInsertRowid);
    const effectiveOrderCode = orderCode || `PO-${poId}`;
    if (!orderCode) {
      db.prepare('UPDATE purchase_orders SET po_code = ? WHERE id = ?').run(effectiveOrderCode, poId);
    }

    const customBill =
      body.supplier_bill_amount !== undefined && body.supplier_bill_amount !== null && body.supplier_bill_amount !== ''
        ? Math.max(0, roundMoney(Number(body.supplier_bill_amount)))
        : null;

    const purchaseId = insertPurchaseLineItem(db, {
      poId,
      orderCode: effectiveOrderCode,
      productId: pid,
      productName,
      supplier,
      dateStr,
      note,
      lineItems,
      calc,
      customBill,
      supplierBillMode: body.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics',
      saveAsOrdered: saveAsOrdered || !syncMysqlStock,
    });

    const initPayAmt = roundMoney(Number(body.initial_payment_amount) || 0);
    if (initPayAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
      ).run(
        supplier,
        poId,
        purchaseId,
        effectiveOrderCode,
        initPayAmt,
        String(body.initial_payment_method || 'cash').trim() || 'cash',
        String(body.initial_payment_date || '').trim() || dateStr,
        String(body.initial_payment_note || 'Payment recorded at purchase').trim()
      );
    }

    const created = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(purchaseId) as any;
    const payRows = db.prepare('SELECT * FROM supplier_payments WHERE purchase_id = ?').all(purchaseId) as any[];
    res.json({
      success: true,
      po_id: poId,
      purchase: {
        ...created,
        ...computePurchasePaymentSummary(created, payRows),
        items: lineItems,
        ordered_items: lineItems,
        is_latest: true,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update ONLY the latest active purchase record for a product (older/cancelled purchases are locked)
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) {
      return res.status(404).json({ error: 'Purchase record not found.' });
    }
    if (String(existing.status || 'active').toLowerCase() === 'cancelled') {
      return res.status(400).json({ error: 'Cancelled purchase cannot be edited.' });
    }

    const latest = db
      .prepare(
        "SELECT id FROM product_purchases WHERE product_id = ? AND COALESCE(status, 'active') != 'cancelled' ORDER BY purchase_date DESC, id DESC LIMIT 1"
      )
      .get(existing.product_id) as any;

    if (!latest || Number(latest.id) !== id) {
      return res.status(403).json({
        error: 'Only the last active purchase for this product can be edited. Older purchase history is locked.',
      });
    }

    const body = req.body || {};
    const orderCode = String(body.order_code ?? existing.order_code ?? '').trim();
    const supplier = String(body.supplier ?? existing.supplier ?? '').trim() || 'Direct Supplier';
    const dateStr = String(body.purchase_date ?? existing.purchase_date ?? '').trim() || getLocalDateString();
    const note = String(body.note ?? existing.note ?? '').trim();

    const newItems = normalizeItemsFromBody(body);
    if (newItems.length === 0) {
      return res.status(400).json({ error: 'Please enter quantity for at least one variation.' });
    }

    const pricingConfig = getPurchasePricingConfig(db);
    const oldItems = parsePurchaseItems(existing);
    const totalQtyNum = newItems.reduce((sum, it) => sum + it.qty, 0);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? body.unit_cost ?? existing.rate_per_pcs ?? 0,
      qty: totalQtyNum,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal:
        body.bd_transport_total !== undefined
          ? body.bd_transport_total
          : body.bd_transport_per_pc !== undefined
            ? undefined
            : existing.bd_transport_total,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: body.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: body.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: body.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
    });

    if (Boolean(existing.synced_to_mysql)) {
      await applyVariationStockDeltas(Number(existing.product_id), buildVariationDeltaList(oldItems, newItems));
    }

    const adjCountRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM purchase_qty_adjustments WHERE purchase_id = ?')
      .get(id) as any;
    const hasPriorAdj = Number(adjCountRow?.cnt || 0) > 0;
    const newItemsJson = JSON.stringify(newItems);
    const variationSummary = formatVariationSummary(newItems);

    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode,
        variationSummary,
        itemsJson: newItemsJson,
        supplier,
        dateStr,
        note,
        orderedQty: hasPriorAdj ? undefined : calc.qty,
        orderedItemsJson: hasPriorAdj ? undefined : newItemsJson,
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? 'full_logistics',
      },
      calc
    );

    if (String(existing.supplier || '').trim() !== supplier) {
      db.prepare('UPDATE supplier_payments SET supplier_name = ? WHERE purchase_id = ?').run(supplier, id);
    }

    const updated = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    res.json({
      success: true,
      purchase: { ...updated, items: newItems, is_latest: true },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST receive & confirm received quantities for an 'ordered' purchase line item -> adds to MySQL stock
router.post('/:id/receive', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Purchase record not found.' });

    const currentStatus = normalizeOrderStatus(existing);
    if (currentStatus === 'cancelled') {
      return res.status(400).json({ error: 'Cannot receive a cancelled purchase item.' });
    }
    if (currentStatus === 'received' && Boolean(existing.synced_to_mysql)) {
      return res.status(400).json({ error: 'This item is already received. Use Adjust Qty instead.' });
    }

    const body = req.body || {};
    const receivedItems =
      Array.isArray(body.items) && body.items.length > 0 ? normalizeItemsFromBody(body) : parsePurchaseItems(existing);
    if (receivedItems.length === 0) {
      return res.status(400).json({
        error: 'Received quantity must be greater than 0. Use Cancel if this product did not arrive.',
      });
    }

    const orderedQty = Number(existing.ordered_qty) > 0 ? Number(existing.ordered_qty) : Number(existing.qty) || 0;
    const orderedItems = parseItemsJsonField(
      existing.ordered_items_json || existing.items_json,
      orderedQty,
      existing.variation
    );
    const newQty = receivedItems.reduce((sum, it) => sum + it.qty, 0);
    const reason = String(body.reason || '').trim();

    const pricingConfig = getPurchasePricingConfig(db);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? existing.rate_per_pcs ?? existing.unit_cost ?? 0,
      qty: newQty,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total ?? existing.bd_transport_total ?? 0,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: existing.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: existing.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: existing.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
    });

    const syncStock = body.sync_mysql_stock !== false;
    if (syncStock) {
      await applyVariationStockDeltas(
        Number(existing.product_id),
        receivedItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: it.qty }))
      );
    }

    const newItemsJson = JSON.stringify(receivedItems);
    const variationSummary = formatVariationSummary(receivedItems);

    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode: String(existing.order_code || ''),
        variationSummary,
        itemsJson: newItemsJson,
        supplier: String(existing.supplier || 'Direct Supplier'),
        dateStr: String(existing.purchase_date || getLocalDateString()),
        note: String(existing.note || ''),
        qtyAdjustmentNote: reason || existing.qty_adjustment_note || '',
        orderedQty,
        orderedItemsJson: JSON.stringify(orderedItems),
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? 'full_logistics',
      },
      calc
    );

    db.prepare(
      `UPDATE product_purchases
       SET order_status = 'received',
           synced_to_mysql = ?,
           received_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(syncStock ? 1 : 0, id);

    if (newQty !== orderedQty) {
      db.prepare(
        `INSERT INTO purchase_qty_adjustments (
          purchase_id, previous_qty, new_qty, delta_qty,
          previous_items_json, new_items_json, previous_total, new_total,
          stock_synced, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        orderedQty,
        newQty,
        newQty - orderedQty,
        JSON.stringify(orderedItems),
        newItemsJson,
        roundMoney(Number(existing.sub_total || existing.total_cost) || 0),
        calc.subTotal,
        syncStock ? 1 : 0,
        reason || (newQty < orderedQty ? 'Short quantity received on arrival' : 'Extra quantity received on arrival')
      );
    }

    const supplierRefundAmt = roundMoney(Number(body.supplier_refund_amount) || 0);
    if (supplierRefundAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || 'Direct Supplier'),
        existing.po_id || null,
        id,
        String(existing.order_code || ''),
        supplierRefundAmt,
        String(body.refund_method || 'cash').trim() || 'cash',
        String(body.refund_date || '').trim() || getLocalDateString(),
        String(body.refund_note || reason || `Short qty adjustment (${newQty - orderedQty} pcs)`).trim()
      );
    }

    syncParentPoStatus(db, existing.po_id);

    const updated = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    const payRows = db.prepare('SELECT * FROM supplier_payments WHERE purchase_id = ?').all(id) as any[];
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows),
        items: receivedItems,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST adjust variation quantities (short / excess) on ANY active purchase item
router.post('/:id/adjust-qty', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Purchase record not found.' });
    if (normalizeOrderStatus(existing) === 'cancelled') {
      return res.status(400).json({ error: 'Cannot adjust quantity on a cancelled purchase.' });
    }

    const body = req.body || {};
    const newItems = normalizeItemsFromBody(body);
    if (newItems.length === 0) {
      return res.status(400).json({
        error: 'Quantity must be greater than 0. Use Cancel Product if this item was cancelled.',
      });
    }

    const oldItems = parsePurchaseItems(existing);
    const oldQty = Number(existing.qty) || 0;
    const newQty = newItems.reduce((sum, it) => sum + it.qty, 0);
    const deltaQty = newQty - oldQty;
    const reason = String(body.reason || '').trim();

    const pricingConfig = getPurchasePricingConfig(db);
    const calc = calculatePurchaseCosts({
      ratePerPcs: body.rate_per_pcs ?? existing.rate_per_pcs ?? existing.unit_cost ?? 0,
      qty: newQty,
      discountAmount: body.discount_amount ?? existing.discount_amount ?? 0,
      cnCourierCost: body.cn_courier_cost ?? existing.cn_courier_cost ?? 0,
      weight: body.weight ?? existing.weight ?? 0,
      shippingRate: body.shipping_rate ?? existing.shipping_rate ?? 0,
      bdTransportTotal: body.bd_transport_total ?? existing.bd_transport_total ?? 0,
      bdTransportPerPc: body.bd_transport_per_pc ?? existing.bd_transport_per_pc ?? 0,
      packagingPerPc: body.packaging_per_pc ?? existing.packaging_per_pc ?? 0,
      platformChargePerPc: body.platform_charge_per_pc ?? existing.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: body.demurrage_charge_per_pc ?? existing.demurrage_charge_per_pc ?? 0,
      finalPrice: body.final_price ?? existing.final_price ?? 0,
      marketingPct: existing.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: existing.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: existing.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
    });

    const syncStock = Boolean(existing.synced_to_mysql) && body.sync_mysql_stock !== false;
    if (syncStock) {
      await applyVariationStockDeltas(Number(existing.product_id), buildVariationDeltaList(oldItems, newItems));
    }

    const preservedOrderedQty = Number(existing.ordered_qty) > 0 ? Number(existing.ordered_qty) : oldQty;
    const preservedOrderedItemsJson =
      existing.ordered_items_json && existing.ordered_items_json !== '[]'
        ? existing.ordered_items_json
        : JSON.stringify(oldItems);

    const newItemsJson = JSON.stringify(newItems);
    const variationSummary = formatVariationSummary(newItems);

    updatePurchaseCalculatedFields(
      db,
      id,
      {
        orderCode: String(existing.order_code || ''),
        variationSummary,
        itemsJson: newItemsJson,
        supplier: String(existing.supplier || 'Direct Supplier'),
        dateStr: String(existing.purchase_date || getLocalDateString()),
        note: String(existing.note || ''),
        qtyAdjustmentNote: reason || existing.qty_adjustment_note || '',
        orderedQty: preservedOrderedQty,
        orderedItemsJson: preservedOrderedItemsJson,
        supplierBillMode: body.supplier_bill_mode ?? existing.supplier_bill_mode ?? 'full_logistics',
      },
      calc
    );

    db.prepare(
      `INSERT INTO purchase_qty_adjustments (
        purchase_id, previous_qty, new_qty, delta_qty,
        previous_items_json, new_items_json, previous_total, new_total,
        stock_synced, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      oldQty,
      newQty,
      deltaQty,
      JSON.stringify(oldItems),
      newItemsJson,
      roundMoney(Number(existing.sub_total || existing.total_cost) || 0),
      calc.subTotal,
      syncStock ? 1 : 0,
      reason
    );

    const supplierRefundAmt = roundMoney(Number(body.supplier_refund_amount) || 0);
    if (supplierRefundAmt > 0) {
      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || 'Direct Supplier'),
        existing.po_id || null,
        id,
        String(existing.order_code || ''),
        supplierRefundAmt,
        String(body.refund_method || 'cash').trim() || 'cash',
        String(body.refund_date || '').trim() || getLocalDateString(),
        String(body.refund_note || reason || `Short qty adjustment (${deltaQty} pcs)`).trim()
      );
    }

    const updated = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    const payRows = db.prepare('SELECT * FROM supplier_payments WHERE purchase_id = ?').all(id) as any[];
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows),
        items: newItems,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST cancel a specific product item in a purchase/PO, optionally reverse MySQL stock (only if received) & record refund
router.post('/:id/cancel', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Purchase record not found.' });
    if (normalizeOrderStatus(existing) === 'cancelled') {
      return res.status(400).json({ error: 'Purchase item is already cancelled.' });
    }

    const body = req.body || {};
    const cancelReason = String(body.cancel_reason || body.reason || '').trim();
    const reverseMysqlStock = Boolean(existing.synced_to_mysql) && body.reverse_mysql_stock !== false;
    const oldItems = parsePurchaseItems(existing);

    if (reverseMysqlStock && oldItems.length > 0) {
      await applyVariationStockDeltas(
        Number(existing.product_id),
        oldItems.map((it) => ({ stock_id: it.stock_id, variation: it.variation, delta: -it.qty }))
      );
    }

    const refundAmount = Math.max(0, roundMoney(Number(body.refund_amount) || 0));
    const refundMethod = String(body.refund_method || 'cash').trim() || 'cash';
    const refundDate = String(body.refund_date || '').trim() || getLocalDateString();
    const refundNote = String(body.refund_note || cancelReason || 'Payment returned on purchase cancel').trim();

    db.prepare(
      `UPDATE product_purchases
       SET status = 'cancelled',
           order_status = 'cancelled',
           cancelled_at = CURRENT_TIMESTAMP,
           cancel_reason = ?,
           refund_amount = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(cancelReason, refundAmount, id);

    if (refundAmount > 0) {
      const existingPayRows = db
        .prepare("SELECT amount FROM supplier_payments WHERE purchase_id = ? AND entry_type = 'payment'")
        .all(id) as any[];
      const priorPaid = existingPayRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

      if (priorPaid <= 0 && Boolean(body.record_prior_payment_if_unpaid)) {
        db.prepare(
          `INSERT INTO supplier_payments (
            supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
          ) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?, ?)`
        ).run(
          String(existing.supplier || 'Direct Supplier'),
          existing.po_id || null,
          id,
          String(existing.order_code || ''),
          refundAmount,
          refundMethod,
          String(existing.purchase_date || refundDate),
          'Original payment logged on cancel'
        );
      }

      db.prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, 'refund', ?, ?, ?, ?)`
      ).run(
        String(existing.supplier || 'Direct Supplier'),
        existing.po_id || null,
        id,
        String(existing.order_code || ''),
        refundAmount,
        refundMethod,
        refundDate,
        refundNote
      );
    }

    syncParentPoStatus(db, existing.po_id);

    const updated = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    const payRows = db.prepare('SELECT * FROM supplier_payments WHERE purchase_id = ?').all(id) as any[];
    res.json({
      success: true,
      purchase: {
        ...updated,
        ...computePurchasePaymentSummary(updated, payRows),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update supplier bill override for a purchase (nullable resets to default H + I)
router.put('/:id/bill', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Purchase record not found.' });

    const rawBill = req.body?.supplier_bill_amount;
    const billVal =
      rawBill === null || rawBill === undefined || rawBill === ''
        ? null
        : Math.max(0, roundMoney(Number(rawBill)));

    db.prepare('UPDATE product_purchases SET supplier_bill_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      billVal,
      id
    );

    const updated = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    const payRows = db.prepare('SELECT * FROM supplier_payments WHERE purchase_id = ?').all(id) as any[];
    res.json({
      success: true,
      ...computePurchasePaymentSummary(updated, payRows),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record a supplier payment or payment return/refund against a purchase
router.post('/:id/payments', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid purchase ID.' });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Purchase record not found.' });

    const body = req.body || {};
    const entryType = String(body.entry_type || 'payment').toLowerCase() === 'refund' ? 'refund' : 'payment';
    const amount = roundMoney(Number(body.amount) || 0);
    if (amount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than zero.' });
    }

    const paymentMethod = String(body.payment_method || 'cash').trim() || 'cash';
    const paymentDate = String(body.payment_date || '').trim() || getLocalDateString();
    const note = String(body.note || '').trim();

    db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(existing.supplier || 'Direct Supplier'),
      existing.po_id || null,
      id,
      String(existing.order_code || ''),
      entryType,
      amount,
      paymentMethod,
      paymentDate,
      note
    );

    const payRows = db
      .prepare('SELECT * FROM supplier_payments WHERE purchase_id = ? ORDER BY payment_date DESC, id DESC')
      .all(id) as any[];
    res.json({
      success: true,
      ...computePurchasePaymentSummary(existing, payRows),
      payments: payRows,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST batch payments/refunds across multiple check-marked products (works for PO or any supplier)
router.post('/payments/batch', (req, res) => {
  try {
    const body = req.body || {};
    const entryType = String(body.entry_type || 'payment').toLowerCase() === 'refund' ? 'refund' : 'payment';
    const paymentMethod = String(body.payment_method || 'cash').trim() || 'cash';
    const paymentDate = String(body.payment_date || '').trim() || getLocalDateString();
    const note = String(body.note || '').trim();
    const allocations = Array.isArray(body.allocations) ? body.allocations : [];

    const validAllocs = allocations
      .map((a: any) => ({
        purchase_id: Number(a?.purchase_id || 0),
        amount: roundMoney(Number(a?.amount) || 0),
      }))
      .filter((a: any) => a.purchase_id > 0 && a.amount > 0);

    if (validAllocs.length === 0) {
      return res.status(400).json({ error: 'Please check-mark at least one product with amount > 0.' });
    }

    const db = getDb();
    const insertStmt = db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const createdIds: number[] = [];
    for (const alloc of validAllocs) {
      const pur = db
        .prepare('SELECT po_id, order_code, supplier, product_name FROM product_purchases WHERE id = ?')
        .get(alloc.purchase_id) as any;
      if (!pur) continue;
      const info = insertStmt.run(
        String(pur.supplier || 'Direct Supplier').trim(),
        pur.po_id ? Number(pur.po_id) : null,
        alloc.purchase_id,
        String(pur.order_code || ''),
        entryType,
        alloc.amount,
        paymentMethod,
        paymentDate,
        note || `${entryType === 'refund' ? 'Refund' : 'Payment'} for ${pur.product_name}`
      );
      createdIds.push(Number(info.lastInsertRowid));
    }

    res.json({ success: true, count: createdIds.length, payment_ids: createdIds });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE a supplier payment/refund row
router.delete('/payments/:paymentId', (req, res) => {
  try {
    const paymentId = Number(req.params.paymentId);
    if (!paymentId) return res.status(400).json({ error: 'Invalid payment ID.' });

    const db = getDb();
    db.prepare('DELETE FROM supplier_payments WHERE id = ?').run(paymentId);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT po_id FROM product_purchases WHERE id = ?').get(id) as any;
    db.prepare('DELETE FROM purchase_qty_adjustments WHERE purchase_id = ?').run(id);
    db.prepare('DELETE FROM supplier_payments WHERE purchase_id = ?').run(id);
    db.prepare('DELETE FROM product_purchases WHERE id = ?').run(id);
    if (existing?.po_id) {
      const rem = db.prepare('SELECT COUNT(*) AS cnt FROM product_purchases WHERE po_id = ?').get(existing.po_id) as any;
      if (Number(rem?.cnt || 0) === 0) {
        db.prepare('DELETE FROM purchase_orders WHERE id = ?').run(existing.po_id);
      } else {
        syncParentPoStatus(db, existing.po_id);
      }
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
