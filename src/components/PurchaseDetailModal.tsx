import React from 'react';
import Button from './ui/Button.js';
import { Badge, Modal, ProductThumb } from './ui/primitives.js';
import { formatBDT } from '../utils/orderHelpers.js';

export interface PurchaseDetailItem {
  stock_id?: number | null;
  variation?: string;
  sku?: string;
  qty: number;
}

export interface PurchasePaymentRecord {
  id: number;
  supplier_name?: string;
  purchase_id?: number | null;
  order_code?: string;
  entry_type: 'payment' | 'refund' | string;
  amount: number;
  payment_method: string;
  payment_date: string;
  note?: string;
  created_at?: string;
}

export interface PurchaseQtyAdjustmentRecord {
  id: number;
  purchase_id: number;
  previous_qty: number;
  new_qty: number;
  delta_qty: number;
  previous_total: number;
  new_total: number;
  stock_synced?: number;
  reason?: string;
  created_at: string;
}

export interface PurchaseDetailRecord {
  id: number;
  po_id?: number | null;
  order_code?: string;
  purchase_date: string;
  product_id: number;
  product_name: string;
  variation?: string;
  items?: PurchaseDetailItem[];
  ordered_items?: PurchaseDetailItem[];
  ordered_qty?: number;
  qty_variance?: number;
  supplier?: string;
  qty: number;
  rate_per_pcs?: number;
  product_price_total?: number;
  discount_amount?: number;
  cn_courier_cost?: number;
  weight?: number;
  shipping_rate?: number;
  shipping_cost_total?: number;
  shipping_cost_per_product?: number;
  bd_transport_per_pc?: number;
  bd_transport_total?: number;
  packaging_per_pc?: number;
  packaging_total?: number;
  platform_charge_per_pc?: number;
  demurrage_charge_per_pc?: number;
  marketing_cost_per_product?: number;
  marketing_total?: number;
  sub_total?: number;
  final_per_product_cost?: number;
  profit_margin_25?: number;
  profit_margin_28?: number;
  marketing_pct?: number;
  profit_margin_1_pct?: number;
  profit_margin_2_pct?: number;
  final_price?: number;
  unit_cost?: number;
  total_cost?: number;
  supplier_bill?: number;
  supplier_bill_amount?: number | null;
  supplier_bill_mode?: string;
  default_supplier_bill?: number;
  paid_total?: number;
  refunded_total?: number;
  net_paid?: number;
  due_amount?: number;
  refund_due?: number;
  status?: 'active' | 'cancelled' | string;
  order_status?: 'ordered' | 'received' | 'cancelled' | string;
  received_at?: string;
  qty_adjustment_note?: string;
  cancelled_at?: string;
  cancel_reason?: string;
  refund_amount?: number;
  payments?: PurchasePaymentRecord[];
  qty_adjustments?: PurchaseQtyAdjustmentRecord[];
  synced_to_mysql?: number | boolean;
  note?: string;
  is_latest?: boolean;
  thumbnail_url?: string | null;
}

