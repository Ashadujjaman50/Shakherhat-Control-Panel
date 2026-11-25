import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import { Card, CardHeader, PageHeader, SegmentedControl, StatCard, Skeleton, cx } from '../components/ui/primitives.js';
import { formatBDT, getOrderCourierInfo } from '../utils/orderHelpers.js';

type SummaryRange = 'today' | '7days' | '30days' | 'all';
type ChartRange = '7days' | '30days' | 'year';

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: '7days', label: '7 days' },
  { key: '30days', label: '30 days' },
  { key: 'all', label: 'All time' },
] as const;

const CHART_OPTIONS = [
  { key: '7days', label: '7D' },
  { key: '30days', label: '30D' },
  { key: 'year', label: '12M' },
] as const;

function niceCeil(value: number) {
  if (value <= 4) return 4;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const n = value / pow;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return Math.ceil((nice * pow) / 4) * 4;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [chartFilter, setChartFilter] = useState<ChartRange>('7days');
  const [summaryRange, setSummaryRange] = useState<SummaryRange>('30days');
  const [pnlSummary, setPnlSummary] = useState<any | null>(null);
  const [pnlLoading, setPnlLoading] = useState(true);
  const [hoverBar, setHoverBar] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/orders')
      .then((res) => res.json())
      .then((data) => setOrders(data.data || []))
      .catch((err) => console.error('Failed to fetch orders:', err))
      .finally(() => setOrdersLoading(false));
  }, []);

  useEffect(() => {
    const periodMap = { today: 'daily', '7days': 'weekly', '30days': 'monthly', all: 'all' } as const;
    setPnlLoading(true);
    fetch(`/api/accounts/pnl?period=${periodMap[summaryRange]}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.summary) setPnlSummary(data.summary);
      })
      .catch(() => {})
      .finally(() => setPnlLoading(false));
  }, [summaryRange]);

  const rangeFilteredOrders = orders.filter((o) => {
    if (summaryRange === 'all' || !o.created_at) return true;
    const created = new Date(o.created_at);
    const now = new Date();
    if (summaryRange === 'today') return created.toDateString() === now.toDateString();
    const days = summaryRange === '7days' ? 7 : 30;
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - days);
    return created >= cutoff;
  });

  const getTodayOrdersCount = () => {
    const today = new Date().toDateString();
    return orders.filter((o) => o.created_at && new Date(o.created_at).toDateString() === today).length;
  };

  const countByDeliveryStatus = (statusList: string[]) =>
    rangeFilteredOrders.filter((o) => statusList.includes(o.delivery_status?.toLowerCase())).length;

  const countByPathaoStatus = (statusList: string[]) =>
    rangeFilteredOrders.filter((o) => statusList.includes(o.pathao_status?.toLowerCase())).length;

  const deliveredOrders = rangeFilteredOrders.filter(
    (o) => o.delivery_status?.toLowerCase() === 'delivered' || o.pathao_status?.toLowerCase() === 'delivered'
  );
  const cancelledOrReturnedOrders = rangeFilteredOrders.filter(
    (o) =>
      ['cancel', 'cancelled'].includes(o.delivery_status?.toLowerCase()) ||
      ['return', 'returned', 'paid return'].includes(o.pathao_status?.toLowerCase()) ||
      ['return', 'returned', 'cancelled'].includes(o.steadfast_status?.toLowerCase())
  );

  const grossRevenue = pnlSummary ? pnlSummary.gross_sales : deliveredOrders.reduce((sum, o) => sum + (Number(o.grand_total) || 0), 0);
  const totalCourierFees = pnlSummary
    ? pnlSummary.total_courier_fees
    : rangeFilteredOrders.reduce((sum, o) => sum + (Number(o.pathao_delivery_fee) || 0) + (Number(o.redx_charge) || 0), 0);
  const returnLoss = pnlSummary
    ? pnlSummary.return_loss_total
    : cancelledOrReturnedOrders.reduce((sum, o) => sum + (Number(o.pathao_delivery_fee) || 0) + (Number(o.redx_charge) || 0), 0);
  const estPackagingCost = pnlSummary
    ? pnlSummary.total_packaging_cost
    : rangeFilteredOrders.filter((o) => o.delivery_status?.toLowerCase() !== 'pending').length * 15;
  const netProfitValue = pnlSummary ? pnlSummary.net_profit : grossRevenue - totalCourierFees - estPackagingCost;

  const pathaoCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Pathao').length;
  const steadfastCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Steadfast').length;
  const unassignedCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Unassigned').length;

  const getChartData = () => {
    const data: { label: string; full: string; count: number }[] = [];
    const now = new Date();
    if (chartFilter === '7days' || chartFilter === '30days') {
      const span = chartFilter === '7days' ? 7 : 30;
      for (let i = span - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const label =
          chartFilter === '7days'
            ? d.toLocaleDateString('en-US', { weekday: 'short' })
            : `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`;
        const full = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
        const count = orders.filter((o) => o.created_at && new Date(o.created_at).toDateString() === d.toDateString()).length;
        data.push({ label, full, count });
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = d.toLocaleDateString('en-US', { month: 'short' });
        const full = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const count = orders.filter(
          (o) =>
            o.created_at &&
            new Date(o.created_at).getMonth() === d.getMonth() &&
            new Date(o.created_at).getFullYear() === d.getFullYear()
        ).length;
        data.push({ label, full, count });
      }
    }
    return data;
  };

  const chartData = getChartData();
  const chartTotal = chartData.reduce((s, d) => s + d.count, 0);
  const yMax = niceCeil(Math.max(...chartData.map((d) => d.count), 1));
  const yTicks = [yMax, (yMax * 3) / 4, yMax / 2, yMax / 4, 0];
  const labelEvery = chartFilter === '30days' ? 5 : 1;

  const successCount = deliveredOrders.length;
  const cancelCount = cancelledOrReturnedOrders.length;
  const pendingCount = Math.max(0, rangeFilteredOrders.length - successCount - cancelCount);
  const totalDist = rangeFilteredOrders.length;
  const pct = (n: number) => (totalDist > 0 ? Math.round((n / totalDist) * 100) : 0);
  const successPct = pct(successCount);

  const statusRows = [
    { label: 'Delivered', count: successCount, bar: 'bg-success', icon: 'check_circle', text: 'text-success' },
    { label: 'Active / pending', count: pendingCount, bar: 'bg-warning-dot', icon: 'pending_actions', text: 'text-warning' },
    { label: 'Cancelled / returned', count: cancelCount, bar: 'bg-error', icon: 'cancel', text: 'text-error' },
  ];

  const courierRows = [
    { label: 'Pathao', count: pathaoCount, bar: 'bg-brand' },
    { label: 'Steadfast', count: steadfastCount, bar: 'bg-accent' },
    { label: 'Unassigned / local', count: unassignedCount, bar: 'bg-on-surface-muted/50' },
  ];
  const courierMax = Math.max(pathaoCount, steadfastCount, unassignedCount, 1);

  // Delivered / cancelled totals live in "Order outcomes" below — not repeated here.
  const opsMetrics = [
    { label: 'Orders in period', value: rangeFilteredOrders.length },
    { label: "Today's orders", value: getTodayOrdersCount() },
    { label: 'Awaiting confirmation', value: countByDeliveryStatus(['pending']) },
    { label: 'Courier pending', value: countByPathaoStatus(['pending']) },
    { label: 'Returns', value: countByPathaoStatus(['return requested', 'return']) },
    { label: 'Paid return', value: countByPathaoStatus(['paid return']) },
  ];

  const rangeLabel = RANGE_OPTIONS.find((r) => r.key === summaryRange)?.label.toLowerCase();
  const financialLoading = pnlLoading && !pnlSummary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Order pipeline, courier dispatch and net margin at a glance."
        actions={
          <>
            <SegmentedControl ariaLabel="Summary period" value={summaryRange} onChange={setSummaryRange} options={RANGE_OPTIONS} />
            <Button variant="outline" size="sm" iconLeft="add_box" onClick={() => navigate('/purchases')}>
              Record purchase
            </Button>
          </>
        }
      />

      {/* ---------- Financial KPIs ---------- */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Net profit / (loss)"
          icon="trending_up"
          tone="primary"
          emphasis
          loading={financialLoading}
          value={<span className={netProfitValue >= 0 ? 'text-on-surface' : 'text-error'}>{formatBDT(netProfitValue)}</span>}
          hint={
            <Link to="/accounts" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              COGS {formatBDT(pnlSummary?.total_cogs || 0)} · Full P&L
              <Icon name="arrow_forward" size={13} />
            </Link>
          }
        />
        <StatCard
          label="Delivered sales"
          icon="payments"
          tone="success"
          loading={financialLoading}
          value={formatBDT(grossRevenue)}
          hint={`${deliveredOrders.length} delivered orders · ${rangeLabel}`}
        />
        <StatCard
          label="Courier charges"
          icon="local_shipping"
          tone="accent"
          loading={financialLoading}
          value={formatBDT(totalCourierFees)}
          hint={`Packaging ${formatBDT(estPackagingCost)}`}
        />
        <StatCard
          label="Return / cancel loss"
          icon="assignment_return"
          tone="error"
          loading={financialLoading}
          value={<span className={returnLoss > 0 ? 'text-error' : ''}>{formatBDT(returnLoss)}</span>}
          hint={`${cancelledOrReturnedOrders.length} cancelled or returned orders`}
        />
      </div>

      {/* ---------- Operational metrics strip ---------- */}
      <Card className="overflow-hidden">
        <ul className="grid grid-cols-2 gap-px bg-outline-variant sm:grid-cols-3 xl:grid-cols-6">
          {opsMetrics.map((m) => (
            <li key={m.label} className="flex flex-col gap-1.5 bg-surface px-5 py-4">
              <span className="truncate text-xs font-medium text-on-surface-variant">{m.label}</span>
              {ordersLoading ? (
                <Skeleton className="h-6 w-10" />
              ) : (
                <span className="text-xl font-bold tabular-nums tracking-[-0.01em] text-on-surface">{m.value.toLocaleString()}</span>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {/* ---------- Chart + breakdowns ---------- */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader
            title="Orders over time"
            description={
              <>
                <span className="font-semibold tabular-nums text-on-surface">{chartTotal.toLocaleString()}</span> orders in the selected window
              </>
            }
            actions={<SegmentedControl ariaLabel="Chart range" size="xs" value={chartFilter} onChange={setChartFilter} options={CHART_OPTIONS} />}
          />
          <div className="px-5 pb-5 pt-6">
            <div className="relative flex h-64 gap-3">
              {/* Y axis */}
              <div className="relative mb-6 w-8 shrink-0 text-right text-[11px] tabular-nums text-on-surface-muted" aria-hidden="true">
                {yTicks.map((t, i) => (
                  <span
                    key={t}
                    className="absolute right-0 -translate-y-1/2 leading-none"
                    style={{ top: `${(i / (yTicks.length - 1)) * 100}%` }}
                  >
                    {Number.isInteger(t) ? t : t.toFixed(1)}
                  </span>
                ))}
              </div>
              {/* Plot */}
              <div className="relative flex min-w-0 flex-1 flex-col">
                <div className="relative flex-1">
                  {yTicks.map((t, i) => (
                    <span
                      key={t}
                      aria-hidden="true"
                      className={cx('absolute inset-x-0 border-t', i === yTicks.length - 1 ? 'border-outline' : 'border-dashed border-outline-variant')}
                      style={{ top: `${(i / (yTicks.length - 1)) * 100}%` }}
                    />
                  ))}
                  <div className="absolute inset-0 flex items-end gap-[2px] sm:gap-1" role="list" aria-label="Orders per period">
                    {chartData.map((d, index) => {
                      const h = (d.count / yMax) * 100;
                      const active = hoverBar === index;
                      return (
                        <div
                          key={index}
                          role="listitem"
                          tabIndex={0}
                          aria-label={`${d.full}: ${d.count} orders`}
                          onMouseEnter={() => setHoverBar(index)}
                          onMouseLeave={() => setHoverBar(null)}
                          onFocus={() => setHoverBar(index)}
                          onBlur={() => setHoverBar(null)}
                          className="group relative flex h-full flex-1 items-end justify-center outline-none"
                        >
                          {active && (
                            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 w-full max-w-[40px] -translate-x-1/2 rounded-md bg-primary/6" />
                          )}
                          <span
                            className={cx(
                              'relative w-full max-w-[28px] rounded-t-[4px] transition-colors duration-150',
                              d.count === 0 ? 'bg-outline-variant' : active ? 'bg-brand-hover' : 'bg-brand'
                            )}
                            style={{ height: d.count === 0 ? '2px' : `${Math.max(h, 1.5)}%` }}
                          >
                            {active && (
                              <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-outline-variant bg-surface-raised px-2.5 py-1.5 text-xs shadow-md">
                                <span className="block text-on-surface-variant">{d.full}</span>
                                <span className="block font-semibold tabular-nums text-on-surface">
                                  {d.count} {d.count === 1 ? 'order' : 'orders'}
                                </span>
                              </span>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {/* X axis */}
                <div className="flex h-6 items-end gap-[2px] sm:gap-1">
                  {chartData.map((d, index) => (
                    <span key={index} className="flex-1 overflow-visible whitespace-nowrap text-center text-[11px] text-on-surface-muted">
                      {index % labelEvery === 0 || index === chartData.length - 1 ? d.label : ''}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Card>

        <div className="space-y-6 lg:col-span-4">
          <Card>
            <CardHeader title="Order outcomes" description={`Share of ${totalDist.toLocaleString()} orders · ${rangeLabel}`} />
            <div className="space-y-5 p-5">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-bold tabular-nums tracking-[-0.02em] text-on-surface">{successPct}%</span>
                <span className="text-sm text-on-surface-variant">delivery success</span>
              </div>
              <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-surface-container" role="img" aria-label={`Delivered ${pct(successCount)}%, pending ${pct(pendingCount)}%, cancelled or returned ${pct(cancelCount)}%`}>
                {statusRows.map((r) =>
                  r.count > 0 ? <span key={r.label} className={cx('h-full first:rounded-l-full last:rounded-r-full', r.bar)} style={{ width: `${pct(r.count)}%` }} /> : null
                )}
              </div>
              <ul className="space-y-2.5">
                {statusRows.map((r) => (
                  <li key={r.label} className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="flex items-center gap-2 text-on-surface">
                      <Icon name={r.icon} size={15} className={r.text} />
                      {r.label}
                    </span>
                    <span className="tabular-nums text-on-surface-variant">
                      <span className="font-semibold text-on-surface">{r.count.toLocaleString()}</span> · {pct(r.count)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Courier dispatch"
              description="Orders by courier partner"
              actions={
                <Link to="/orders" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline">
                  Manage <Icon name="arrow_forward" size={13} />
                </Link>
              }
            />
            <ul className="space-y-4 p-5">
              {courierRows.map((r) => (
                <li key={r.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium text-on-surface">{r.label}</span>
                    <span className="font-semibold tabular-nums text-on-surface">{r.count.toLocaleString()}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                    <div className={cx('h-full rounded-full transition-[width] duration-500', r.bar)} style={{ width: `${(r.count / courierMax) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
