import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { getLocalDateString, parseLocalDateInput, parseShippingJson } from '../utils/orderParsers.js';

const router = express.Router();

function isWithinPeriod(dateVal: any, period: string, start?: string, end?: string): boolean {
  if (!dateVal || period === 'all') return true;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return true;
  const now = new Date();

  if (period === 'custom') {
    if (start && d < parseLocalDateInput(start, false)) return false;
    if (end && d > parseLocalDateInput(end, true)) return false;
    return true;
  }

  if (period === 'daily') {
    return d.toDateString() === now.toDateString();
  }
  const days = period === 'weekly' ? 7 : 30;
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - days);
  return d >= cutoff;
}

// GET Profit & Loss Statement + Courier/Packaging Return Losses
router.get('/pnl', async (req, res) => {
  try {
    const period = String(req.query.period || 'monthly');
    const start = req.query.start ? String(req.query.start) : undefined;
    const end = req.query.end ? String(req.query.end) : undefined;

    const db = getDb();
    const def = db.prepare("SELECT default_packaging_cost FROM courier_configs WHERE provider = 'defaults'").get() as any;
    const defaultPkg = Number(def?.default_packaging_cost ?? 0);

    const orderExpenseRows = db.prepare('SELECT * FROM order_expenses').all() as any[];
    const expenseByOrderId = new Map<string, any>(orderExpenseRows.map((r) => [String(r.order_id), r]));

    // Latest active purchase unit cost fallback from SQLite product_purchases
    const purchaseRows = db
      .prepare(
        "SELECT product_id, unit_cost FROM product_purchases WHERE COALESCE(status, 'active') != 'cancelled' AND COALESCE(order_status, 'received') != 'cancelled' ORDER BY purchase_date DESC, id DESC"
      )
      .all() as any[];
    const latestPurchaseCost = new Map<number, number>();
    for (const p of purchaseRows) {
      if (!latestPurchaseCost.has(p.product_id) && Number(p.unit_cost) > 0) {
        latestPurchaseCost.set(p.product_id, Number(p.unit_cost));
      }
    }

    const [orders]: any = await pool.query(
      'SELECT id, code, shipping_address, shipping_method, delivery_status, pathao_status, steadfast_status, pathao_delivery_fee, grand_total, created_at FROM `orders` ORDER BY created_at DESC'
    );

    const [detailRows]: any = await pool.query(
      `SELECT od.order_id, od.product_id, od.quantity, p.purchase_price
       FROM \`order_details\` od
       LEFT JOIN \`products\` p ON p.id = od.product_id`
    );

    const cogsByOrderId = new Map<number, number>();
    for (const d of detailRows) {
      const unitPurchase =
        Number(d.purchase_price) > 0 ? Number(d.purchase_price) : latestPurchaseCost.get(d.product_id) || 0;
      const lineCogs = unitPurchase * (Number(d.quantity) || 0);
      cogsByOrderId.set(d.order_id, (cogsByOrderId.get(d.order_id) || 0) + lineCogs);
    }

    const filteredOrders = orders.filter((o: any) => isWithinPeriod(o.created_at, period, start, end));

    let grossSales = 0;
    let deliveredCount = 0;
    let totalCogs = 0;
    let totalCourierFees = 0;
    let totalPackagingCost = 0;
    let returnLossTotal = 0;
    const returnedOrders: any[] = [];

    for (const o of filteredOrders) {
      const ds = String(o.delivery_status || '').toLowerCase();
      const ps = String(o.pathao_status || '').toLowerCase();
      const ss = String(o.steadfast_status || '').toLowerCase();

      const isDelivered = ds === 'delivered' || ps === 'delivered' || ss === 'delivered';
      const isReturnedOrCancelled =
        ['cancel', 'cancelled'].includes(ds) ||
        ['return', 'returned', 'paid return'].includes(ps) ||
        ['return', 'returned', 'cancelled'].includes(ss);

      const savedExp = expenseByOrderId.get(String(o.id));
      const courierFee = savedExp
        ? Number(savedExp.delivery_fee) + Number(savedExp.return_fee) + Number(savedExp.other_cost)
        : Number(o.pathao_delivery_fee) || 0;
      const pkgCost = savedExp
        ? Number(savedExp.packaging_cost)
        : ds !== 'pending'
          ? defaultPkg
          : 0;

      totalCourierFees += courierFee;
      totalPackagingCost += pkgCost;

      if (isDelivered) {
        deliveredCount += 1;
        grossSales += Number(o.grand_total) || 0;
        totalCogs += cogsByOrderId.get(o.id) || 0;
      }

      if (isReturnedOrCancelled) {
        const loss = courierFee + pkgCost;
        returnLossTotal += loss;
        const info = parseShippingJson(o.shipping_address);
        returnedOrders.push({
          id: o.id,
          code: o.code,
          customer_name: info.name || 'Unknown',
          customer_phone: info.phone || 'Unknown',
          provider: o.shipping_method || (o.pathao_status ? 'pathao' : o.steadfast_status ? 'steadfast' : 'manual'),
          status: o.pathao_status || o.steadfast_status || o.delivery_status,
          courier_fee: courierFee,
          packaging_cost: pkgCost,
          total_loss: loss,
        });
      }
    }

    const allOperatingExpenses = db
      .prepare('SELECT * FROM operating_expenses ORDER BY expense_date DESC, id DESC')
      .all() as any[];
    const filteredOperating = allOperatingExpenses.filter((e) => isWithinPeriod(e.expense_date, period, start, end));
    const operatingExpenseTotal = filteredOperating.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const netProfit = grossSales - totalCogs - totalCourierFees - totalPackagingCost - operatingExpenseTotal;

    res.json({
      success: true,
      period,
      default_packaging_cost: defaultPkg,
      summary: {
        total_orders: filteredOrders.length,
        delivered_count: deliveredCount,
        returned_count: returnedOrders.length,
        gross_sales: grossSales,
        total_cogs: totalCogs,
        total_courier_fees: totalCourierFees,
        total_packaging_cost: totalPackagingCost,
        return_loss_total: returnLossTotal,
        operating_expense_total: operatingExpenseTotal,
        net_profit: netProfit,
      },
      returned_orders: returnedOrders.slice(0, 50),
      operating_expenses: filteredOperating,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Operating Expenses CRUD (SQLite)
router.get('/expenses', (req, res) => {
  try {
    const db = getDb();
    const expenses = db.prepare('SELECT * FROM operating_expenses ORDER BY expense_date DESC, id DESC').all();
    res.json({ success: true, expenses });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/expenses', (req, res) => {
  try {
    const { expense_date, category, description, amount } = req.body;
    if (!description || !amount) {
      return res.status(400).json({ error: 'Description and amount are required.' });
    }
    const db = getDb();
    const info = db
      .prepare('INSERT INTO operating_expenses (expense_date, category, description, amount) VALUES (?, ?, ?, ?)')
      .run(
        expense_date || getLocalDateString(),
        String(category || 'Other'),
        String(description),
        Number(amount) || 0
      );
    const created = db.prepare('SELECT * FROM operating_expenses WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, expense: created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/expenses/:id', (req, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM operating_expenses WHERE id = ?').run(Number(req.params.id));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
