import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import { formatBDT } from '../utils/orderHelpers.js';

interface OperatingExpense {
  id: number;
  expense_date: string;
  category: string;
  description: string;
  amount: number;
}

export default function Accounts() {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'all'>('monthly');
  const [pnl, setPnl] = useState<any>({
    total_orders: 0,
    delivered_count: 0,
    returned_count: 0,
    gross_sales: 0,
    total_cogs: 0,
    total_courier_fees: 0,
    total_packaging_cost: 0,
    return_loss_total: 0,
    operating_expense_total: 0,
    net_profit: 0,
  });
  const [defaultPackagingCost, setDefaultPackagingCost] = useState(15);
  const [returnedOrders, setReturnedOrders] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<OperatingExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [showExpenseModal, setShowExpenseModal] = useState(false);

  const [expCategory, setExpCategory] = useState('Packaging');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const loadPnl = (targetPeriod = period) => {
    setLoading(true);
    fetch(`/api/accounts/pnl?period=${targetPeriod}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.summary) setPnl(d.summary);
        if (d.default_packaging_cost !== undefined) setDefaultPackagingCost(d.default_packaging_cost);
        setReturnedOrders(d.returned_orders || []);
        setExpenses(d.operating_expenses || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadPnl(period);
  }, [period]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDesc.trim() || !expAmount) return;
    setSaving(true);
    try {
      const res = await fetch('/api/accounts/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expense_date: expDate,
          category: expCategory,
          description: expDesc.trim(),
          amount: Number(expAmount) || 0,
        }),
      });
      if (res.ok) {
        setExpDesc('');
        setExpAmount('');
        setShowExpenseModal(false);
        loadPnl(period);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async (id: number) => {
    await fetch(`/api/accounts/expenses/${id}`, { method: 'DELETE' });
    loadPnl(period);
  };

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div>
          <h2 className="font-headline-lg text-headline-md md:text-headline-lg text-on-surface">
            Accounts, Courier Return Loss & P&L
          </h2>
          <p className="text-sm text-on-surface-variant">
            Daily / Weekly / Monthly profit & loss combining MySQL sales & COGS with SQLite expenses
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-sm">
          <div className="inline-flex bg-surface-container-lowest border border-outline-variant rounded-lg p-1 gap-1">
            {(
              [
                { key: 'daily', label: 'Today' },
                { key: 'weekly', label: 'Weekly' },
                { key: 'monthly', label: 'Monthly' },
                { key: 'all', label: 'All Time' },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  period === p.key ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <Button variant="primary" size="sm" iconLeft="add" onClick={() => setShowExpenseModal(true)}>
            Add Expense
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <div className="lg:col-span-5 bg-surface-container-lowest border border-outline-variant rounded-xl p-lg shadow-sm space-y-md">
          <div className="flex items-center justify-between border-b border-outline-variant pb-sm">
            <h3 className="font-headline-md font-bold text-on-surface">Profit & Loss (P&L) Statement</h3>
            <span className="text-xs font-data-mono uppercase px-2 py-0.5 rounded bg-primary/10 text-primary font-bold">
              {period}
            </span>
          </div>
          {loading ? (
            <p className="text-sm text-on-surface-variant py-lg text-center">Calculating P&L...</p>
          ) : (
            <div className="space-y-sm text-sm">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Delivered Gross Sales ({pnl.delivered_count} orders)</span>
                <span className="font-data-mono font-bold text-success">+ {formatBDT(pnl.gross_sales)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Product Cost (COGS)</span>
                <span className="font-data-mono font-bold text-error">- {formatBDT(pnl.total_cogs)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Courier Delivery & Return Fees</span>
                <span className="font-data-mono font-bold text-error">- {formatBDT(pnl.total_courier_fees)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Order Packaging (Default ৳{defaultPackagingCost}/order)</span>
                <span className="font-data-mono font-bold text-error">- {formatBDT(pnl.total_packaging_cost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Operating Expenses (SQLite)</span>
                <span className="font-data-mono font-bold text-error">- {formatBDT(pnl.operating_expense_total)}</span>
              </div>
              <div className="pt-sm border-t border-outline-variant flex justify-between text-base font-bold">
                <span>Net Profit / (Loss)</span>
                <span className={`font-data-mono ${pnl.net_profit >= 0 ? 'text-primary' : 'text-error'}`}>
                  {formatBDT(pnl.net_profit)}
                </span>
              </div>
            </div>
          )}

          <div className="p-md rounded-xl bg-error/10 border border-error/30 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-error uppercase">Return / Uncollected Loss</p>
              <p className="text-xs text-on-surface-variant">{pnl.returned_count} returned/cancelled orders</p>
            </div>
            <p className="text-lg font-bold font-data-mono text-error">{formatBDT(pnl.return_loss_total)}</p>
          </div>
        </div>

        <div className="lg:col-span-7 bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="p-md border-b border-outline-variant bg-surface-container-low flex justify-between items-center">
            <h3 className="font-headline-md font-bold text-sm">Operating & Packaging Expenses (SQLite)</h3>
            <span className="text-xs font-data-mono font-bold text-error">Total: {formatBDT(pnl.operating_expense_total)}</span>
          </div>
          <div className="overflow-x-auto custom-scrollbar flex-1">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-theme-table-header border-b border-theme-table-border">
                <tr>
                  <th className="p-md font-bold">Date</th>
                  <th className="p-md font-bold">Category</th>
                  <th className="p-md font-bold">Description</th>
                  <th className="p-md font-bold text-right">Amount</th>
                  <th className="p-md text-right font-bold">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-surface-container-high">
                    <td className="p-md font-data-mono text-xs">{exp.expense_date}</td>
                    <td className="p-md">
                      <span className="px-2 py-0.5 rounded bg-surface-container-highest text-xs font-semibold">
                        {exp.category}
                      </span>
                    </td>
                    <td className="p-md">{exp.description}</td>
                    <td className="p-md text-right font-data-mono font-bold text-error">{formatBDT(exp.amount)}</td>
                    <td className="p-md text-right">
                      <Button variant="ghost" size="xs" iconOnly iconLeft="delete" onClick={() => handleDeleteExpense(exp.id)} />
                    </td>
                  </tr>
                ))}
                {expenses.length === 0 && (
                  <tr><td colSpan={5} className="p-lg text-center text-on-surface-variant">No operating expenses recorded for this period.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm overflow-hidden">
        <div className="p-md border-b border-outline-variant bg-surface-container-low flex flex-wrap justify-between items-center gap-sm">
          <div>
            <h3 className="font-headline-md font-bold text-on-surface">
              Returned & Uncollected Orders — Courier + Packaging Loss Breakdown
            </h3>
            <p className="text-xs text-on-surface-variant">
              Live reconciliation of MySQL <code className="text-primary">orders</code> & SQLite <code className="text-primary">order_expenses</code>
            </p>
          </div>
          <span className="text-xs font-data-mono font-bold text-error">{returnedOrders.length} Orders</span>
        </div>
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-theme-table-header border-b border-theme-table-border">
              <tr>
                <th className="p-md font-bold">Order ID</th>
                <th className="p-md font-bold">Customer</th>
                <th className="p-md font-bold">Courier</th>
                <th className="p-md font-bold">Status</th>
                <th className="p-md font-bold">Courier Charge</th>
                <th className="p-md font-bold">Packaging Cost</th>
                <th className="p-md font-bold text-right">Total Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {returnedOrders.map((o) => (
                <tr key={o.id} className="hover:bg-surface-container-high">
                  <td className="p-md font-data-mono font-bold text-primary">{o.code}</td>
                  <td className="p-md">
                    <div className="font-semibold">{o.customer_name}</div>
                    <div className="text-xs text-on-surface-variant font-data-mono">{o.customer_phone}</div>
                  </td>
                  <td className="p-md uppercase text-xs font-semibold">{o.provider}</td>
                  <td className="p-md">
                    <span className="px-2 py-0.5 rounded-full bg-error/15 text-error text-xs font-bold uppercase">
                      {o.status}
                    </span>
                  </td>
                  <td className="p-md font-data-mono">{formatBDT(o.courier_fee)}</td>
                  <td className="p-md font-data-mono">{formatBDT(o.packaging_cost)}</td>
                  <td className="p-md text-right font-data-mono font-bold text-error">{formatBDT(o.total_loss)}</td>
                </tr>
              ))}
              {returnedOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-lg text-center text-on-surface-variant">
                    No returned or cancelled orders found in this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {showExpenseModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setShowExpenseModal(false)} />
          <form onSubmit={handleAddExpense} className="relative w-full max-w-md bg-surface rounded-2xl border border-outline-variant shadow-2xl overflow-hidden">
            <div className="p-lg border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h3 className="font-headline-md font-bold">Add Operating / Packaging Expense</h3>
              <Button type="button" variant="ghost" size="sm" iconOnly iconLeft="close" onClick={() => setShowExpenseModal(false)} />
            </div>
            <div className="p-lg space-y-md text-sm">
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Category</label>
                <select value={expCategory} onChange={(e) => setExpCategory(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2">
                  <option value="Packaging">Packaging</option>
                  <option value="Ads / Marketing">Ads / Marketing</option>
                  <option value="Courier Adjustment">Courier Adjustment</option>
                  <option value="Salary / Rent">Salary / Rent</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Date</label>
                <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Description</label>
                <input type="text" required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="e.g. Courier poly & box roll" className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Amount (৳)</label>
                <input type="number" required min="1" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
              </div>
            </div>
            <div className="p-md bg-surface-container-low border-t border-outline-variant flex justify-end gap-sm">
              <Button type="button" variant="secondary" size="sm" onClick={() => setShowExpenseModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary" size="sm" iconLeft="save" isLoading={saving} loadingText="Saving...">Save Expense</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
