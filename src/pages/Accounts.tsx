import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, CourierLogo, EmptyState, Field, KeyValue, Modal, PageHeader, SegmentedControl, Skeleton, StatusBadge,
  TableSkeleton, Tabs, cx,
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
  const [orderLedgerTab, setOrderLedgerTab] = useState<'returned' | 'delivered'>('returned');
  const [pnl, setPnl] = useState<any>({
    total_orders: 0,
    delivered_count: 0,
    returned_count: 0,
    gross_sales: 0,
    total_cogs: 0,
    delivered_courier_fees: 0,
    delivered_cod_commission: 0,
    total_courier_fees: 0,
    total_cod_commission: 0,
    total_packaging_cost: 0,
    customer_return_fee_collected: 0,
    return_courier_net_loss: 0,
    return_loss_total: 0,
    operating_expense_total: 0,
    net_profit: 0,
  });
  const [feeDefaults, setFeeDefaults] = useState({
    steadfast_delivery_fee: 115,
    pathao_delivery_fee: 110,
    pathao_return_fee: 60,
    steadfast_return_fee: 0,
    cod_commission_pct: 1,
    packaging_cost: 0,
  });
  const [defaultPackagingCost, setDefaultPackagingCost] = useState(0);
  const [returnedOrders, setReturnedOrders] = useState<any[]>([]);
  const [deliveredOrders, setDeliveredOrders] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<OperatingExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [showExpenseModal, setShowExpenseModal] = useState(false);

  const [expCategory, setExpCategory] = useState('Packaging');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => getLocalDateString());
  const [saving, setSaving] = useState(false);

  // Quick-edit courier & loss modal for any order (including old manual orders)
  const [editingOrder, setEditingOrder] = useState<any | null>(null);
  const [editKind, setEditKind] = useState<'returned' | 'delivered'>('returned');
  const [editProvider, setEditProvider] = useState<'steadfast' | 'pathao' | 'manual'>('steadfast');
  const [editDeliveryFee, setEditDeliveryFee] = useState('115');
  const [editReturnFee, setEditReturnFee] = useState('0');
  const [editCodManual, setEditCodManual] = useState(false);
  const [editCodCommission, setEditCodCommission] = useState('0');
  const [editCustomerPaidFee, setEditCustomerPaidFee] = useState('0');
  const [editPackaging, setEditPackaging] = useState('0');
  const [editOtherCost, setEditOtherCost] = useState('0');
  const [savingOrderCost, setSavingOrderCost] = useState(false);

  const { confirm, toast } = useFeedback();

  const loadPnl = (targetPeriod = period) => {
    setLoading(true);
    fetch(`/api/accounts/pnl?period=${targetPeriod}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.summary) setPnl(d.summary);
        if (d.default_packaging_cost !== undefined) setDefaultPackagingCost(d.default_packaging_cost);
        if (d.fee_defaults) setFeeDefaults(d.fee_defaults);
        setReturnedOrders(d.returned_orders || []);
        setDeliveredOrders(d.delivered_orders || []);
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

  const openOrderCostEditor = (orderRow: any, kind: 'returned' | 'delivered') => {
    const prov = String(orderRow.provider || '').toLowerCase();
    setEditingOrder(orderRow);
    setEditKind(kind);
    setEditProvider(prov === 'pathao' ? 'pathao' : prov === 'steadfast' ? 'steadfast' : 'manual');
    setEditDeliveryFee(String(orderRow.delivery_fee ?? 0));
    setEditReturnFee(String(orderRow.return_fee ?? 0));
    setEditCodManual(Boolean(orderRow.cod_commission_manual));
    setEditCodCommission(String(orderRow.cod_commission ?? 0));
    setEditCustomerPaidFee(String(orderRow.customer_paid_delivery_fee ?? 0));
    setEditPackaging(String(orderRow.packaging_cost ?? 0));
    setEditOtherCost(String(orderRow.other_cost ?? 0));
  };

  const computeEditPathaoReturn = (fee: number) => {
    if (fee <= 0) return feeDefaults.pathao_return_fee;
    const half = Math.round(fee * 0.5 * 100) / 100;
    return fee < 110 ? half : Math.max(feeDefaults.pathao_return_fee, half);
  };

  const handleEditDeliveryFeeChange = (val: string) => {
    setEditDeliveryFee(val);
    if (editProvider === 'pathao' && editKind === 'returned') {
      setEditReturnFee(String(computeEditPathaoReturn(Math.max(0, Number(val) || 0))));
    }
  };

  const handleEditProviderSwitch = (nextProv: 'steadfast' | 'pathao' | 'manual') => {
    setEditProvider(nextProv);
    setEditCodManual(false);
    if (nextProv === 'pathao') {
      const fee = feeDefaults.pathao_delivery_fee;
      setEditDeliveryFee(String(fee));
      setEditReturnFee(String(editKind === 'returned' ? computeEditPathaoReturn(fee) : 0));
    } else if (nextProv === 'steadfast') {
      setEditDeliveryFee(String(feeDefaults.steadfast_delivery_fee));
      setEditReturnFee(String(editKind === 'returned' ? feeDefaults.steadfast_return_fee : 0));
    } else {
      setEditDeliveryFee('0');
      setEditReturnFee('0');
    }
  };

  const editDeliveryNum = Math.max(0, Number(editDeliveryFee) || 0);
  const editReturnNum = Math.max(0, Number(editReturnFee) || 0);
  const editCustomerPaidNum = Math.max(0, Number(editCustomerPaidFee) || 0);
  const editPackagingNum = Math.max(0, Number(editPackaging) || 0);
  const editOtherNum = Math.max(0, Number(editOtherCost) || 0);
  const editGrandTotal = Math.max(0, Number(editingOrder?.grand_total) || 0);
  const editRate = (Number(feeDefaults.cod_commission_pct) || 1) / 100;
  const editAutoCod = (() => {
    if (editProvider === 'manual' || editRate <= 0) return 0;
    const collected = editKind === 'returned' ? editCustomerPaidNum : editGrandTotal;
    if (collected <= 0) return 0;
    if (editProvider === 'pathao') {
      return Math.round(collected * editRate * 100) / 100;
    }
    return Math.round(Math.max(0, collected - editDeliveryNum) * editRate * 100) / 100;
  })();
  const editEffectiveCod = editCodManual ? Math.max(0, Number(editCodCommission) || 0) : editAutoCod;
  const editTotalCourier = Math.round((editDeliveryNum + editReturnNum + editEffectiveCod) * 100) / 100;
  const editCourierNetLoss = Math.round((editTotalCourier - editCustomerPaidNum) * 100) / 100;
  const editTotalReturnLoss = Math.round((editCourierNetLoss + editPackagingNum + editOtherNum) * 100) / 100;
  const editNetPayout = Math.round((editGrandTotal - editTotalCourier) * 100) / 100;
  const editNetProfit = Math.round((editNetPayout - (Number(editingOrder?.cogs) || 0) - editPackagingNum - editOtherNum) * 100) / 100;

  const handleSaveOrderCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setSavingOrderCost(true);
    try {
      const res = await fetch(`/api/orders/${editingOrder.id}/expenses`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courier_provider: editProvider,
          delivery_fee: editDeliveryNum,
          return_fee: editReturnNum,
          cod_commission: editEffectiveCod,
          cod_commission_manual: editCodManual,
          customer_paid_delivery_fee: editKind === 'returned' ? editCustomerPaidNum : 0,
          packaging_cost: editPackagingNum,
          other_cost: editOtherNum,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save order costs');
      toast(`Order #${editingOrder.code} courier & loss costs updated.`);
      setEditingOrder(null);
      loadPnl(period);
    } catch (err: any) {
      toast(err.message || 'Failed to save order costs', 'error');
    } finally {
      setSavingOrderCost(false);
    }
  };

  // Matches the server's rolling windows (last 7 / 30 days), not calendar weeks or months.
  const periodLabel = { daily: 'Today', weekly: 'Last 7 days', monthly: 'Last 30 days', all: 'All time' }[period];

  const statementRows = [
    { label: 'Delivered gross sales', sub: `${pnl.delivered_count} orders`, value: pnl.gross_sales, sign: '+' },
    { label: 'Product cost (COGS)', value: pnl.total_cogs, sign: '−' },
    { label: 'Courier delivery fees (delivered)', value: pnl.delivered_courier_fees ?? 0, sign: '−' },
    { label: `Courier COD commission (${feeDefaults.cod_commission_pct}%)`, sub: 'delivered orders', value: pnl.delivered_cod_commission ?? 0, sign: '−' },
    {
      label: 'Return net courier loss',
      sub:
        pnl.customer_return_fee_collected > 0
          ? `after ${formatBDT(pnl.customer_return_fee_collected)} customer paid`
          : `${pnl.returned_count} returns`,
      value: pnl.return_courier_net_loss ?? 0,
      sign: '−',
    },
    { label: 'Order packaging', sub: `default ৳${defaultPackagingCost}/order`, value: pnl.total_packaging_cost, sign: '−' },
    { label: 'Operating expenses', value: pnl.operating_expense_total, sign: '−' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts & P&L"
        description="Delivered sales minus COGS, Pathao/Steadfast delivery & 1% COD commission, net return losses, packaging and operating expenses."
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
                {Array.from({ length: 7 }).map((_, i) => (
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
                  <p className="text-[13px] font-semibold text-on-surface">Total actual return loss</p>
                  <p className="text-xs text-on-surface-variant">
                    {pnl.returned_count} returns · Courier net loss + packaging
                  </p>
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

      {/* ---------- Order-level Return Loss & Delivered Profit Ledger ---------- */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant px-4 pt-3">
          <Tabs
            value={orderLedgerTab}
            onChange={setOrderLedgerTab}
            tabs={[
              { key: 'returned', label: 'Returned & uncollected loss', icon: 'assignment_return', count: returnedOrders.length },
              { key: 'delivered', label: 'Delivered profit & payout', icon: 'check_circle', count: deliveredOrders.length },
            ] as const}
          />
          <span className="pb-2 text-xs text-on-surface-variant">
            Click <span className="font-semibold text-on-surface">Edit</span> on any order (including old orders) to adjust courier fee, 1% COD, customer-paid fee & packaging.
          </span>
        </div>

        {orderLedgerTab === 'returned' ? (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="ui-table min-w-[920px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Courier</th>
                  <th>Status</th>
                  <th className="num">Courier + Ret + 1%</th>
                  <th className="num">Customer paid</th>
                  <th className="num">Packaging</th>
                  <th className="num">Actual loss</th>
                  <th className="text-right">Edit</th>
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
                      <span className="inline-flex items-center gap-1.5 capitalize">
                        <CourierLogo provider={o.provider} size={15} />
                        <span>{o.provider}</span>
                      </span>
                    </td>
                    <td><StatusBadge status={o.status} /></td>
                    <td className="num">
                      <div className="font-medium">{formatBDT(o.courier_fee)}</div>
                      <div className="text-[11px] text-on-surface-muted">
                        {formatBDT(o.delivery_fee)}
                        {o.return_fee > 0 ? ` + ${formatBDT(o.return_fee)} ret` : ''}
                        {o.cod_commission > 0 ? ` + ${formatBDT(o.cod_commission)} 1%` : ''}
                      </div>
                    </td>
                    <td className="num text-success font-medium">
                      {o.customer_paid_delivery_fee > 0 ? `− ${formatBDT(o.customer_paid_delivery_fee)}` : '৳0'}
                    </td>
                    <td className="num">{formatBDT(o.packaging_cost)}</td>
                    <td className="num font-semibold text-error">{formatBDT(o.total_loss)}</td>
                    <td className="text-right">
                      <Button variant="ghost" size="sm" iconLeft="edit_note" onClick={() => openOrderCostEditor(o, 'returned')}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && returnedOrders.length === 0 && (
              <EmptyState icon="check_circle" title="No returns in this period" description="Returned or cancelled orders and their courier loss will show here." />
            )}
          </div>
        ) : (
          <div className="custom-scrollbar overflow-x-auto">
            <table className="ui-table min-w-[960px]">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Courier</th>
                  <th className="num">COD Total</th>
                  <th className="num">Delivery + 1%</th>
                  <th className="num">Net Payout</th>
                  <th className="num">COGS + Pkg</th>
                  <th className="num">Net Profit</th>
                  <th className="text-right">Edit</th>
                </tr>
              </thead>
              <tbody>
                {deliveredOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="ui-kbd-id font-medium text-primary">{o.code}</td>
                    <td>
                      <div className="font-medium">{o.customer_name}</div>
                      <div className="text-xs tabular-nums text-on-surface-variant">{o.customer_phone}</div>
                    </td>
                    <td className="text-on-surface-variant">
                      <span className="inline-flex items-center gap-1.5 capitalize">
                        <CourierLogo provider={o.provider} size={15} />
                        <span>{o.provider}</span>
                      </span>
                    </td>
                    <td className="num font-medium">{formatBDT(o.grand_total)}</td>
                    <td className="num">
                      <div className="text-error">− {formatBDT(o.delivery_fee + o.cod_commission)}</div>
                      <div className="text-[11px] text-on-surface-muted">
                        {formatBDT(o.delivery_fee)} + {formatBDT(o.cod_commission)} (1%)
                      </div>
                    </td>
                    <td className="num font-semibold text-on-surface">{formatBDT(o.net_payout)}</td>
                    <td className="num text-on-surface-variant">
                      {formatBDT(o.cogs + o.packaging_cost + o.other_cost)}
                    </td>
                    <td className={cx('num font-semibold', o.net_profit >= 0 ? 'text-success' : 'text-error')}>
                      {formatBDT(o.net_profit)}
                    </td>
                    <td className="text-right">
                      <Button variant="ghost" size="sm" iconLeft="edit_note" onClick={() => openOrderCostEditor(o, 'delivered')}>
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && deliveredOrders.length === 0 && (
              <EmptyState icon="inventory_2" title="No delivered orders in this period" description="Delivered orders with Net Payout and Net Profit breakdown will show here." />
            )}
          </div>
        )}
      </Card>

      {/* ---------- Edit Order Courier & Loss Modal ---------- */}
      <Modal
        open={!!editingOrder}
        onClose={() => setEditingOrder(null)}
        as="form"
        onSubmit={handleSaveOrderCost}
        size="md"
        title={
          <span>
            Courier & loss setup · <span className="ui-kbd-id text-primary">{editingOrder?.code}</span>
          </span>
        }
        description={
          editingOrder
            ? `${editingOrder.customer_name} · Order COD ${formatBDT(editingOrder.grand_total)}`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingOrder(null)}>Cancel</Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={savingOrderCost} loadingText="Saving…">
              Save order costs
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-on-surface-variant">Courier provider</label>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-surface-container p-1">
              {(['steadfast', 'pathao', 'manual'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => handleEditProviderSwitch(prov)}
                  className={cx(
                    'rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors',
                    editProvider === prov
                      ? 'bg-surface text-on-surface shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface'
                  )}
                >
                  {prov}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MoneyField
              id="ac-del"
              label="Courier delivery charge"
              labelAction={
                editProvider === 'steadfast' && editDeliveryNum !== feeDefaults.steadfast_delivery_fee ? (
                  <button
                    type="button"
                    onClick={() => handleEditDeliveryFeeChange(String(feeDefaults.steadfast_delivery_fee))}
                    className="text-[11px] font-semibold text-primary hover:underline"
                  >
                    ৳{feeDefaults.steadfast_delivery_fee}
                  </button>
                ) : null
              }
              value={editDeliveryFee}
              onChange={handleEditDeliveryFeeChange}
            />
            <MoneyField id="ac-ret" label="Return charge" value={editReturnFee} onChange={setEditReturnFee} />
            <MoneyField
              id="ac-cod"
              label={`COD 1% ${editCodManual ? '(manual)' : '(auto)'}`}
              labelAction={
                editCodManual ? (
                  <button type="button" onClick={() => setEditCodManual(false)} className="text-[11px] font-semibold text-primary hover:underline">
                    Auto
                  </button>
                ) : null
              }
              value={editCodManual ? editCodCommission : String(editAutoCod)}
              onChange={(v) => {
                setEditCodManual(true);
                setEditCodCommission(v);
              }}
            />
            <MoneyField id="ac-pkg" label="Packaging cost" value={editPackaging} onChange={setEditPackaging} />
            {editKind === 'returned' && (
              <MoneyField
                id="ac-cust"
                label="Customer paid delivery fee"
                value={editCustomerPaidFee}
                onChange={setEditCustomerPaidFee}
              />
            )}
            <MoneyField id="ac-oth" label="Other cost" value={editOtherCost} onChange={setEditOtherCost} />
          </div>

          <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3.5">
            {editKind === 'returned' ? (
              <div className="space-y-1.5">
                <KeyValue label="Courier + return + 1% COD">
                  <span className="tabular-nums text-error">{formatBDT(editTotalCourier)}</span>
                </KeyValue>
                <KeyValue label="Customer paid delivery fee">
                  <span className="tabular-nums text-success">− {formatBDT(editCustomerPaidNum)}</span>
                </KeyValue>
                <KeyValue label="Courier net loss">
                  <span className="font-semibold tabular-nums text-error">{formatBDT(editCourierNetLoss)}</span>
                </KeyValue>
                <KeyValue label="Packaging & other">
                  <span className="tabular-nums text-error">+ {formatBDT(editPackagingNum + editOtherNum)}</span>
                </KeyValue>
                <div className="mt-2 flex items-baseline justify-between border-t border-outline-variant pt-2">
                  <span className="text-xs font-semibold text-error">Total actual return loss</span>
                  <span className="text-base font-bold tabular-nums text-error">{formatBDT(editTotalReturnLoss)}</span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <KeyValue label="Order COD total">
                  <span className="tabular-nums">{formatBDT(editGrandTotal)}</span>
                </KeyValue>
                <KeyValue label={`Courier deduction (${editProvider})`}>
                  <span className="tabular-nums text-error">− {formatBDT(editTotalCourier)}</span>
                </KeyValue>
                <KeyValue label="Net courier payout">
                  <span className="font-semibold tabular-nums text-success">{formatBDT(editNetPayout)}</span>
                </KeyValue>
                <KeyValue label="COGS + packaging + other">
                  <span className="tabular-nums text-error">− {formatBDT((Number(editingOrder?.cogs) || 0) + editPackagingNum + editOtherNum)}</span>
                </KeyValue>
                <div className="mt-2 flex items-baseline justify-between border-t border-outline-variant pt-2">
                  <span className="text-xs font-semibold text-on-surface">Order net profit</span>
                  <span className={cx('text-base font-bold tabular-nums', editNetProfit >= 0 ? 'text-success' : 'text-error')}>
                    {formatBDT(editNetProfit)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </Modal>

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
