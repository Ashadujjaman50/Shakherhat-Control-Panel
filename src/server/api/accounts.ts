import express from 'express';
import pool from '../db.js';
import { getCourierFeeDefaults, getDb } from '../sqlite.js';
import { getLocalDateString, parseLocalDateInput, parseShippingJson } from '../utils/orderParsers.js';
import { calculateOrderFinance } from '../utils/courierFinance.js';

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
    const feeDefaults = getCourierFeeDefaults(db);
    const defaultPkg = feeDefaults.packaging_cost;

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
      'SELECT id, code, shipping_address, shipping_method, delivery_status, pathao_consignment_id, steadfast_consignment_id, pathao_status, steadfast_status, pathao_delivery_fee, grand_total, created_at FROM `orders` ORDER BY id DESC'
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
    let deliveredCourierFees = 0;
    let deliveredCodCommission = 0;
    let totalCourierFees = 0;
    let totalCodCommission = 0;
    let totalPackagingCost = 0;
    let totalCustomerReturnFeeCollected = 0;
    let returnCourierNetLoss = 0;
    let returnLossTotal = 0;
    const returnedOrders: any[] = [];
    const deliveredOrders: any[] = [];

    for (const o of filteredOrders) {
      const savedExp = expenseByOrderId.get(String(o.id));
      const orderCogs = cogsByOrderId.get(o.id) || 0;
      const fin = calculateOrderFinance({
        order: o,
        savedExp,
        defaults: feeDefaults,
        cogs: orderCogs,
      });

      const info = parseShippingJson(o.shipping_address);

      if (fin.outcome === 'delivered') {
        deliveredCount += 1;
        grossSales += fin.grand_total;
        totalCogs += fin.cogs;
        deliveredCourierFees += fin.delivery_fee + fin.return_fee + fin.other_cost;
        deliveredCodCommission += fin.cod_commission;
        totalCourierFees += fin.delivery_fee + fin.return_fee + fin.other_cost;
        totalCodCommission += fin.cod_commission;
        totalPackagingCost += fin.packaging_cost;

        deliveredOrders.push({
          id: o.id,
          code: o.code,
          customer_name: info.name || 'Unknown',
          customer_phone: info.phone || 'Unknown',
          provider: fin.provider,
          status: o.pathao_status || o.steadfast_status || o.delivery_status,
          grand_total: fin.grand_total,
          delivery_fee: fin.delivery_fee,
          cod_commission: fin.cod_commission,
          cod_commission_manual: fin.cod_commission_manual,
          net_payout: fin.net_payout,
          cogs: fin.cogs,
          packaging_cost: fin.packaging_cost,
          other_cost: fin.other_cost,
          net_profit: fin.net_profit,
          is_manual_saved: fin.is_manual_saved,
        });
      } else if (fin.outcome === 'returned') {
        totalCourierFees += fin.courier_net_loss + fin.other_cost;
        totalCodCommission += fin.cod_commission;
        totalPackagingCost += fin.packaging_cost;
        totalCustomerReturnFeeCollected += fin.customer_paid_delivery_fee;
        returnCourierNetLoss += fin.courier_net_loss;
        returnLossTotal += fin.total_return_loss;

        returnedOrders.push({
          id: o.id,
          code: o.code,
          customer_name: info.name || 'Unknown',
          customer_phone: info.phone || 'Unknown',
          provider: fin.provider,
          status: o.pathao_status || o.steadfast_status || o.delivery_status,
          grand_total: fin.grand_total,
          delivery_fee: fin.delivery_fee,
          return_fee: fin.return_fee,
          cod_commission: fin.cod_commission,
          cod_commission_manual: fin.cod_commission_manual,
          courier_fee: fin.total_courier_charge,
          customer_paid_delivery_fee: fin.customer_paid_delivery_fee,
          courier_net_loss: fin.courier_net_loss,
          packaging_cost: fin.packaging_cost,
          other_cost: fin.other_cost,
          total_loss: fin.total_return_loss,
          is_manual_saved: fin.is_manual_saved,
        });
      }
    }

    const allOperatingExpenses = db
      .prepare('SELECT * FROM operating_expenses ORDER BY expense_date DESC, id DESC')
      .all() as any[];
    const filteredOperating = allOperatingExpenses.filter((e) => isWithinPeriod(e.expense_date, period, start, end));
    const operatingExpenseTotal = filteredOperating.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const netProfit =
      Math.round(
        (grossSales -
          totalCogs -
          deliveredCourierFees -
          deliveredCodCommission -
          returnCourierNetLoss -
          totalPackagingCost -
          operatingExpenseTotal) *
          100
      ) / 100;

    res.json({
      success: true,
      period,
      default_packaging_cost: defaultPkg,
      fee_defaults: feeDefaults,
      summary: {
        total_orders: filteredOrders.length,
        delivered_count: deliveredCount,
        returned_count: returnedOrders.length,
        gross_sales: Math.round(grossSales * 100) / 100,
        total_cogs: Math.round(totalCogs * 100) / 100,
        delivered_courier_fees: Math.round(deliveredCourierFees * 100) / 100,
        delivered_cod_commission: Math.round(deliveredCodCommission * 100) / 100,
        total_courier_fees: Math.round(totalCourierFees * 100) / 100,
        total_cod_commission: Math.round(totalCodCommission * 100) / 100,
        total_packaging_cost: Math.round(totalPackagingCost * 100) / 100,
        customer_return_fee_collected: Math.round(totalCustomerReturnFeeCollected * 100) / 100,
        return_courier_net_loss: Math.round(returnCourierNetLoss * 100) / 100,
        return_loss_total: Math.round(returnLossTotal * 100) / 100,
        operating_expense_total: Math.round(operatingExpenseTotal * 100) / 100,
        net_profit: netProfit,
      },
      delivered_orders: deliveredOrders.slice(0, 100),
      returned_orders: returnedOrders.slice(0, 100),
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
