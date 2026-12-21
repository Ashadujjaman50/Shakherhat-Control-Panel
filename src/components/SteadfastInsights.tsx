import React, { useEffect, useState } from 'react';
import Icon from './ui/Icon.js';
import Button from './ui/Button.js';
import { Badge, StatusBadge, cx } from './ui/primitives.js';

export interface SiteOrderHistorySummary {
  total: number;
  delivered: number;
  active: number;
  cancelled: number;
  total_spent: number;
  recent_orders: {
    id: number;
    code: string;
    delivery_status: string;
    payment_status: string;
    grand_total: number;
    created_at: string;
  }[];
}

export interface FraudCheckRecord {
  phone: string;
  delivery_ratio: number | null;
  cancellation_ratio: number | null;
  volume_band: string | null;
  volume_range: string | null;
  delivered_count: number | null;
  cancelled_count: number | null;
  total_reports: number;
  fraud_categories: Record<string, number>;
  doubtful_reports: boolean;
  site_orders?: SiteOrderHistorySummary;
}

export function SteadfastRiskCheck({
  phone,
  compact = false,
  autoFetch = false,
}: {
  phone?: string | null;
  compact?: boolean;
  autoFetch?: boolean;
}) {
  const cleanPhone = String(phone || '').trim();
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<FraudCheckRecord | null>(null);
  const [siteOrders, setSiteOrders] = useState<SiteOrderHistorySummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setSiteOrders(null);
    setError(null);
    if (!cleanPhone) return;
    let cancelled = false;
    fetch(`/api/orders/customer-history/${encodeURIComponent(cleanPhone)}`)
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled && json?.success && json.site_orders) {
          setSiteOrders(json.site_orders);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cleanPhone]);

  const runCheck = async () => {
    if (!cleanPhone) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/fraud-check/${encodeURIComponent(cleanPhone)}`);
      const json = await res.json();
      if (json?.site_orders) setSiteOrders(json.site_orders);
      if (!res.ok) throw new Error(json.error || 'Risk check failed');
      setData(json.data || null);
      if (json.data?.site_orders) setSiteOrders(json.data.site_orders);
    } catch (e: any) {
      setError(e.message || 'Could not check delivery risk');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoFetch && cleanPhone) {
      runCheck();
    }
  }, [autoFetch, cleanPhone]);

  if (!cleanPhone) return null;

  const tone: 'success' | 'warning' | 'error' | 'neutral' =
    data?.delivery_ratio === null || data?.delivery_ratio === undefined
      ? 'neutral'
      : data.delivery_ratio >= 80 && !data.doubtful_reports
        ? 'success'
        : data.delivery_ratio >= 50
          ? 'warning'
          : 'error';

  const fraudEntries = data?.fraud_categories ? Object.entries(data.fraud_categories) : [];
  const effectiveSite = data?.site_orders || siteOrders;

  return (
    <div className={cx('space-y-1.5 print:hidden', compact ? 'mt-2' : 'mt-2.5')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="xs"
          iconLeft="analytics"
          isLoading={loading}
          loadingText="Checking…"
          onClick={runCheck}
        >
          {data ? 'Re-check Risk' : 'Delivery Risk Check'}
        </Button>

        {data && (
          <Badge tone={tone} dot>
            {data.delivery_ratio === null
              ? 'No courier history'
              : `${data.delivery_ratio}% delivered · ${data.cancellation_ratio ?? 0}% cancelled`}
            {data.volume_range ? ` (${data.volume_range})` : ''}
          </Badge>
        )}

        {effectiveSite && (
          <Badge tone={effectiveSite.total === 0 ? 'neutral' : effectiveSite.cancelled > 0 && effectiveSite.delivered === 0 ? 'error' : 'info'}>
            Site orders: {effectiveSite.total}
            {effectiveSite.total > 0 && (
              <> ({effectiveSite.delivered} delivered · {effectiveSite.active} active · {effectiveSite.cancelled} cancel)</>
            )}
          </Badge>
        )}
      </div>

      {error && <p className="text-[11px] font-medium text-error">{error}</p>}

      {(data || (effectiveSite && effectiveSite.total > 0)) && (
        <div className="space-y-1.5 rounded-lg border border-outline-variant bg-surface-container-low/70 px-3 py-2 text-[11.5px]">
          {data && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-on-surface-variant">
              <span className="font-semibold text-on-surface">Steadfast:</span>
              <span>
                Delivery:{' '}
                <strong className="tabular-nums text-on-surface">
                  {data.delivery_ratio === null ? 'Unknown' : `${data.delivery_ratio}%`}
                </strong>
                {data.delivered_count !== null && (
                  <span className="ml-1 tabular-nums">({data.delivered_count} ok)</span>
                )}
              </span>
              <span>
                Cancel:{' '}
                <strong className="tabular-nums text-on-surface">
                  {data.cancellation_ratio === null ? 'Unknown' : `${data.cancellation_ratio}%`}
                </strong>
                {data.cancelled_count !== null && (
                  <span className="ml-1 tabular-nums">({data.cancelled_count} cancel)</span>
                )}
              </span>
              <span>
                Volume:{' '}
                <strong className="text-on-surface">
                  {data.volume_band ? `${data.volume_band.replace(/_/g, ' ')}` : 'none'}
                  {data.volume_range ? ` (${data.volume_range})` : ''}
                </strong>
              </span>
              {data.total_reports > 0 && (
                <span className="font-semibold text-error">
                  Merchant reports: {data.total_reports}
                </span>
              )}
            </div>
          )}

          {effectiveSite && effectiveSite.total > 0 && (
            <div className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 text-on-surface-variant', data && 'border-t border-outline-variant/60 pt-1.5')}>
              <span className="font-semibold text-on-surface">This site:</span>
              <span>
                Delivered: <strong className="tabular-nums text-success">{effectiveSite.delivered}</strong>
              </span>
              <span>
                Active: <strong className="tabular-nums text-primary">{effectiveSite.active}</strong>
              </span>
              <span>
                Cancelled: <strong className="tabular-nums text-error">{effectiveSite.cancelled}</strong>
              </span>
              {effectiveSite.recent_orders.slice(0, 3).map((ro) => (
                <span key={ro.id} className="inline-flex items-center gap-1 text-[11px]">
                  <span className="font-mono text-on-surface-muted">#{ro.code}</span>
                  <StatusBadge status={ro.delivery_status} />
                </span>
              ))}
            </div>
          )}

          {(fraudEntries.length > 0 || data?.doubtful_reports) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {data?.doubtful_reports && <Badge tone="error">Doubtful Reports</Badge>}
              {fraudEntries.map(([cat, count]) => (
                <span key={cat}>
                  <Badge tone="warning">
                    {cat.replace(/_/g, ' ')}: {count}
                  </Badge>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SteadfastParcelTimeline({
  orderId,
  invoice,
  trackingCode,
}: {
  orderId: number | string;
  invoice?: string | null;
  trackingCode?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [steps, setSteps] = useState<{ text: string; created_at: string; tracking_type?: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadTimeline = async () => {
    setOpen(true);
    setLoading(true);
    setError(null);
    try {
      const qs = invoice ? `?invoice=${encodeURIComponent(invoice)}` : '';
      const res = await fetch(`/api/orders/${encodeURIComponent(String(orderId))}/steadfast-trackings${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load Steadfast timeline');
      setSteps(Array.isArray(json.tracking) ? json.tracking : []);
    } catch (e: any) {
      setError(e.message || 'Could not load tracking history');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-2 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="xs"
          iconLeft="local_shipping"
          isLoading={loading}
          loadingText="Loading timeline…"
          onClick={() => (open && !loading ? setOpen(false) : loadTimeline())}
        >
          {open ? 'Hide Tracking Timeline' : 'Steadfast Tracking Timeline'}
        </Button>
        {trackingCode && (
          <a
            href={`https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary-soft/50"
          >
            <span>Open Tracking Link</span>
            <Icon name="external" size={12} />
          </a>
        )}
      </div>

      {open && (
        <div className="rounded-xl border border-outline-variant bg-surface-container-low/60 p-3">
          {error ? (
            <p className="text-xs font-medium text-error">{error}</p>
          ) : loading ? (
            <p className="text-xs text-on-surface-variant">Fetching parcel scan history…</p>
          ) : steps.length === 0 ? (
            <p className="text-xs text-on-surface-variant">No tracking scan steps returned yet.</p>
          ) : (
            <ol className="space-y-2 border-l-2 border-primary/30 pl-3">
              {steps.map((step, i) => (
                <li key={i} className="relative text-xs">
                  <span
                    aria-hidden="true"
                    className={cx(
                      'absolute -left-[17px] top-1 h-2 w-2 rounded-full',
                      i === steps.length - 1 ? 'bg-primary' : 'bg-outline'
                    )}
                  />
                  <p className="font-medium text-on-surface">{step.text}</p>
                  {step.created_at && (
                    <p className="text-[11px] tabular-nums text-on-surface-muted">
                      {new Date(step.created_at).toLocaleString()}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
