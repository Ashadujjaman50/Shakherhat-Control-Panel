import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import { Badge, Card, CardHeader, CourierLogo, EmptyState, Modal, PageHeader, SegmentedControl, StatCard, StatusBadge, Skeleton, cx } from '../components/ui/primitives.js';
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
  const [sfPipeline, setSfPipeline] = useState<{ states: any; current_balance: number | null } | null>(null);
  const [sfStats, setSfStats] = useState<any | null>(null);
  const [sfLoading, setSfLoading] = useState(true);
  const [sfError, setSfError] = useState<string | null>(null);
  const [sfStateModal, setSfStateModal] = useState<{
    state: string;
    label: string;
    loading: boolean;
    items: any[];
    meta: any;
    error: string | null;
  } | null>(null);

  const loadSteadfastInsights = async () => {
    setSfLoading(true);
    setSfError(null);
    try {
      const [pRes, sRes] = await Promise.all([fetch('/api/steadfast/pipeline'), fetch('/api/steadfast/stats')]);
      const pJson = await pRes.json();
      const sJson = await sRes.json();
      if (!pRes.ok) throw new Error(pJson.error || 'Could not load Steadfast pipeline');
      setSfPipeline({ states: pJson.states || {}, current_balance: pJson.current_balance ?? null });
      if (sRes.ok && sJson.stats) setSfStats(sJson.stats);
    } catch (e: any) {
      setSfError(e.message || 'Steadfast API unavailable');
    } finally {
      setSfLoading(false);
    }
  };

  const openSteadfastStateModal = async (state: string, label: string, page = 1) => {
    setSfStateModal({ state, label, loading: true, items: [], meta: {}, error: null });
    try {
      const res = await fetch(`/api/steadfast/pipeline/${encodeURIComponent(state)}?per_page=20&page=${page}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Failed loading ${label}`);
      setSfStateModal({
        state,
        label,
        loading: false,
        items: Array.isArray(json.data) ? json.data : [],
        meta: json.meta || {},
        error: null,
      });
    } catch (e: any) {
      setSfStateModal({ state, label, loading: false, items: [], meta: {}, error: e.message });
    }
  };

  useEffect(() => {
    fetch('/api/orders')
      .then((res) => res.json())
      .then((data) => setOrders(data.data || []))
      .catch((err) => console.error('Failed to fetch orders:', err))
      .finally(() => setOrdersLoading(false));
    loadSteadfastInsights();
  }, []);

  useEffect(() => {
    const periodMap = { today: 'daily', '7days': 'weekly', '30days': 'monthly', all: 'all' } as const;
    setPnlLoading(true);
    fetch(`/api/accounts/pnl?period=${periodMap[summaryRange]}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.summary) setPnlSummary(data.summary);
      })
      .catch(() => { })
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
    : rangeFilteredOrders.reduce((sum, o) => sum + (Number(o.pathao_delivery_fee) || 0), 0);
  const returnLoss = pnlSummary
    ? pnlSummary.return_loss_total
    : cancelledOrReturnedOrders.reduce((sum, o) => sum + (Number(o.pathao_delivery_fee) || 0), 0);
  const estPackagingCost = pnlSummary ? pnlSummary.total_packaging_cost : 0;
  const netProfitValue = pnlSummary ? pnlSummary.net_profit : grossRevenue - totalCourierFees - estPackagingCost;

  const pathaoCount = orders.filter((o) => getOrderCourierInfo(o).provider === 'Pathao').length;
  const steadfastCount = orders.filter((o) => getOrderCourierInfo(o).provider === 'Steadfast').length;
  const unassignedCount = orders.filter((o) => getOrderCourierInfo(o).provider === 'Unassigned').length;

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

  const statusBuckets = (() => {
    let pending = 0;
    let confirmed = 0;
    let processed = 0;
    let shipped = 0;
    let delivered = 0;
    let cancelled = 0;

    for (const o of orders) {
      const ds = String(o.delivery_status || 'pending').toLowerCase().trim();
      const ps = String(o.pathao_status || '').toLowerCase().trim();
      const ss = String(o.steadfast_status || '').toLowerCase().trim();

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
      } else if (
        ['on_the_way', 'shipped', 'in_transit', 'in transit', 'assigned for delivery', 'at delivery hub'].includes(ds) ||
        ['in transit', 'on the way to delivery hub', 'assigned for delivery', 'at delivery hub'].includes(ps)
      ) {
        shipped += 1;
      } else if (
        ['picked_up', 'picked up', 'processed', 'processing', 'packed', 'ready'].includes(ds) ||
        ['pickup requested', 'picked', 'pickup'].includes(ps)
      ) {
        processed += 1;
      } else if (ds === 'confirmed') {
        confirmed += 1;
      } else {
        pending += 1;
      }
    }

    const total = orders.length;
    const calcPct = (count: number) => (total > 0 ? (count / total) * 100 : 0);

    return {
      total,
      deliveredPct: calcPct(delivered),
      successCount: delivered,
      pendingCount: pending + confirmed + processed + shipped,
      cancelCount: cancelled,
      rows: [
        {
          label: 'Pending order',
          count: pending,
          pct: calcPct(pending),
          icon: 'pending_actions',
          color: '#EC4899',
        },
        {
          label: 'Confirmed Order',
          count: confirmed,
          pct: calcPct(confirmed),
          icon: 'check_circle',
          color: '#10B981',
        },
        {
          label: 'Order Processed',
          count: processed,
          pct: calcPct(processed),
          icon: 'package_2',
          color: '#3B82F6',
        },
        {
          label: 'Order Shipped',
          count: shipped,
          pct: calcPct(shipped),
          icon: 'local_shipping',
          color: '#22D3EE',
        },
        {
          label: 'Order Delivered',
          count: delivered,
          pct: calcPct(delivered),
          icon: 'inbox',
          color: '#F59E0B',
        },
        {
          label: 'Order Cancelled',
          count: cancelled,
          pct: calcPct(cancelled),
          icon: 'cancel',
          color: '#F87171',
        },
      ],
    };
  })();

  const pct = (n: number) => (statusBuckets.total > 0 ? Math.round((n / statusBuckets.total) * 100) : 0);
  const outcomeRows = [
    { label: 'Delivered', count: statusBuckets.successCount, bar: 'bg-success', icon: 'check_circle', text: 'text-success' },
    { label: 'Active / pending', count: statusBuckets.pendingCount, bar: 'bg-warning-dot', icon: 'pending_actions', text: 'text-warning' },
    { label: 'Cancelled / returned', count: statusBuckets.cancelCount, bar: 'bg-error', icon: 'cancel', text: 'text-error' },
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
        <Card className="lg:col-span-7">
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

        <Card className="lg:col-span-5">
          <CardHeader
            title="Order status overview"
            description={`${statusBuckets.total.toLocaleString()} orders · all time`}
            actions={
              <Badge tone="success">{statusBuckets.deliveredPct.toFixed(1)}% delivered</Badge>
            }
          />
          <ul className="space-y-5 p-5">
            {statusBuckets.rows.map((row) => (
              <li key={row.label} className="flex items-center gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
                  style={{ backgroundColor: row.color }}
                >
                  <Icon name={row.icon} size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13.5px] font-medium text-on-surface">
                      {row.label}
                      <span className="ml-2 text-xs font-normal tabular-nums text-on-surface-muted">
                        ({row.pct.toFixed(1)} %)
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-on-surface">
                      {row.count.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: row.count > 0 ? `${Math.max(row.pct, 2.5)}%` : '0%',
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader
            title="Courier dispatch"
            description="Orders by courier partner · all time"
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
                  <span className="inline-flex items-center gap-2 font-medium text-on-surface">
                    <CourierLogo provider={r.label} size={16} />
                    <span>{r.label}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-on-surface">{r.count.toLocaleString()}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
                  <div className={cx('h-full rounded-full transition-[width] duration-500', r.bar)} style={{ width: `${(r.count / courierMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader title="Order outcomes" description={`Share of ${statusBuckets.total.toLocaleString()} orders · all time`} />
          <div className="space-y-5 p-5">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums tracking-[-0.02em] text-on-surface">{pct(statusBuckets.successCount)}%</span>
              <span className="text-sm text-on-surface-variant">delivery success</span>
            </div>
            <div
              className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-surface-container"
              role="img"
              aria-label={`Delivered ${pct(statusBuckets.successCount)}%, pending ${pct(statusBuckets.pendingCount)}%, cancelled or returned ${pct(statusBuckets.cancelCount)}%`}
            >
              {outcomeRows.map((r) =>
                r.count > 0 ? <span key={r.label} className={cx('h-full first:rounded-l-full last:rounded-r-full', r.bar)} style={{ width: `${pct(r.count)}%` }} /> : null
              )}
            </div>
            <ul className="space-y-2.5">
              {outcomeRows.map((r) => (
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
      </div>

      {/* ---------- Steadfast Live Pipeline & Stats ---------- */}
      <Card>
        <CardHeader
          icon={<CourierLogo provider="steadfast" size={22} />}
          title="Steadfast Live Pipeline & 30-Day Stats"
          description="Live merchant dashboard counts, payable balance and parcel outcome ratios"
          actions={
            <div className="flex items-center gap-2">
              {sfPipeline?.current_balance !== null && sfPipeline?.current_balance !== undefined && (
                <Badge tone="success">Balance: {formatBDT(sfPipeline.current_balance)}</Badge>
              )}
              <Button variant="outline" size="xs" iconLeft="refresh" isLoading={sfLoading} onClick={loadSteadfastInsights}>
                Refresh
              </Button>
            </div>
          }
        />
        <div className="space-y-4 p-5">
          {sfError ? (
            <p className="text-xs text-on-surface-variant">
              {sfError} — configure Steadfast keys in{' '}
              <Link to="/settings" className="font-medium text-primary hover:underline">Settings</Link>.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { key: 'in_review', label: 'In Review', val: sfPipeline?.states?.in_review },
                  { key: 'delivery_processing', label: 'Delivery Processing', val: sfPipeline?.states?.delivery_processing },
                  { key: 'cod_processing', label: 'COD Processing', val: sfPipeline?.states?.cod_processing },
                  { key: 'return_requests', label: 'Hub Return Requests', val: sfPipeline?.states?.return_requests },
                ].map((box) => (
                  <button
                    key={box.key}
                    type="button"
                    onClick={() => openSteadfastStateModal(box.key, box.label)}
                    className="rounded-xl border border-outline-variant bg-surface-container-low/50 p-3.5 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/30"
                  >
                    <p className="text-xs font-medium text-on-surface-variant">{box.label}</p>
                    {sfLoading ? (
                      <Skeleton className="mt-1.5 h-6 w-12" />
                    ) : (
                      <div className="mt-1 flex items-baseline justify-between gap-2">
                        <span className="text-xl font-bold tabular-nums text-on-surface">{Number(box.val?.count || 0).toLocaleString()}</span>
                        {box.val?.cod_amount !== undefined && (
                          <span className="text-[11px] font-medium tabular-nums text-on-surface-muted">{formatBDT(box.val.cod_amount)}</span>
                        )}
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {sfStats && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-on-surface-variant">
                      30d Total: <strong className="tabular-nums text-on-surface">{sfStats.total?.count ?? 0}</strong> ({formatBDT(sfStats.total?.cod_amount ?? 0)})
                    </span>
                    <Badge tone="success">Success: {sfStats.success_rate ?? 0}%</Badge>
                    <Badge tone="error">Cancel: {sfStats.cancel_rate ?? 0}%</Badge>
                    <span className="text-on-surface-variant">
                      Delivered: <strong className="tabular-nums text-on-surface">{sfStats.delivered?.count ?? 0}</strong> · Partial:{' '}
                      <strong className="tabular-nums text-on-surface">{sfStats.partial?.count ?? 0}</strong> · Pending:{' '}
                      <strong className="tabular-nums text-on-surface">{sfStats.pending?.count ?? 0}</strong>
                    </span>
                  </div>
                  <span className="text-[11px] text-on-surface-muted">
                    {sfStats.from} → {sfStats.to}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </Card>

      <Modal
        open={Boolean(sfStateModal)}
        onClose={() => setSfStateModal(null)}
        size="xl"
        title={sfStateModal ? `Steadfast: ${sfStateModal.label}` : ''}
        description={sfStateModal?.meta?.total !== undefined ? `${sfStateModal.meta.total} parcels in this state` : undefined}
        footer={
          sfStateModal && (
            <>
              {Number(sfStateModal.meta?.last_page || 1) > 1 && (
                <div className="mr-auto flex items-center gap-2 text-xs text-on-surface-variant">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={sfStateModal.loading || Number(sfStateModal.meta?.current_page || 1) <= 1}
                    onClick={() => openSteadfastStateModal(sfStateModal.state, sfStateModal.label, Number(sfStateModal.meta?.current_page || 1) - 1)}
                  >
                    Prev
                  </Button>
                  <span>Page {sfStateModal.meta?.current_page || 1} / {sfStateModal.meta?.last_page || 1}</span>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={sfStateModal.loading || Number(sfStateModal.meta?.current_page || 1) >= Number(sfStateModal.meta?.last_page || 1)}
                    onClick={() => openSteadfastStateModal(sfStateModal.state, sfStateModal.label, Number(sfStateModal.meta?.current_page || 1) + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
              <Button variant="outline" onClick={() => setSfStateModal(null)}>Close</Button>
            </>
          )
        }
      >
        {sfStateModal && (
          sfStateModal.loading ? (
            <div className="space-y-2 py-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : sfStateModal.error ? (
            <p className="text-sm text-error">{sfStateModal.error}</p>
          ) : sfStateModal.items.length === 0 ? (
            <EmptyState compact icon="package_2" title="No parcels in this state" description="Nothing currently queued here." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-outline-variant">
              <table className="ui-table text-xs">
                <thead>
                  <tr>
                    <th>Consignment / Invoice</th>
                    <th>Recipient</th>
                    <th>Status / Reason</th>
                    <th className="num">COD</th>
                  </tr>
                </thead>
                <tbody>
                  {sfStateModal.items.map((entry: any, idx: number) => {
                    const p = entry.consignment || entry;
                    return (
                      <tr key={p.consignment_id || entry.request_id || idx}>
                        <td>
                          <span className="font-mono font-semibold text-primary">{p.invoice || '—'}</span>
                          <span className="block text-[11px] text-on-surface-muted">CID: {p.consignment_id || '—'}</span>
                        </td>
                        <td>
                          <span className="font-medium text-on-surface">{p.recipient_name || '—'}</span>
                          <span className="block text-[11px] tabular-nums text-on-surface-variant">{p.recipient_phone || ''}</span>
                        </td>
                        <td>
                          <StatusBadge status={p.status || sfStateModal.state} />
                          {entry.reason && <span className="mt-1 block text-[11px] text-error">{entry.reason}</span>}
                        </td>
                        <td className="num font-semibold">{formatBDT(p.cod_amount || 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </Modal>
    </div>
  );
}