function money2(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  return `৳${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function MetricCell({
  label,
  value,
  highlight,
}: {
  label: string;
  value: React.ReactNode;
  highlight?: 'primary' | 'success';
}) {
  return (
    <div className="rounded-lg border border-outline-variant bg-surface px-3 py-2">
      <div className="text-[11px] text-on-surface-variant">{label}</div>
      <div
        className={
          highlight === 'primary'
            ? 'mt-0.5 text-sm font-bold tabular-nums text-primary'
            : highlight === 'success'
              ? 'mt-0.5 text-sm font-bold tabular-nums text-success'
              : 'mt-0.5 text-sm font-semibold tabular-nums text-on-surface'
        }
      >
        {value}
      </div>
    </div>
  );
}

/**
 * Full breakdown read-only modal for a purchase restock batch (variations + Google Sheet F–Z cost breakdown).
 * Strictly view-only: no actions can be triggered from a product's purchase view.
 */
export default function PurchaseDetailModal({
  purchase,
  defaultPricing,
  onClose,
}: {
  purchase: PurchaseDetailRecord | null;
  defaultPricing: { marketing_cost_pct: number; profit_margin_1_pct: number; profit_margin_2_pct: number };
  onClose: () => void;
}) {
  if (!purchase) return null;

  const orderStatus = String(purchase.order_status || (purchase.status === 'cancelled' ? 'cancelled' : 'received')).toLowerCase();
  const isCancelled = String(purchase.status || 'active').toLowerCase() === 'cancelled' || orderStatus === 'cancelled';
  const isOrderedOnly = !isCancelled && orderStatus === 'ordered';
  const orderedQty = Number(purchase.ordered_qty) > 0 ? Number(purchase.ordered_qty) : Number(purchase.qty) || 0;
  const qtyVariance = Number(purchase.qty_variance ?? ((Number(purchase.qty) || 0) - orderedQty));
  const mktPct = Number(purchase.marketing_pct ?? defaultPricing.marketing_cost_pct);
  const pm1Pct = Number(purchase.profit_margin_1_pct ?? defaultPricing.profit_margin_1_pct);
  const pm2Pct = Number(purchase.profit_margin_2_pct ?? defaultPricing.profit_margin_2_pct);
  const items = Array.isArray(purchase.items) ? purchase.items : [];
  const payments = Array.isArray(purchase.payments) ? purchase.payments : [];
  const adjustments = Array.isArray(purchase.qty_adjustments) ? purchase.qty_adjustments : [];
  const supplierBill = Number(purchase.supplier_bill ?? ((Number(purchase.product_price_total) || 0) + (Number(purchase.cn_courier_cost) || 0)));
  const paidTotal = Number(purchase.paid_total || 0);
  const refundedTotal = Number(purchase.refunded_total || 0);
  const dueAmount = Number(purchase.due_amount ?? (isCancelled ? 0 : Math.max(0, supplierBill - (paidTotal - refundedTotal))));
  const refundDue = Number(purchase.refund_due || 0);

  return (
    <Modal
      open={Boolean(purchase)}
      onClose={onClose}
      size="xl"
      title={
        <div className="flex flex-wrap items-center gap-2.5">
          <ProductThumb src={purchase.thumbnail_url} alt={purchase.product_name} size="sm" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="ui-kbd-id text-primary">{purchase.order_code || `#${purchase.id}`}</span>
              {isCancelled ? (
                <Badge tone="error" dot>Cancelled</Badge>
              ) : isOrderedOnly ? (
                <Badge tone="warning" dot>Ordered (Pending Receive)</Badge>
              ) : (
                <Badge tone="success" dot>Received</Badge>
              )}
              {!isCancelled && qtyVariance !== 0 && (
                <Badge tone={qtyVariance < 0 ? 'warning' : 'info'}>
                  {qtyVariance < 0 ? `Short ${Math.abs(qtyVariance)} pcs` : `Extra +${qtyVariance} pcs`}
                </Badge>
              )}
              <Badge tone={Boolean(purchase.synced_to_mysql) && !isCancelled ? 'primary' : 'neutral'}>
                {isCancelled
                  ? Boolean(purchase.synced_to_mysql)
                    ? 'Stock reversed'
                    : 'Not synced'
                  : Boolean(purchase.synced_to_mysql)
                    ? 'Stock synced'
                    : 'Pending stock sync'}
              </Badge>
            </div>
            <p className="mt-0.5 truncate text-xs font-normal text-on-surface-variant">{purchase.product_name}</p>
          </div>
        </div>
      }
      footer={
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5">
        {isCancelled && (
          <div className="rounded-xl border border-error/30 bg-error-soft/40 p-3 text-xs text-error">
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
              <span>Purchase Cancelled {purchase.cancelled_at ? `(${String(purchase.cancelled_at).slice(0, 10)})` : ''}</span>
              {refundDue > 0 ? (
                <span>Refund Due from Supplier: {money2(refundDue)}</span>
              ) : refundedTotal > 0 ? (
                <span>Refunded: {money2(refundedTotal)}</span>
              ) : null}
            </div>
            {purchase.cancel_reason && (
              <p className="mt-1 text-on-surface-variant">Reason: {purchase.cancel_reason}</p>
            )}
          </div>
        )}

        {/* Top Meta Strip */}
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs sm:grid-cols-5">
          <div>
            <span className="block text-on-surface-muted">Purchase date</span>
            <span className="font-semibold tabular-nums text-on-surface">{purchase.purchase_date}</span>
          </div>
          <div>
            <span className="block text-on-surface-muted">Supplier / market</span>
            <span className="font-semibold text-on-surface">{purchase.supplier || 'Direct Supplier'}</span>
          </div>
          <div>
            <span className="block text-on-surface-muted">Qty (Ord → Rec)</span>
            <span className="font-semibold tabular-nums text-on-surface">
              {qtyVariance !== 0 ? `${orderedQty} → ${purchase.qty} pcs` : `${purchase.qty} pcs`}
            </span>
          </div>
          <div>
            <span className="block text-on-surface-muted">Supplier Bill</span>
            <span className="font-semibold tabular-nums text-on-surface">{money2(isCancelled ? 0 : supplierBill)}</span>
          </div>
          <div>
            <span className="block text-on-surface-muted">Payment Status</span>
            <span
              className={
                refundDue > 0
                  ? 'font-bold tabular-nums text-info'
                  : dueAmount > 0
                    ? 'font-bold tabular-nums text-warning'
                    : 'font-bold tabular-nums text-success'
              }
            >
              {refundDue > 0
                ? `Refund Due ${money2(refundDue)}`
                : dueAmount > 0
                  ? `Due ${money2(dueAmount)}`
                  : paidTotal > 0 || refundedTotal > 0
                    ? 'Settled'
                    : isCancelled
                      ? 'Cancelled'
                      : `Unpaid ${money2(supplierBill)}`}
            </span>
          </div>
        </div>

        {/* Variation Quantities */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
            Variation breakdown
          </p>
          {items.length > 0 ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((it, idx) => (
                <div
                  key={`${it.stock_id ?? 'v'}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="block truncate font-medium text-on-surface">{it.variation || 'Standard'}</span>
                    {it.sku && <span className="font-mono text-[11px] text-on-surface-muted">{it.sku}</span>}
                  </div>
                  <Badge tone="primary">{it.qty} pcs</Badge>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface-variant">
              {purchase.variation || 'Standard'} — <span className="font-semibold text-on-surface">{purchase.qty} pcs</span>
            </div>
          )}
        </div>

        {/* Group 1: Product & China Shipping */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
            Product & China Shipping (F–M)
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCell label="Rate / Pcs (F)" value={formatBDT(purchase.rate_per_pcs ?? purchase.unit_cost)} />
            <MetricCell label="Qty (G)" value={`${purchase.qty} pcs`} />
            <MetricCell label="Product Price (H = F×G)" value={formatBDT(purchase.product_price_total || 0)} />
            <MetricCell
              label="Offer / Discount"
              value={
                Number(purchase.discount_amount || 0) > 0
                  ? `-${formatBDT(purchase.discount_amount || 0)} (Net ${formatBDT(Math.max(0, (Number(purchase.product_price_total) || 0) - (Number(purchase.discount_amount) || 0)))})`
                  : '৳0'
              }
            />
            <MetricCell label="CN Local Courier (I)" value={formatBDT(purchase.cn_courier_cost || 0)} />
            <MetricCell label="Weight kg (J)" value={`${purchase.weight || 0} kg`} />
            <MetricCell label="Shipping Rate (K)" value={formatBDT(purchase.shipping_rate || 0)} />
            <MetricCell label="Shipping Total (L = J×K)" value={formatBDT(purchase.shipping_cost_total || 0)} />
            <MetricCell label="Shipping / Pc (M)" value={money2(purchase.shipping_cost_per_product)} />
          </div>
        </div>

        {/* Group 2: BD Local, Packaging & Charges */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
            BD Local, Packaging, Charges & Marketing (N–U)
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCell label="BD Transport Total (O)" value={formatBDT(purchase.bd_transport_total || 0)} />
            <MetricCell label="BD Transport / Pc (N)" value={money2(purchase.bd_transport_per_pc)} />
            <MetricCell label="Packaging / Pc (P)" value={formatBDT(purchase.packaging_per_pc || 0)} />
            <MetricCell label="Pkg Total (Q = P×G)" value={formatBDT(purchase.packaging_total || 0)} />
            <MetricCell label="Platform Charge / Pc (R)" value={formatBDT(purchase.platform_charge_per_pc || 0)} />
            <MetricCell label="Demurrage / Pc (S)" value={formatBDT(purchase.demurrage_charge_per_pc || 0)} />
            <MetricCell label={`Marketing / Pc ${mktPct}% (T)`} value={money2(purchase.marketing_cost_per_product)} />
            <MetricCell label="Marketing Total (U)" value={money2(purchase.marketing_total)} />
          </div>
        </div>

        {/* Group 3: Cost, Profit Margins & Selling Price */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
            Final Cost, Profit Margins & Selling Price (V–Z)
          </p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <MetricCell label="Sub-Total (V)" value={money2(purchase.sub_total || purchase.total_cost)} />
            <MetricCell
              label="Cost / Pc (W = V/G)"
              value={money2(purchase.final_per_product_cost || purchase.unit_cost)}
              highlight="primary"
            />
            <MetricCell label={`Margin ${pm1Pct}% (X)`} value={money2(purchase.profit_margin_25)} />
            <MetricCell label={`Margin ${pm2Pct}% (Y)`} value={money2(purchase.profit_margin_28)} />
            <MetricCell
              label="Final Price (Z)"
              value={formatBDT(purchase.final_price || 0)}
              highlight="success"
            />
          </div>
        </div>

        {/* Supplier Payments & Refunds History */}
        {payments.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
              Supplier payments & refunds ({payments.length})
            </p>
            <div className="overflow-hidden rounded-lg border border-outline-variant">
              <table className="ui-table text-xs">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Method</th>
                    <th>Note</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((pm) => {
                    const isRefund = String(pm.entry_type || 'payment').toLowerCase() === 'refund';
                    return (
                      <tr key={pm.id}>
                        <td className="tabular-nums text-on-surface-variant">{pm.payment_date}</td>
                        <td>
                          <Badge tone={isRefund ? 'info' : 'success'}>
                            {isRefund ? 'Refund Return' : 'Paid'}
                          </Badge>
                        </td>
                        <td className="uppercase text-on-surface-variant">{pm.payment_method || 'cash'}</td>
                        <td className="text-on-surface-variant">{pm.note || '—'}</td>
                        <td className={`num font-semibold ${isRefund ? 'text-info' : 'text-success'}`}>
                          {isRefund ? '+' : ''}{money2(pm.amount)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Qty Short / Excess Adjustment History */}
        {adjustments.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
              Received qty adjustments ({adjustments.length})
            </p>
            <div className="space-y-1.5">
              {adjustments.map((adj) => (
                <div
                  key={adj.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={adj.delta_qty < 0 ? 'warning' : 'info'}>
                      {adj.previous_qty} → {adj.new_qty} pcs ({adj.delta_qty > 0 ? `+${adj.delta_qty}` : adj.delta_qty})
                    </Badge>
                    <span className="text-on-surface-variant">{adj.reason || 'Received qty updated'}</span>
                  </div>
                  <span className="tabular-nums text-[11px] text-on-surface-muted">
                    {String(adj.created_at || '').slice(0, 10)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Remark / Note */}
        {purchase.note && (
          <div className="rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-on-surface-variant">Remark / Note: </span>
            <span className="text-on-surface">{purchase.note}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
