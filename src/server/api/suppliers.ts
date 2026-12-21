import express from 'express';
import { getDb } from '../sqlite.js';
import { getLocalDateString } from '../utils/orderParsers.js';
import { computeDefaultSupplierBill } from './purchases.js';

const router = express.Router();

function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

// GET all suppliers enriched with active purchase stats & payment/refund balance
router.get('/', (_req, res) => {
  try {
    const db = getDb();
    const suppliers = db
      .prepare('SELECT * FROM suppliers ORDER BY LOWER(name) ASC, id DESC')
      .all() as any[];

    const purchaseStats = db
      .prepare(
        `SELECT LOWER(TRIM(supplier)) AS sup_key,
                SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN 1 ELSE 0 END) AS purchase_count,
                SUM(CASE WHEN COALESCE(status, 'active') = 'cancelled' OR COALESCE(order_status, 'received') = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN qty ELSE 0 END), 0) AS total_qty,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN COALESCE(NULLIF(sub_total, 0), total_cost) ELSE 0 END), 0) AS total_spent,
                COALESCE(SUM(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN
                  COALESCE(
                    supplier_bill_amount,
                    CASE
                      WHEN LOWER(COALESCE(supplier_bill_mode, 'full_logistics')) = 'product_only'
                        THEN MAX(0, product_price_total - COALESCE(discount_amount, 0)) + cn_courier_cost
                      ELSE MAX(0, product_price_total - COALESCE(discount_amount, 0)) + cn_courier_cost + shipping_cost_total + bd_transport_total
                    END
                  )
                ELSE 0 END), 0) AS active_bill_total,
                MAX(CASE WHEN COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' THEN purchase_date ELSE NULL END) AS last_purchase_date
         FROM product_purchases
         WHERE TRIM(supplier) != ''
         GROUP BY LOWER(TRIM(supplier))`
      )
      .all() as any[];

    const paymentStats = db
      .prepare(
        `SELECT LOWER(TRIM(supplier_name)) AS sup_key,
                COALESCE(SUM(CASE WHEN COALESCE(entry_type, 'payment') != 'refund' THEN amount ELSE 0 END), 0) AS total_paid,
                COALESCE(SUM(CASE WHEN COALESCE(entry_type, 'payment') = 'refund' THEN amount ELSE 0 END), 0) AS total_refunded
         FROM supplier_payments
         WHERE TRIM(supplier_name) != ''
         GROUP BY LOWER(TRIM(supplier_name))`
      )
      .all() as any[];

    const statsMap = new Map<string, any>();
    for (const row of purchaseStats) {
      statsMap.set(String(row.sup_key || ''), row);
    }
    const payMap = new Map<string, any>();
    for (const row of paymentStats) {
      payMap.set(String(row.sup_key || ''), row);
    }

    const enriched = suppliers.map((s) => {
      const key = String(s.name || '').trim().toLowerCase();
      const st = statsMap.get(key);
      const pm = payMap.get(key);
      const activeBillTotal = roundMoney(Number(st?.active_bill_total || 0));
      const totalPaid = roundMoney(Number(pm?.total_paid || 0));
      const totalRefunded = roundMoney(Number(pm?.total_refunded || 0));
      const netPaid = roundMoney(totalPaid - totalRefunded);
      const balanceDue = roundMoney(activeBillTotal - netPaid);

      return {
        ...s,
        purchase_count: Number(st?.purchase_count || 0),
        cancelled_count: Number(st?.cancelled_count || 0),
        total_qty: Number(st?.total_qty || 0),
        total_spent: roundMoney(Number(st?.total_spent || 0)),
        active_bill_total: activeBillTotal,
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue,
        last_purchase_date: st?.last_purchase_date || '',
      };
    });

    res.json({ success: true, suppliers: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET supplier full ledger (purchases + payments + refunds)
router.get('/:id/ledger', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid supplier ID.' });

    const db = getDb();
    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
    if (!supplier) return res.status(404).json({ error: 'Supplier not found.' });

    const key = String(supplier.name || '').trim();
    const purchases = db
      .prepare(
        `SELECT * FROM product_purchases
         WHERE LOWER(TRIM(supplier)) = LOWER(?)
         ORDER BY purchase_date DESC, id DESC`
      )
      .all(key) as any[];

    const purchaseIds = purchases.map((p) => Number(p.id));
    let payments: any[] = [];
    if (purchaseIds.length > 0) {
      const placeholders = purchaseIds.map(() => '?').join(', ');
      payments = db
        .prepare(
          `SELECT * FROM supplier_payments
           WHERE LOWER(TRIM(supplier_name)) = LOWER(?) OR purchase_id IN (${placeholders})
           ORDER BY payment_date DESC, id DESC`
        )
        .all(key, ...purchaseIds) as any[];
    } else {
      payments = db
        .prepare(
          `SELECT * FROM supplier_payments
           WHERE LOWER(TRIM(supplier_name)) = LOWER(?)
           ORDER BY payment_date DESC, id DESC`
        )
        .all(key) as any[];
    }

    const payByPurchase = new Map<number, { paid: number; refunded: number }>();
    let totalPaid = 0;
    let totalRefunded = 0;
    for (const pm of payments) {
      const amt = Math.max(0, Number(pm.amount) || 0);
      const isRefund = String(pm.entry_type || 'payment').toLowerCase() === 'refund';
      if (isRefund) totalRefunded += amt;
      else totalPaid += amt;

      if (pm.purchase_id) {
        const pid = Number(pm.purchase_id);
        const cur = payByPurchase.get(pid) || { paid: 0, refunded: 0 };
        if (isRefund) cur.refunded += amt;
        else cur.paid += amt;
        payByPurchase.set(pid, cur);
      }
    }

    let activeBillTotal = 0;
    let activeLandedTotal = 0;
    const enrichedPurchases = purchases.map((p) => {
      const status = String(p.status || 'active').toLowerCase() === 'cancelled' ? 'cancelled' : 'active';
      const defaultBill = computeDefaultSupplierBill(p);
      const hasCustom =
        p.supplier_bill_amount !== null && p.supplier_bill_amount !== undefined && p.supplier_bill_amount !== '';
      const bill = hasCustom ? Math.max(0, roundMoney(Number(p.supplier_bill_amount))) : defaultBill;
      const pm = payByPurchase.get(Number(p.id)) || { paid: 0, refunded: 0 };
      const netPaidOnBatch = roundMoney(pm.paid - pm.refunded);

      if (status !== 'cancelled') {
        activeBillTotal += bill;
        activeLandedTotal += Number(p.sub_total || p.total_cost) || 0;
      }

      const orderStatus =
        String(p.status || 'active').toLowerCase() === 'cancelled' ||
        String(p.order_status || 'received').toLowerCase() === 'cancelled'
          ? 'cancelled'
          : String(p.order_status || 'received').toLowerCase() === 'ordered'
            ? 'ordered'
            : 'received';

      return {
        ...p,
        status,
        order_status: orderStatus,
        ordered_qty: Number(p.ordered_qty) > 0 ? Number(p.ordered_qty) : Number(p.qty) || 0,
        supplier_bill: bill,
        paid_total: roundMoney(pm.paid),
        refunded_total: roundMoney(pm.refunded),
        net_paid: netPaidOnBatch,
        due_amount: status === 'cancelled' ? 0 : Math.max(0, roundMoney(bill - netPaidOnBatch)),
        refund_due:
          status === 'cancelled'
            ? Math.max(0, netPaidOnBatch)
            : Math.max(0, roundMoney(netPaidOnBatch - bill)),
      };
    });

    totalPaid = roundMoney(totalPaid);
    totalRefunded = roundMoney(totalRefunded);
    activeBillTotal = roundMoney(activeBillTotal);
    const netPaid = roundMoney(totalPaid - totalRefunded);
    const balanceDue = roundMoney(activeBillTotal - netPaid);

    res.json({
      success: true,
      supplier,
      summary: {
        active_bill_total: activeBillTotal,
        active_landed_total: roundMoney(activeLandedTotal),
        total_paid: totalPaid,
        total_refunded: totalRefunded,
        net_paid: netPaid,
        balance_due: balanceDue,
      },
      purchases: enrichedPurchases,
      payments,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record a supplier payment or refund (purchase-specific or general supplier account)
router.post('/:id/payments', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid supplier ID.' });

    const db = getDb();
    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
    if (!supplier) return res.status(404).json({ error: 'Supplier not found.' });

    const body = req.body || {};
    const amount = roundMoney(Number(body.amount) || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Amount must be greater than zero.' });

    const entryType = String(body.entry_type || 'payment').toLowerCase() === 'refund' ? 'refund' : 'payment';
    const paymentMethod = String(body.payment_method || 'cash').trim() || 'cash';
    const paymentDate = String(body.payment_date || '').trim() || getLocalDateString();
    const note = String(body.note || '').trim();
    const purchaseId = body.purchase_id ? Number(body.purchase_id) : null;

    let orderCode = '';
    let poId: number | null = null;
    if (purchaseId) {
      const pur = db.prepare('SELECT po_id, order_code FROM product_purchases WHERE id = ?').get(purchaseId) as any;
      orderCode = String(pur?.order_code || '');
      poId = pur?.po_id ? Number(pur.po_id) : null;
    }

    const info = db
      .prepare(
        `INSERT INTO supplier_payments (
          supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(supplier.name || '').trim(),
        poId,
        purchaseId,
        orderCode,
        entryType,
        amount,
        paymentMethod,
        paymentDate,
        note
      );

    const created = db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, payment: created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record payments/refunds across multiple check-marked products for a supplier
router.post('/:id/payments/batch', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid supplier ID.' });

    const db = getDb();
    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
    if (!supplier) return res.status(404).json({ error: 'Supplier not found.' });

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

    const insertStmt = db.prepare(
      `INSERT INTO supplier_payments (
        supplier_name, po_id, purchase_id, order_code, entry_type, amount, payment_method, payment_date, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const createdIds: number[] = [];
    for (const alloc of validAllocs) {
      const pur = db.prepare('SELECT po_id, order_code, product_name FROM product_purchases WHERE id = ?').get(alloc.purchase_id) as any;
      if (!pur) continue;
      const lineNote = note || `${entryType === 'refund' ? 'Refund' : 'Payment'} for ${pur.product_name}`;
      const info = insertStmt.run(
        String(supplier.name || '').trim(),
        pur.po_id ? Number(pur.po_id) : null,
        alloc.purchase_id,
        String(pur.order_code || ''),
        entryType,
        alloc.amount,
        paymentMethod,
        paymentDate,
        lineNote
      );
      createdIds.push(Number(info.lastInsertRowid));
    }

    res.json({ success: true, count: createdIds.length, payment_ids: createdIds });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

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

// POST create a new supplier
router.post('/', (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const address = String(body.address || '').trim();
    const market = String(body.market || '').trim();
    const note = String(body.note || '').trim();

    if (!name) {
      return res.status(400).json({ error: 'Supplier name is required.' });
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(?)')
      .get(name) as any;
    if (existing) {
      return res.status(409).json({ error: `Supplier "${name}" already exists.` });
    }

    const info = db
      .prepare(
        `INSERT INTO suppliers (name, phone, email, address, market, note)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(name, phone, email, address, market, note);

    const created = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, supplier: created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update supplier details
router.put('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const address = String(body.address || '').trim();
    const market = String(body.market || '').trim();
    const note = String(body.note || '').trim();

    if (!id) return res.status(400).json({ error: 'Invalid supplier ID.' });
    if (!name) return res.status(400).json({ error: 'Supplier name is required.' });

    const db = getDb();
    const current = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
    if (!current) return res.status(404).json({ error: 'Supplier not found.' });

    const duplicate = db
      .prepare('SELECT id FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?')
      .get(name, id) as any;
    if (duplicate) {
      return res.status(409).json({ error: `Another supplier named "${name}" already exists.` });
    }

    db.prepare(
      `UPDATE suppliers
       SET name = ?, phone = ?, email = ?, address = ?, market = ?, note = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(name, phone, email, address, market, note, id);

    if (String(current.name || '').trim() !== name) {
      const prevName = String(current.name || '').trim();
      db.prepare('UPDATE product_purchases SET supplier = ? WHERE LOWER(TRIM(supplier)) = LOWER(?)').run(
        name,
        prevName
      );
      db.prepare('UPDATE supplier_payments SET supplier_name = ? WHERE LOWER(TRIM(supplier_name)) = LOWER(?)').run(
        name,
        prevName
      );
    }

    const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    res.json({ success: true, supplier: updated });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE supplier
router.delete('/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid supplier ID.' });
    const db = getDb();
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
