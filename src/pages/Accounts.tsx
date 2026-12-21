import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, CourierLogo, EmptyState, Field, Modal, PageHeader, SegmentedControl, Skeleton, StatusBadge,
  TableSkeleton, cx,
} from '../components/ui/primitives.js';
import type { BadgeTone } from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField } from '../components/ui/inputs.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';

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
  const [expDate, setExpDate] = useState(() => getLocalDateString());
  const [saving, setSaving] = useState(false);
  const { confirm } = useFeedback();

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

  const confirmDeleteExpense = async (exp: OperatingExpense) => {
    const ok = await confirm({
      title: 'Delete this expense?',
      description: `${exp.category} · ${exp.description} (${formatBDT(exp.amount)}). The P&L will be recalculated.`,
      confirmLabel: 'Delete expense',
      destructive: true,
    });
    if (ok) handleDeleteExpense(exp.id);
  };

  // Matches the server's rolling windows (last 7 / 30 days), not calendar weeks or months.
  const periodLabel = { daily: 'Today', weekly: 'Last 7 days', monthly: 'Last 30 days', all: 'All time' }[period];

  const statementRows = [
    { label: `Delivered gross sales`, sub: `${pnl.delivered_count} orders`, value: pnl.gross_sales, sign: '+' },
    { label: 'Product cost (COGS)', value: pnl.total_cogs, sign: '−' },
    { label: 'Courier delivery & return fees', value: pnl.total_courier_fees, sign: '−' },
    { label: 'Order packaging', sub: `default ৳${defaultPackagingCost}/order`, value: pnl.total_packaging_cost, sign: '−' },
    { label: 'Operating expenses', value: pnl.operating_expense_total, sign: '−' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts & P&L"
        description="Delivered sales minus product cost, courier, packaging and operating expenses."
        actions={
          <>
            <SegmentedControl
              ariaLabel="Statement period"
              value={period}
              onChange={setPeriod}
              options={[
                { key: 'daily', label: 'Today' },
                { key: 'weekly', label: '7 days' },
                { key: 'monthly', label: '30 days' },
                { key: 'all', label: 'All time' },
              ] as const}
            />
            <Button variant="primary" size="sm" iconLeft="add" onClick={() => setShowExpenseModal(true)}>
              Add expense
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* ---------- P&L statement ---------- */}
        <Card className="lg:col-span-5">
          <CardHeader title="Profit & loss statement" description={periodLabel} icon="account_balance_wallet" />
          <div className="p-5">
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex justify-between">
                    <Skeleton className="h-3.5 w-40" />
                    <Skeleton className="h-3.5 w-20" />
                  </div>
                ))}
              </div>
            ) : (
              <>
                <dl className="divide-y divide-outline-variant">
                  {statementRows.map((r) => (
                    <div key={r.label} className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]">
                      <dt className="text-on-surface-variant">
                        {r.label}
                        {r.sub && <span className="ml-1 text-on-surface-muted">· {r.sub}</span>}
                      </dt>
                      <dd className={cx('shrink-0 font-semibold tabular-nums', r.sign === '+' ? 'text-success' : 'text-on-surface')}>
                        {r.sign} {formatBDT(r.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div
                  className={cx(
                    'mt-3 flex items-baseline justify-between gap-4 rounded-xl px-4 py-3.5',
                    pnl.net_profit >= 0 ? 'bg-primary-soft' : 'bg-error/10'
                  )}
                >
                  <span className={cx('text-sm font-semibold', pnl.net_profit >= 0 ? 'text-on-primary-soft' : 'text-error')}>Net profit / (loss)</span>
                  <span className={cx('text-xl font-bold tabular-nums tracking-[-0.01em]', pnl.net_profit >= 0 ? 'text-on-surface' : 'text-error')}>
                    {formatBDT(pnl.net_profit)}
                  </span>
                </div>
              </>
            )}

            <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-error/25 px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-error/10 text-error">
                  <Icon name="assignment_return" size={16} />
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-on-surface">Return / uncollected loss</p>
                  <p className="text-xs text-on-surface-variant">{pnl.returned_count} returned or cancelled orders</p>
                </div>
              </div>
              <p className="text-base font-bold tabular-nums text-error">{formatBDT(pnl.return_loss_total)}</p>
            </div>
          </div>
        </Card>

        {/* ---------- Expense ledger ---------- */}
        <Card className="flex flex-col overflow-hidden lg:col-span-7">
          <CardHeader
            title="Operating & packaging expenses"
            description={periodLabel}
            actions={
              <span className="text-[13px] text-on-surface-variant">
                Total <span className="font-semibold tabular-nums text-on-surface">{formatBDT(pnl.operating_expense_total)}</span>
              </span>
            }
          />
          <div className="custom-scrollbar flex-1 overflow-x-auto">
            <table className="ui-table min-w-[560px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th className="num">Amount</th>
                  <th className="text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={4} cols={5} />
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id}>
                      <td className="whitespace-nowrap tabular-nums text-on-surface-variant">{exp.expense_date}</td>
                      <td><Badge tone={categoryTone(exp.category)}>{exp.category}</Badge></td>
                      <td>{exp.description}</td>
                      <td className="num font-semibold">{formatBDT(exp.amount)}</td>
                      <td className="text-right">
                        <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title="Delete expense" onClick={() => confirmDeleteExpense(exp)} className="hover:!text-error" />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {!loading && expenses.length === 0 && (
              <EmptyState
                icon="receipt_long"
                title="No expenses in this period"
                description="Record packaging, ads, salary or rent to see a true net profit."
                action={
                  <Button variant="outline" size="sm" iconLeft="add" onClick={() => setShowExpenseModal(true)}>
                    Add expense
                  </Button>
                }
              />
            )}
          </div>
        </Card>
      </div>

      {/* ---------- Returned orders ---------- */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Returned & uncollected orders"
          description="Courier and packaging cost lost on each returned or cancelled order"
          actions={<Badge tone={returnedOrders.length > 0 ? 'error' : 'neutral'}>{returnedOrders.length} orders</Badge>}
        />
        <div className="custom-scrollbar overflow-x-auto">
          <table className="ui-table min-w-[760px]">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Courier</th>
                <th>Status</th>
                <th className="num">Courier charge</th>
                <th className="num">Packaging</th>
                <th className="num">Total loss</th>
              </tr>
            </thead>
            <tbody>
              {returnedOrders.map((o) => (
                <tr key={o.id}>
                  <td className="ui-kbd-id font-medium text-primary">{o.code}</td>
                  <td>
                    <div className="font-medium">{o.customer_name}</div>
                    <div className="text-xs tabular-nums text-on-surface-variant">{o.customer_phone}</div>
                  </td>
                  <td className="text-on-surface-variant">
                    <span className="inline-flex items-center gap-1.5">
                      <CourierLogo provider={o.provider} size={15} />
                      <span>{o.provider}</span>
                    </span>
                  </td>
                  <td><StatusBadge status={o.status} /></td>
                  <td className="num">{formatBDT(o.courier_fee)}</td>
                  <td className="num">{formatBDT(o.packaging_cost)}</td>
                  <td className="num font-semibold text-error">{formatBDT(o.total_loss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && returnedOrders.length === 0 && (
            <EmptyState icon="check_circle" title="No returns in this period" description="Returned or cancelled orders and their courier loss will show here." />
          )}
        </div>
      </Card>

      <Modal
        open={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        as="form"
        onSubmit={handleAddExpense}
        size="sm"
        title="Add expense"
        description="Operating or packaging cost for the P&L."
        footer={
          <>
            <Button variant="outline" onClick={() => setShowExpenseModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={saving} loadingText="Saving…">
              Save expense
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Category" htmlFor="exp-cat">
              <select id="exp-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)} className="ui-input">
                <option value="Packaging">Packaging</option>
                <option value="Ads / Marketing">Ads / Marketing</option>
                <option value="Courier Adjustment">Courier Adjustment</option>
                <option value="Salary / Rent">Salary / Rent</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Date" htmlFor="exp-date">
              <input id="exp-date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} className="ui-input tabular-nums" />
            </Field>
          </div>
          <Field label="Description" htmlFor="exp-desc" required>
            <input id="exp-desc" type="text" required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="e.g. Courier poly & box roll" className="ui-input" />
          </Field>
          <MoneyField id="exp-amount" label="Amount" value={expAmount} onChange={setExpAmount} required min="1" />
        </div>
      </Modal>
    </div>
  );
}

/**
 * Expense categories are labels, not states. Status hues (warning, info…) would
 * imply something is wrong, so every category renders as a neutral badge.
 */
function categoryTone(_category: string): BadgeTone {
  return 'neutral';
}
