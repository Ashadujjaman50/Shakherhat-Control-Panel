import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import { formatBDT, getOrderCourierInfo } from '../utils/orderHelpers.js';

export default function Dashboard() {
  const [orders, setOrders] = useState<any[]>([]);
  const [chartFilter, setChartFilter] = useState<'7days' | '30days' | 'year'>('7days');
  const [summaryRange, setSummaryRange] = useState<'today' | '7days' | '30days' | 'all'>('30days');
  const [pnlSummary, setPnlSummary] = useState<any | null>(null);

  useEffect(() => {
    fetch('/api/orders')
      .then((res) => res.json())
      .then((data) => {
        setOrders(data.data || []);
      })
      .catch((err) => {
        console.error('Failed to fetch orders:', err);
      });
  }, []);

  useEffect(() => {
    const periodMap = { today: 'daily', '7days': 'weekly', '30days': 'monthly', all: 'all' } as const;
    fetch(`/api/accounts/pnl?period=${periodMap[summaryRange]}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.summary) setPnlSummary(data.summary);
      })
      .catch(() => {});
  }, [summaryRange]);

  const rangeFilteredOrders = orders.filter((o) => {
    if (summaryRange === 'all' || !o.created_at) return true;
    const created = new Date(o.created_at);
    const now = new Date();
    if (summaryRange === 'today') {
      return created.toDateString() === now.toDateString();
    }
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

  // Financial Calculations (Real data from orders; packaging/COGS placeholder estimate until SQLite ledger wired)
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

  // Courier Breakdown
  const pathaoCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Pathao').length;
  const steadfastCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Steadfast').length;
  const unassignedCount = rangeFilteredOrders.filter((o) => getOrderCourierInfo(o).provider === 'Unassigned').length;

  const getChartData = () => {
    const data = [];
    const now = new Date();

    if (chartFilter === '7days') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const label = d.toLocaleDateString('en-US', { weekday: 'short' });
        const count = orders.filter((o) => o.created_at && new Date(o.created_at).toDateString() === d.toDateString()).length;
        data.push({ label, count });
      }
    } else if (chartFilter === '30days') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const label = `${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}`;
        const count = orders.filter((o) => o.created_at && new Date(o.created_at).toDateString() === d.toDateString()).length;
        data.push({ label, count });
      }
    } else if (chartFilter === 'year') {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const label = d.toLocaleDateString('en-US', { month: 'short' });
        const count = orders.filter(
          (o) =>
            o.created_at &&
            new Date(o.created_at).getMonth() === d.getMonth() &&
            new Date(o.created_at).getFullYear() === d.getFullYear()
        ).length;
        data.push({ label, count });
      }
    }
    return data;
  };

  const chartData = getChartData();
  const maxCount = Math.max(...chartData.map((d) => d.count), 1);

  const successCount = deliveredOrders.length;
  const cancelCount = cancelledOrReturnedOrders.length;
  const pendingCount = Math.max(0, rangeFilteredOrders.length - successCount - cancelCount);

  const totalDist = rangeFilteredOrders.length || 1;
  const successPct = rangeFilteredOrders.length > 0 ? Math.round((successCount / rangeFilteredOrders.length) * 100) : 0;

  const CIRCUMFERENCE = 251.2;
  const successDash = (successCount / totalDist) * CIRCUMFERENCE;
  const pendingDash = (pendingCount / totalDist) * CIRCUMFERENCE;
  const cancelDash = (cancelCount / totalDist) * CIRCUMFERENCE;

  const successOffset = 0;
  const pendingOffset = -successDash;
  const cancelOffset = -(successDash + pendingDash);

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-lg">
      {/* Header + Period Filter + Quick Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-md">
        <div>
          <h2 className="font-headline-lg text-headline-md md:text-headline-lg text-on-surface">
            Operations & Profit Overview
          </h2>
          <p className="text-sm text-on-surface-variant">
            Real-time order pipeline, Pathao & Steadfast dispatch, and net margin tracking
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <div className="inline-flex bg-surface-container-lowest border border-outline-variant rounded-lg p-1 gap-1">
            {(
              [
                { key: 'today', label: 'Today' },
                { key: '7days', label: '7 Days' },
                { key: '30days', label: '30 Days' },
                { key: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSummaryRange(opt.key)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  summaryRange === opt.key
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <Link to="/pos">
            <Button variant="primary" size="sm" iconLeft="point_of_sale">
              New POS Order
            </Button>
          </Link>
          <Link to="/purchases">
            <Button variant="outline" size="sm" iconLeft="add_box">
              Record Purchase
            </Button>
          </Link>
        </div>
      </div>

      {/* Financial & P&L Highlight Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-md">
        <div className="bg-surface-container-lowest p-lg rounded-xl border border-outline-variant/50 card-shadow">
          <div className="flex items-center justify-between mb-xs">
            <span className="text-label-md text-on-surface-variant font-medium">Delivered Sales Revenue</span>
            <span className="material-symbols-outlined text-success">payments</span>
          </div>
          <p className="text-headline-md font-bold font-data-mono text-on-surface">{formatBDT(grossRevenue)}</p>
          <p className="text-xs text-on-surface-variant mt-1">{deliveredOrders.length} delivered orders in period</p>
        </div>

        <div className="bg-surface-container-lowest p-lg rounded-xl border border-outline-variant/50 card-shadow">
          <div className="flex items-center justify-between mb-xs">
            <span className="text-label-md text-on-surface-variant font-medium">Courier Charges Recorded</span>
            <span className="material-symbols-outlined text-blue-500">local_shipping</span>
          </div>
          <p className="text-headline-md font-bold font-data-mono text-on-surface">{formatBDT(totalCourierFees)}</p>
          <p className="text-xs text-on-surface-variant mt-1">Est. packaging: {formatBDT(estPackagingCost)}</p>
        </div>

        <div className="bg-surface-container-lowest p-lg rounded-xl border border-outline-variant/50 card-shadow">
          <div className="flex items-center justify-between mb-xs">
            <span className="text-label-md text-on-surface-variant font-medium">Return / Cancel Loss</span>
            <span className="material-symbols-outlined text-error">assignment_return</span>
          </div>
          <p className="text-headline-md font-bold font-data-mono text-error">{formatBDT(returnLoss)}</p>
          <p className="text-xs text-on-surface-variant mt-1">{cancelledOrReturnedOrders.length} cancelled/returned orders</p>
        </div>

        <div className="bg-surface-container-lowest p-lg rounded-xl border border-primary/40 card-shadow">
          <div className="flex items-center justify-between mb-xs">
            <span className="text-label-md text-primary font-bold">Net Profit / (Loss)</span>
            <span className="material-symbols-outlined text-primary">trending_up</span>
          </div>
          <p className={`text-headline-md font-bold font-data-mono ${netProfitValue >= 0 ? 'text-primary' : 'text-error'}`}>
            {formatBDT(netProfitValue)}
          </p>
          <Link to="/accounts" className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-1">
            COGS: {formatBDT(pnlSummary?.total_cogs || 0)} • Full P&L <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
          </Link>
        </div>
      </div>

      {/* Operational KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-md">
        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-primary-container/10 rounded-lg">
              <span className="material-symbols-outlined text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>list_alt</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Total Orders</p>
          <p className="text-headline-md font-bold text-on-surface">{rangeFilteredOrders.length}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-primary-container/10 rounded-lg">
              <span className="material-symbols-outlined text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>today</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Today's Orders</p>
          <p className="text-headline-md font-bold text-on-surface">{getTodayOrdersCount()}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-amber-500/10 rounded-lg">
              <span className="material-symbols-outlined text-amber-500" style={{ fontVariationSettings: "'FILL' 1" }}>pending_actions</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Pending</p>
          <p className="text-headline-md font-bold text-on-surface">{countByDeliveryStatus(['pending'])}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-green-500/10 rounded-lg">
              <span className="material-symbols-outlined text-green-600" style={{ fontVariationSettings: "'FILL' 1" }}>task_alt</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Delivered</p>
          <p className="text-headline-md font-bold text-on-surface">{countByDeliveryStatus(['delivered'])}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-error-container/20 rounded-lg">
              <span className="material-symbols-outlined text-error" style={{ fontVariationSettings: "'FILL' 1" }}>cancel</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Cancelled</p>
          <p className="text-headline-md font-bold text-on-surface">{countByDeliveryStatus(['cancel', 'cancelled'])}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-purple-500/10 rounded-lg">
              <span className="material-symbols-outlined text-purple-500" style={{ fontVariationSettings: "'FILL' 1" }}>person_search</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Courier Pending</p>
          <p className="text-headline-md font-bold text-on-surface">{countByPathaoStatus(['pending'])}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-cyan-500/10 rounded-lg">
              <span className="material-symbols-outlined text-cyan-500" style={{ fontVariationSettings: "'FILL' 1" }}>currency_exchange</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Paid Return</p>
          <p className="text-headline-md font-bold text-on-surface">{countByPathaoStatus(['paid return'])}</p>
        </div>

        <div className="bg-surface-container-lowest p-md rounded-xl card-shadow border border-outline-variant/30 card-hover transition-all">
          <div className="flex items-center justify-between mb-sm">
            <div className="p-xs bg-orange-500/10 rounded-lg">
              <span className="material-symbols-outlined text-orange-500" style={{ fontVariationSettings: "'FILL' 1" }}>assignment_return</span>
            </div>
          </div>
          <p className="text-on-surface-variant text-xs font-medium">Returned</p>
          <p className="text-headline-md font-bold text-on-surface">{countByPathaoStatus(['return requested', 'return'])}</p>
        </div>
      </div>

      {/* Charts + Courier Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl card-shadow border border-outline-variant/40 overflow-hidden">
          <div className="bg-theme-card-header px-lg py-md border-b border-outline-variant flex flex-wrap justify-between items-center gap-sm">
            <div>
              <h3 className="font-headline-md text-headline-md text-on-surface">Orders by Day</h3>
              <p className="text-on-surface-variant text-sm">Order volume performance trend</p>
            </div>
            <div className="flex gap-sm">
              <Button variant={chartFilter === '7days' ? 'primary' : 'secondary'} size="xs" onClick={() => setChartFilter('7days')}>
                7 Days
              </Button>
              <Button variant={chartFilter === '30days' ? 'primary' : 'secondary'} size="xs" onClick={() => setChartFilter('30days')}>
                30 Days
              </Button>
              <Button variant={chartFilter === 'year' ? 'primary' : 'secondary'} size="xs" onClick={() => setChartFilter('year')}>
                1 Year
              </Button>
            </div>
          </div>
          <div className="p-lg flex flex-col">
            <div className="h-64 w-full flex items-end justify-between gap-1 relative mt-6 flex-shrink-0">
              <div className="absolute inset-0 border-b border-l border-outline-variant"></div>
              {chartData.map((d, index) => {
                const adjustedMaxCount = Math.max(maxCount * 1.2, 5);
                const heightPercent = (d.count / adjustedMaxCount) * 100;
                return (
                  <div
                    key={index}
                    className="flex-1 bg-primary/10 relative group border-t-2 border-primary transition-all hover:bg-primary/20"
                    style={{ height: `${Math.max(heightPercent, 2)}%` }}
                  >
                    {chartFilter === '30days' ? (
                      <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-[10px] text-on-surface-variant font-medium z-10">
                        {d.count}
                      </div>
                    ) : (
                      <>
                        {d.count > 0 && (
                          <div className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-primary ring-4 ring-primary/20"></div>
                        )}
                        <div className="hidden group-hover:block absolute -top-10 left-1/2 -translate-x-1/2 bg-inverse-surface text-inverse-on-surface px-sm py-xs rounded text-xs z-10 whitespace-nowrap">
                          {d.count} Orders
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between mt-0 px-1 h-12 pt-3 flex-shrink-0">
              {chartData.map((d, index) =>
                chartFilter === '30days' ? (
                  <div key={index} className="flex-1 relative h-full">
                    <span className="absolute top-0 left-1/2 -translate-x-1/2 text-[9px] sm:text-[10px] text-on-surface-variant whitespace-nowrap origin-top-left -rotate-45 transform">
                      {d.label}
                    </span>
                  </div>
                ) : (
                  <div key={index} className="flex-1 flex items-start justify-center h-full">
                    <span className="text-[9px] sm:text-[10px] md:text-[11px] text-on-surface-variant text-center overflow-hidden text-ellipsis whitespace-nowrap">
                      {d.label}
                    </span>
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-lg">
          <div className="bg-surface-container-lowest rounded-xl card-shadow border border-outline-variant/40 overflow-hidden">
            <div className="bg-theme-card-header px-lg py-md border-b border-outline-variant">
              <h3 className="font-headline-md text-headline-md text-on-surface mb-xs">Status Distribution</h3>
              <p className="text-on-surface-variant text-sm">Allocation of filtered orders</p>
            </div>
            <div className="p-lg flex flex-col items-center">
              <div className="relative w-44 h-44 mb-md">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                  <circle cx="50" cy="50" fill="transparent" r="40" stroke="var(--color-outline-variant)" strokeWidth="12"></circle>
                  {successCount > 0 && (
                    <circle
                      cx="50"
                      cy="50"
                      fill="transparent"
                      r="40"
                      stroke="#22c55e"
                      strokeDasharray={`${successDash} ${CIRCUMFERENCE}`}
                      strokeDashoffset={successOffset}
                      strokeLinecap="round"
                      strokeWidth="12"
                    ></circle>
                  )}
                  {pendingCount > 0 && (
                    <circle
                      cx="50"
                      cy="50"
                      fill="transparent"
                      r="40"
                      stroke="#f59e0b"
                      strokeDasharray={`${pendingDash} ${CIRCUMFERENCE}`}
                      strokeDashoffset={pendingOffset}
                      strokeLinecap="round"
                      strokeWidth="12"
                    ></circle>
                  )}
                  {cancelCount > 0 && (
                    <circle
                      cx="50"
                      cy="50"
                      fill="transparent"
                      r="40"
                      stroke="#ef4444"
                      strokeDasharray={`${cancelDash} ${CIRCUMFERENCE}`}
                      strokeDashoffset={cancelOffset}
                      strokeLinecap="round"
                      strokeWidth="12"
                    ></circle>
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-headline-lg font-bold text-on-surface">{successPct}%</span>
                  <span className="text-xs text-on-surface-variant">Success</span>
                </div>
              </div>
              <div className="w-full space-y-xs text-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-sm">
                    <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
                    <span>Success</span>
                  </div>
                  <span className="font-data-mono font-bold text-emerald-500">{successCount.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-sm">
                    <span className="w-3 h-3 rounded-full bg-amber-500"></span>
                    <span>Active / Pending</span>
                  </div>
                  <span className="font-data-mono font-bold text-amber-500">{pendingCount.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-sm">
                    <span className="w-3 h-3 rounded-full bg-red-500"></span>
                    <span>Cancel / Return</span>
                  </div>
                  <span className="font-data-mono font-bold text-red-500">{cancelCount.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Courier Provider Breakdown */}
          <div className="bg-surface-container-lowest rounded-xl card-shadow border border-outline-variant/40 p-lg space-y-md">
            <div className="flex items-center justify-between">
              <h3 className="font-headline-md font-bold text-on-surface">Courier Dispatch Split</h3>
              <Link to="/orders" className="text-xs text-primary font-semibold hover:underline">
                Manage Orders
              </Link>
            </div>
            <div className="space-y-sm text-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Pathao Courier
                </span>
                <span className="font-data-mono font-bold">{pathaoCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span> Steadfast Courier
                </span>
                <span className="font-data-mono font-bold">{steadfastCount}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400"></span> Unassigned / Local
                </span>
                <span className="font-data-mono font-bold">{unassignedCount}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
