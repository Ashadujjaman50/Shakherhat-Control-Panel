import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, EmptyState, Field, InlineAlert, Modal, PageHeader, ProductThumb, SearchInput, StatCard, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';
import { calculatePurchaseCosts } from '../utils/purchaseCalculator.js';
import PurchaseDetailModal, { PurchaseDetailRecord } from '../components/PurchaseDetailModal.js';

interface CatalogVariation {
  stock_id: number;
  variant: string;
  sku?: string;
  qty: number;
}

interface CatalogProduct {
  id: number;
  name: string;
  variations?: CatalogVariation[];
}

interface QtyLineRow {
  stock_id: number | null;
  variation: string;
  sku: string;
  ordered_qty: number;
  current_qty: number;
  qty: string;
}

interface PurchaseLineItem extends PurchaseDetailRecord {
  id: number;
  po_id?: number | null;
  order_code?: string;
  purchase_date: string;
  product_id: number;
  product_name: string;
  variation: string;
  supplier: string;
  qty: number;
  unit_cost: number;
  total_cost: number;
  note: string;
}

interface PurchaseOrderGroup {
  id: number;
  is_legacy: boolean;
  po_code: string;
  supplier_name: string;
  purchase_date: string;
  status: 'ordered' | 'partial' | 'received' | 'cancelled' | string;
  note?: string;
  item_count: number;
  ordered_count: number;
  received_count: number;
  cancelled_count: number;
  total_ordered_qty: number;
  total_received_qty: number;
  total_bill: number;
  total_paid: number;
  total_refunded: number;
  total_due: number;
  total_refund_due: number;
  total_landed_cost: number;
  items: PurchaseLineItem[];
}

function numFmt(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  return `৳${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function Purchases() {
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();

  const [orders, setOrders] = useState<PurchaseOrderGroup[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [pricingConfig, setPricingConfig] = useState({
    marketing_cost_pct: 25,
    profit_margin_1_pct: 25,
    profit_margin_2_pct: 28,
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'ordered' | 'partial' | 'received' | 'due' | 'refund_due' | 'cancelled'>('all');
  const [search, setSearch] = useState('');
  const [viewItem, setViewItem] = useState<PurchaseLineItem | null>(null);

  // Receive OR Adjust Qty Modal state (shared structure cleanly handles both 'receive' and 'adjust')
  const [qtyModalMode, setQtyModalMode] = useState<'receive' | 'adjust'>('receive');
  const [qtyTarget, setQtyTarget] = useState<PurchaseLineItem | null>(null);
  const [qtyRows, setQtyRows] = useState<QtyLineRow[]>([]);
  const [qtyReason, setQtyReason] = useState('');
  const [qtySyncStock, setQtySyncStock] = useState(true);
  const [qtyRatePerPcs, setQtyRatePerPcs] = useState('');
  const [qtyDiscountAmt, setQtyDiscountAmt] = useState('');
  const [qtyCnCourier, setQtyCnCourier] = useState('');
  const [qtyWeight, setQtyWeight] = useState('');
  const [qtyShipRate, setQtyShipRate] = useState('');
  const [qtyBdCourier, setQtyBdCourier] = useState('');
  const [qtyBillMode, setQtyBillMode] = useState<'full_logistics' | 'product_only'>('full_logistics');
  const [qtyRecordRefund, setQtyRecordRefund] = useState(false);
  const [qtyRefundAmt, setQtyRefundAmt] = useState('');
  const [qtyRefundMethod, setQtyRefundMethod] = useState('cash');
  const [qtyRefundDate, setQtyRefundDate] = useState(() => getLocalDateString());
  const [savingQty, setSavingQty] = useState(false);

  // Cancel Specific Product Item Modal state
  const [cancelTarget, setCancelTarget] = useState<PurchaseLineItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReverseStock, setCancelReverseStock] = useState(true);
  const [cancelRefundAmt, setCancelRefundAmt] = useState('');
  const [cancelRefundMethod, setCancelRefundMethod] = useState('cash');
  const [cancelRefundDate, setCancelRefundDate] = useState(() => getLocalDateString());
  const [cancelRefundNote, setCancelRefundNote] = useState('');
  const [cancelRecordPriorPayment, setCancelRecordPriorPayment] = useState(true);
  const [savingCancel, setSavingCancel] = useState(false);

  // Check-mark PO Payment / Refund Modal state
  const [payOrderTarget, setPayOrderTarget] = useState<PurchaseOrderGroup | null>(null);
  const [payType, setPayType] = useState<'payment' | 'refund'>('payment');
  const [checkedItemIds, setCheckedItemIds] = useState<number[]>([]);
  const [itemAllocAmounts, setItemAllocAmounts] = useState<Record<number, string>>({});
  const [payMethod, setPayMethod] = useState('cash');
  const [payDate, setPayDate] = useState(() => getLocalDateString());
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const loadOrders = async () => {
    try {
      const res = await fetch('/api/purchases/orders');
      const d = await res.json();
      const list: PurchaseOrderGroup[] = d.orders || [];
      setOrders(list);
      setCatalogProducts(d.catalog_products || []);
      if (d.pricing_config) {
        setPricingConfig({
          marketing_cost_pct: Number(d.pricing_config.marketing_cost_pct ?? 25),
          profit_margin_1_pct: Number(d.pricing_config.profit_margin_1_pct ?? 25),
          profit_margin_2_pct: Number(d.pricing_config.profit_margin_2_pct ?? 28),
        });
      }
      setPayOrderTarget((prev) => (prev ? list.find((o) => o.id === prev.id) || null : null));
    } catch {
      toast('Failed to load purchase orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const stats = useMemo(() => {
    let pendingItems = 0;
    let pendingUnits = 0;
    let receivedSpend = 0;
    let receivedUnits = 0;
    let totalDue = 0;
    let totalRefundDue = 0;

    for (const po of orders) {
      for (const it of po.items) {
        const st = String(it.order_status || (it.status === 'cancelled' ? 'cancelled' : 'received')).toLowerCase();
        if (st !== 'cancelled') {
          if (st === 'ordered') {
            pendingItems += 1;
            pendingUnits += Number(it.ordered_qty || it.qty) || 0;
          } else {
            receivedSpend += Number(it.sub_total || it.total_cost) || 0;
            receivedUnits += Number(it.qty) || 0;
          }
          totalDue += Number(it.due_amount) || 0;
        }
        totalRefundDue += Number(it.refund_due) || 0;
      }
    }
    return { pendingItems, pendingUnits, receivedSpend, receivedUnits, totalDue, totalRefundDue };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((po) => {
      if (statusFilter === 'ordered' && po.status !== 'ordered') return false;
      if (statusFilter === 'partial' && po.status !== 'partial') return false;
      if (statusFilter === 'received' && po.status !== 'received') return false;
      if (statusFilter === 'cancelled' && po.status !== 'cancelled') return false;
      if (statusFilter === 'due' && po.total_due <= 0) return false;
      if (statusFilter === 'refund_due' && po.total_refund_due <= 0) return false;

      if (!q) return true;
      return (
        po.po_code.toLowerCase().includes(q) ||
        po.supplier_name.toLowerCase().includes(q) ||
        String(po.note || '').toLowerCase().includes(q) ||
        po.items.some(
          (it) =>
            String(it.order_code || '').toLowerCase().includes(q) ||
            it.product_name.toLowerCase().includes(q) ||
            String(it.variation || '').toLowerCase().includes(q)
        )
      );
    });
  }, [orders, statusFilter, search]);

  // --- Receive or Adjust Qty Modal ---
  const openQtyModal = (item: PurchaseLineItem, mode: 'receive' | 'adjust') => {
    const prod = catalogProducts.find((c) => Number(c.id) === Number(item.product_id));
    const currentItems = Array.isArray(item.items) ? item.items : [];
    const orderedItems =
      Array.isArray(item.ordered_items) && item.ordered_items.length > 0 ? item.ordered_items : currentItems;
    const rows: QtyLineRow[] = [];
    const matchedKeys = new Set<string>();
    const keyFor = (sid?: number | null, varName?: string) =>
      sid ? `sid:${sid}` : `var:${String(varName || '').trim().toLowerCase()}`;

    if (prod?.variations && prod.variations.length > 0) {
      for (const v of prod.variations) {
        const cur = currentItems.find(
          (it) =>
            (it.stock_id && Number(it.stock_id) === Number(v.stock_id)) ||
            String(it.variation || '').trim().toLowerCase() === v.variant.trim().toLowerCase()
        );
        const ord = orderedItems.find(
          (it) =>
            (it.stock_id && Number(it.stock_id) === Number(v.stock_id)) ||
            String(it.variation || '').trim().toLowerCase() === v.variant.trim().toLowerCase()
        );
        matchedKeys.add(keyFor(v.stock_id, v.variant));
        const curQ = Number(cur?.qty || 0);
        rows.push({
          stock_id: v.stock_id,
          variation: v.variant,
          sku: v.sku || '',
          ordered_qty: Number(ord?.qty || curQ),
          current_qty: curQ,
          qty: curQ > 0 ? String(curQ) : '',
        });
      }
    }

    for (const cur of currentItems) {
      const k = keyFor(cur.stock_id, cur.variation);
      if (matchedKeys.has(k)) continue;
      matchedKeys.add(k);
      const ord = orderedItems.find((it) => keyFor(it.stock_id, it.variation) === k);
      const curQ = Number(cur.qty || 0);
      rows.push({
        stock_id: cur.stock_id ?? null,
        variation: cur.variation || 'Standard',
        sku: cur.sku || '',
        ordered_qty: Number(ord?.qty || curQ),
        current_qty: curQ,
        qty: curQ > 0 ? String(curQ) : '',
      });
    }

    if (rows.length === 0) {
      rows.push({
        stock_id: null,
        variation: item.variation || 'Standard',
        sku: '',
        ordered_qty: Number(item.ordered_qty || item.qty) || 0,
        current_qty: Number(item.qty) || 0,
        qty: String(Number(item.qty) || 0),
      });
    }

    setQtyModalMode(mode);
    setQtyTarget(item);
    setQtyRows(rows);
    setQtyReason(item.qty_adjustment_note || '');
    setQtySyncStock(mode === 'receive' ? true : Boolean(item.synced_to_mysql));
    setQtyRatePerPcs(String(Number(item.rate_per_pcs ?? item.unit_cost) || 0));
    setQtyDiscountAmt(String(Number(item.discount_amount || 0)));
    setQtyCnCourier(String(Number(item.cn_courier_cost || 0)));
    setQtyWeight(String(Number(item.weight || 0)));
    setQtyShipRate(String(Number(item.shipping_rate || 0)));
    setQtyBdCourier(String(Number(item.bd_transport_total || 0)));
    setQtyBillMode(item.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics');
    setQtyRecordRefund(false);
    setQtyRefundAmt('');
    setQtyRefundMethod('cash');
    setQtyRefundDate(getLocalDateString());
  };

  const qtyPreview = useMemo(() => {
    if (!qtyTarget) return null;
    const newQty = qtyRows.reduce((s, r) => s + Math.max(0, Math.floor(Number(r.qty) || 0)), 0);
    const oldQty = Number(qtyTarget.qty) || 0;
    const orderedQty = Number(qtyTarget.ordered_qty || oldQty) || 0;
    const calc = calculatePurchaseCosts({
      ratePerPcs: Number(qtyRatePerPcs) || 0,
      qty: newQty,
      discountAmount: Number(qtyDiscountAmt) || 0,
      cnCourierCost: Number(qtyCnCourier) || 0,
      weight: Number(qtyWeight) || 0,
      shippingRate: Number(qtyShipRate) || 0,
      bdTransportTotal: Number(qtyBdCourier) || 0,
      bdTransportPerPc: 0,
      packagingPerPc: qtyTarget.packaging_per_pc ?? 0,
      platformChargePerPc: qtyTarget.platform_charge_per_pc ?? 0,
      demurrageChargePerPc: qtyTarget.demurrage_charge_per_pc ?? 0,
      finalPrice: qtyTarget.final_price ?? 0,
      marketingPct: qtyTarget.marketing_pct ?? pricingConfig.marketing_cost_pct,
      profitMargin1Pct: qtyTarget.profit_margin_1_pct ?? pricingConfig.profit_margin_1_pct,
      profitMargin2Pct: qtyTarget.profit_margin_2_pct ?? pricingConfig.profit_margin_2_pct,
    });
    const newDefaultBill = qtyBillMode === 'product_only' ? calc.supplierBillProductOnly : calc.supplierBillFull;
    const netPaid = Number(qtyTarget.net_paid || 0);
    const remainingDueAfter = Math.max(0, Math.round((newDefaultBill - netPaid) * 100) / 100);
    const suggestedRefund = netPaid > newDefaultBill ? Math.round((netPaid - newDefaultBill) * 100) / 100 : 0;
    return {
      newQty,
      oldQty,
      orderedQty,
      deltaFromCurrent: newQty - oldQty,
      deltaFromOrdered: newQty - orderedQty,
      calc,
      newDefaultBill,
      netPaid,
      remainingDueAfter,
      suggestedRefund,
    };
  }, [
    qtyTarget,
    qtyRows,
    qtyRatePerPcs,
    qtyDiscountAmt,
    qtyCnCourier,
    qtyWeight,
    qtyShipRate,
    qtyBdCourier,
    qtyBillMode,
    pricingConfig,
  ]);

  const handleConfirmQtySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qtyTarget || !qtyPreview) return;
    if (qtyPreview.newQty <= 0) {
      toast('Quantity must be > 0. Use Cancel Product if this item did not arrive.');
      return;
    }

    setSavingQty(true);
    try {
      const activeItems = qtyRows
        .map((r) => ({
          stock_id: r.stock_id,
          variation: r.variation,
          sku: r.sku,
          qty: Math.max(0, Math.floor(Number(r.qty) || 0)),
        }))
        .filter((it) => it.qty > 0);

      const endpoint =
        qtyModalMode === 'receive'
          ? `/api/purchases/${qtyTarget.id}/receive`
          : `/api/purchases/${qtyTarget.id}/adjust-qty`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: activeItems,
          rate_per_pcs: qtyPreview.calc.ratePerPcs,
          discount_amount: qtyPreview.calc.discountAmount,
          cn_courier_cost: qtyPreview.calc.cnCourierCost,
          weight: qtyPreview.calc.weight,
          shipping_rate: qtyPreview.calc.shippingRate,
          bd_transport_total: qtyPreview.calc.bdTransportTotal,
          supplier_bill_mode: qtyBillMode,
          reason:
            qtyReason.trim() ||
            (qtyPreview.deltaFromOrdered < 0 ? 'Short quantity received' : qtyPreview.deltaFromOrdered > 0 ? 'Extra quantity received' : 'Received as ordered'),
          sync_mysql_stock: qtySyncStock,
          supplier_refund_amount: qtyRecordRefund ? Number(qtyRefundAmt) || 0 : 0,
          refund_method: qtyRefundMethod,
          refund_date: qtyRefundDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save quantity');

      setQtyTarget(null);
      await loadOrders();
      toast(
        qtyModalMode === 'receive'
          ? 'Received qty confirmed & added to MySQL stock.'
          : 'Received qty updated & synced.'
      );
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingQty(false);
    }
  };

  // --- Cancel Specific Product Modal ---
  const openCancelModal = (item: PurchaseLineItem) => {
    const netPaid = Math.max(0, Number(item.net_paid || 0));
    setCancelTarget(item);
    setCancelReason('');
    setCancelReverseStock(Boolean(item.synced_to_mysql));
    setCancelRefundAmt(netPaid > 0 ? String(netPaid) : '');
    setCancelRefundMethod('cash');
    setCancelRefundDate(getLocalDateString());
    setCancelRefundNote('');
    setCancelRecordPriorPayment(Number(item.paid_total || 0) <= 0);
  };

  const handleConfirmCancelProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setSavingCancel(true);
    try {
      const res = await fetch(`/api/purchases/${cancelTarget.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cancel_reason: cancelReason.trim(),
          reverse_mysql_stock: cancelReverseStock,
          refund_amount: Number(cancelRefundAmt) || 0,
          refund_method: cancelRefundMethod,
          refund_date: cancelRefundDate,
          refund_note: cancelRefundNote.trim() || cancelReason.trim() || 'Payment returned on product cancel',
          record_prior_payment_if_unpaid: cancelRecordPriorPayment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to cancel product item');

      setCancelTarget(null);
      await loadOrders();
      toast(`Cancelled "${cancelTarget.product_name}" and updated stock/refund.`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingCancel(false);
    }
  };

  // --- Check-mark PO Payment / Refund Modal ---
  const openPoPayModal = (po: PurchaseOrderGroup) => {
    setPayOrderTarget(po);
    const defaultType = po.total_refund_due > 0 && po.total_due <= 0 ? 'refund' : 'payment';
    setPayType(defaultType);
    const eligible = po.items.filter((it) =>
      defaultType === 'payment'
        ? String(it.order_status || '') !== 'cancelled' && Number(it.due_amount || 0) > 0
        : Number(it.refund_due || 0) > 0
    );
    const initChecked = eligible.map((it) => it.id);
    const allocs: Record<number, string> = {};
    for (const it of eligible) {
      allocs[it.id] = String(defaultType === 'payment' ? it.due_amount : it.refund_due);
    }
    setCheckedItemIds(initChecked);
    setItemAllocAmounts(allocs);
    setPayMethod('cash');
    setPayDate(getLocalDateString());
    setPayNote('');
  };

  const toggleCheckedPayItem = (item: PurchaseLineItem) => {
    setCheckedItemIds((prev) => {
      const exists = prev.includes(item.id);
      if (exists) return prev.filter((id) => id !== item.id);
      const defaultAmt = payType === 'payment' ? Number(item.due_amount || 0) : Number(item.refund_due || 0);
      setItemAllocAmounts((old) => ({
        ...old,
        [item.id]: old[item.id] ?? (defaultAmt > 0 ? String(defaultAmt) : ''),
      }));
      return [...prev, item.id];
    });
  };

  const totalCheckedAllocAmt = useMemo(() => {
    return Math.round(
      checkedItemIds.reduce((s, id) => s + Math.max(0, Number(itemAllocAmounts[id]) || 0), 0) * 100
    ) / 100;
  }, [checkedItemIds, itemAllocAmounts]);

  const handleConfirmPoBatchPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOrderTarget) return;
    const allocations = checkedItemIds
      .map((id) => ({ purchase_id: id, amount: Math.round((Number(itemAllocAmounts[id]) || 0) * 100) / 100 }))
      .filter((a) => a.amount > 0);

    if (allocations.length === 0) {
      toast('Please check-mark at least one product and enter an amount > 0.');
      return;
    }

    setSavingPay(true);
    try {
      const res = await fetch('/api/purchases/payments/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entry_type: payType,
          payment_method: payMethod,
          payment_date: payDate,
          note: payNote.trim(),
          allocations,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save payment');

      setPayOrderTarget(null);
      await loadOrders();
      toast(
        payType === 'refund'
          ? `Refund recorded for ${allocations.length} product(s).`
          : `Payment updated for ${allocations.length} product(s).`
      );
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingPay(false);
    }
  };

  const handleDeleteOrderLine = async (item: PurchaseLineItem) => {
    const ok = await confirm({
      title: `Delete "${item.product_name}" log entry?`,
      description: 'Only removes the log entry (does not alter MySQL stock). Use Cancel Item to reverse stock/refund.',
      confirmLabel: 'Delete log',
      destructive: true,
    });
    if (!ok) return;
    try {
      await fetch(`/api/purchases/${item.id}`, { method: 'DELETE' });
      await loadOrders();
      toast('Purchase entry removed.');
    } catch {
      toast('Failed to delete entry.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases & Purchase Orders"
        description="Manage Supplier-wise Purchase Orders: confirm received quantities to add MySQL stock, cancel specific products with refunds, and pay by check-marking products."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" iconLeft="receipt_long" onClick={() => navigate('/product-history')}>
              Product History
            </Button>
            <Button variant="outline" size="sm" iconLeft="store" onClick={() => navigate('/suppliers')}>
              Suppliers Ledger
            </Button>
            <Button variant="primary" size="sm" iconLeft="add_box" onClick={() => navigate('/product-purchase')}>
              Create Purchase Order
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Pending Receive (Ordered)"
          icon="pending_actions"
          tone={stats.pendingItems > 0 ? 'warning' : 'neutral'}
          emphasis
          loading={loading}
          value={`${stats.pendingItems} items`}
          hint={`${stats.pendingUnits.toLocaleString()} pcs awaiting arrival`}
        />
        <StatCard
          label="Received Spend (V)"
          icon="inventory_2"
          tone="primary"
          loading={loading}
          value={formatBDT(stats.receivedSpend)}
          hint={`${stats.receivedUnits.toLocaleString()} pcs in stock`}
        />
        <StatCard
          label="Supplier Due Balance"
          icon="payments"
          tone={stats.totalDue > 0 ? 'warning' : 'success'}
          loading={loading}
          value={formatBDT(stats.totalDue)}
        />
        <StatCard
          label="Refund Due from Suppliers"
          icon="assignment_return"
          tone={stats.totalRefundDue > 0 ? 'info' : 'neutral'}
          loading={loading}
          value={formatBDT(stats.totalRefundDue)}
        />
      </div>

      {/* Filter & Search Bar */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Filter Purchase Orders"
              className="ui-input ui-input-sm !w-auto min-w-[165px]"
            >
              <option value="all">All Purchase Orders ({orders.length})</option>
              <option value="ordered">Ordered (Pending Receive)</option>
              <option value="partial">Partially Received</option>
              <option value="received">Received</option>
              <option value="due">Supplier Due</option>
              <option value="refund_due">Refund Due</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <span className="text-xs text-on-surface-muted tabular-nums">
              Showing {filteredOrders.length} {filteredOrders.length === 1 ? 'order' : 'orders'}
            </span>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by PO code, supplier, or product"
            size="sm"
            className="sm:w-72"
          />
        </div>
      </Card>

      {/* Supplier-wise Purchase Order Cards */}
      {loading ? (
        <Card className="p-6 text-xs text-on-surface-muted">Loading purchase orders…</Card>
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon="inventory_2"
          title={orders.length === 0 ? 'No Purchase Orders yet' : 'No matching Purchase Orders'}
          description="Create a Supplier-wise Purchase Order by check-marking products and entering variation quantities."
          action={
            orders.length === 0 ? (
              <Button variant="primary" size="sm" iconLeft="add_box" onClick={() => navigate('/product-purchase')}>
                Create Purchase Order
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((po) => {
            const poBadgeTone =
              po.status === 'cancelled'
                ? 'error'
                : po.status === 'ordered'
                  ? 'warning'
                  : po.status === 'partial'
                    ? 'info'
                    : 'success';

            return (
              <Card key={`${po.is_legacy ? 'leg' : 'po'}-${po.id}`} className="overflow-hidden">
                {/* PO Header */}
                <div className="flex flex-col gap-3 border-b border-outline-variant bg-surface-container-low px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="ui-kbd-id text-sm font-bold text-primary">{po.po_code}</span>
                    <Badge tone={poBadgeTone} dot>
                      {po.status === 'ordered'
                        ? 'Ordered (Pending Receive)'
                        : po.status === 'partial'
                          ? 'Partially Received'
                          : po.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Received'}
                    </Badge>
                    <span className="text-xs font-semibold text-on-surface">{po.supplier_name}</span>
                    <span className="text-xs tabular-nums text-on-surface-muted">· {po.purchase_date}</span>
                    <span className="text-xs text-on-surface-muted">· {po.item_count} {po.item_count === 1 ? 'product' : 'products'}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {po.total_refund_due > 0 ? (
                      <Badge tone="info">Refund Due {formatBDT(po.total_refund_due)}</Badge>
                    ) : po.total_due > 0 ? (
                      <Badge tone="warning">Due {formatBDT(po.total_due)}</Badge>
                    ) : po.total_bill > 0 ? (
                      <Badge tone="success">Paid {formatBDT(po.total_paid)}</Badge>
                    ) : null}
                    <Button
                      variant="outline"
                      size="xs"
                      iconLeft="payments"
                      onClick={() => openPoPayModal(po)}
                    >
                      {po.total_refund_due > 0 && po.total_due <= 0 ? 'Receive Refund' : 'Pay Order'}
                    </Button>
                  </div>
                </div>

                {/* PO Product Line Items */}
                <div className="custom-scrollbar overflow-x-auto">
                  <table className="ui-table min-w-[1120px] text-xs">
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Product</th>
                        <th>Variations</th>
                        <th>Item Status</th>
                        <th className="num">Ordered</th>
                        <th className="num">Received</th>
                        <th className="num">Cost/Pc (W)</th>
                        <th className="num">Supplier Bill</th>
                        <th>Payment</th>
                        <th className="text-right">Item Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {po.items.map((item) => {
                        const st = String(
                          item.order_status || (item.status === 'cancelled' ? 'cancelled' : 'received')
                        ).toLowerCase();
                        const isCancelled = st === 'cancelled' || String(item.status || 'active') === 'cancelled';
                        const isOrdered = !isCancelled && st === 'ordered';
                        const orderedQty = Number(item.ordered_qty) > 0 ? Number(item.ordered_qty) : Number(item.qty) || 0;
                        const qtyVar = Number(item.qty_variance ?? ((Number(item.qty) || 0) - orderedQty));

                        return (
                          <tr
                            key={item.id}
                            className={cx('transition-colors hover:bg-surface-hover', isCancelled && 'opacity-65')}
                          >
                            <td className="ui-kbd-id whitespace-nowrap font-semibold text-primary">
                              <span className={cx(isCancelled && 'line-through text-on-surface-muted')}>
                                {item.order_code || po.po_code || `#${item.id}`}
                              </span>
                            </td>
                            <td>
                              <div className="flex items-center gap-2.5">
                                <ProductThumb src={item.thumbnail_url} alt={item.product_name} size="sm" />
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => navigate(`/product-history/${item.product_id}`)}
                                    title="Open isolated Product Purchase History"
                                    className="max-w-[230px] truncate text-left font-semibold text-on-surface hover:text-primary hover:underline"
                                  >
                                    {item.product_name}
                                  </button>
                                </div>
                              </div>
                            </td>
                            <td className="max-w-[180px] truncate text-on-surface-variant" title={item.variation || 'Standard'}>
                              {item.variation || 'Standard'}
                            </td>
                            <td>
                              {isCancelled ? (
                                <Badge tone="error">Cancelled</Badge>
                              ) : isOrdered ? (
                                <Badge tone="warning">Ordered</Badge>
                              ) : (
                                <Badge tone="success">Received</Badge>
                              )}
                            </td>
                            <td className="num tabular-nums">{orderedQty} pcs</td>
                            <td className="num whitespace-nowrap tabular-nums">
                              {isOrdered ? (
                                <span className="text-on-surface-muted">Pending</span>
                              ) : isCancelled ? (
                                <span className="line-through text-on-surface-muted">{item.qty} pcs</span>
                              ) : (
                                <span className="font-semibold">
                                  {item.qty} pcs
                                  {qtyVar !== 0 && (
                                    <span className={cx('ml-1 text-[10.5px]', qtyVar < 0 ? 'text-warning' : 'text-info')}>
                                      ({qtyVar > 0 ? `+${qtyVar}` : qtyVar})
                                    </span>
                                  )}
                                </span>
                              )}
                            </td>
                            <td className="num font-bold text-primary">
                              {numFmt(item.final_per_product_cost || item.unit_cost)}
                            </td>
                            <td className={cx('num font-semibold', isCancelled && 'line-through text-on-surface-muted')}>
                              {formatBDT(item.supplier_bill || 0)}
                            </td>
                            <td className="whitespace-nowrap">
                              {Number(item.refund_due || 0) > 0 ? (
                                <Badge tone="info">Refund Due {formatBDT(item.refund_due || 0)}</Badge>
                              ) : isCancelled ? (
                                Number(item.refunded_total || 0) > 0 ? (
                                  <Badge tone="success">Refunded {formatBDT(item.refunded_total || 0)}</Badge>
                                ) : (
                                  <span className="text-on-surface-muted">—</span>
                                )
                              ) : Number(item.due_amount || 0) > 0 ? (
                                <Badge tone="warning">Due {formatBDT(item.due_amount || 0)}</Badge>
                              ) : (
                                <Badge tone="success">Paid</Badge>
                              )}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                {isOrdered && (
                                  <Button
                                    variant="primary"
                                    size="xs"
                                    iconLeft="check_circle"
                                    title="Confirm received qty & add stock to MySQL"
                                    onClick={() => openQtyModal(item, 'receive')}
                                  >
                                    Receive Qty
                                  </Button>
                                )}
                                {!isCancelled && !isOrdered && (
                                  <Button
                                    variant="outline"
                                    size="xs"
                                    iconLeft="inventory_2"
                                    title="Adjust received qty (short / excess)"
                                    onClick={() => openQtyModal(item, 'adjust')}
                                  >
                                    Adjust Qty
                                  </Button>
                                )}
                                {!isCancelled && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    iconOnly
                                    iconLeft="cancel"
                                    title="Cancel only this product & process refund"
                                    onClick={() => openCancelModal(item)}
                                    className="hover:!text-error"
                                  />
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  iconOnly
                                  iconLeft="visibility"
                                  title="Inspect read-only purchase detail"
                                  onClick={() => setViewItem(item)}
                                />
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  iconOnly
                                  iconLeft="delete"
                                  title="Delete log entry"
                                  onClick={() => handleDeleteOrderLine(item)}
                                  className="hover:!text-error"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Strictly Read-Only Purchase Detail Modal (Zero actions inside) */}
      <PurchaseDetailModal
        purchase={viewItem}
        defaultPricing={pricingConfig}
        onClose={() => setViewItem(null)}
      />

      {/* Receive & Confirm Qty OR Post-Receipt Adjust Qty Modal */}
      <Modal
        open={Boolean(qtyTarget)}
        onClose={() => !savingQty && setQtyTarget(null)}
        as="form"
        onSubmit={handleConfirmQtySubmit}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name={qtyModalMode === 'receive' ? 'check_circle' : 'inventory_2'} size={18} className="text-primary" />
            <span>
              {qtyModalMode === 'receive' ? 'Receive & Confirm Qty (Sync to MySQL)' : 'Adjust Received Qty (Short / Excess)'} —{' '}
              {qtyTarget?.order_code || `#${qtyTarget?.id}`}
            </span>
          </span>
        }
        description={qtyTarget?.product_name}
        footer={
          <>
            <Button variant="outline" onClick={() => setQtyTarget(null)} disabled={savingQty}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={savingQty} loadingText="Saving…">
              {qtyModalMode === 'receive' ? 'Confirm Receive & Add Stock' : 'Save Received Qty'}
            </Button>
          </>
        }
      >
        {qtyTarget && qtyPreview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-on-surface-muted">Originally Ordered</span>
                <span className="font-bold tabular-nums text-on-surface">{qtyPreview.orderedQty} pcs</span>
              </div>
              <div>
                <span className="block text-on-surface-muted">Actual Received Total</span>
                <span
                  className={cx(
                    'font-bold tabular-nums',
                    qtyPreview.deltaFromOrdered < 0
                      ? 'text-warning'
                      : qtyPreview.deltaFromOrdered > 0
                        ? 'text-info'
                        : 'text-success'
                  )}
                >
                  {qtyPreview.newQty} pcs{' '}
                  {qtyPreview.deltaFromOrdered !== 0 &&
                    `(${qtyPreview.deltaFromOrdered > 0 ? `+${qtyPreview.deltaFromOrdered} extra` : `${qtyPreview.deltaFromOrdered} short`})`}
                </span>
              </div>
              <div>
                <span className="block text-on-surface-muted">Updated Supplier Bill</span>
                <span className="font-bold tabular-nums text-on-surface">{numFmt(qtyPreview.newDefaultBill)}</span>
                {qtyPreview.netPaid > 0 && (
                  <span className="block text-[10.5px] text-on-surface-variant">
                    Paid {formatBDT(qtyPreview.netPaid)} · Due {formatBDT(qtyPreview.remainingDueAfter)}
                  </span>
                )}
              </div>
              <div>
                <span className="block text-on-surface-muted">Updated Cost / Pc (W)</span>
                <span className="font-bold tabular-nums text-primary">{numFmt(qtyPreview.calc.finalPerProductCost)}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-[minmax(0,1fr)_80px_110px] items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-on-surface-muted">
                <span>Variation</span>
                <span className="text-right">Ordered</span>
                <span className="text-right">Received *</span>
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {qtyRows.map((row, idx) => (
                  <div
                    key={`${row.stock_id ?? 'var'}-${idx}`}
                    className="grid grid-cols-[minmax(0,1fr)_80px_110px] items-center gap-2 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="block truncate font-medium text-on-surface">{row.variation || 'Standard'}</span>
                      {row.sku && <span className="font-mono text-[10.5px] text-on-surface-muted">{row.sku}</span>}
                    </div>
                    <span className="text-right tabular-nums text-on-surface-variant">{row.ordered_qty}</span>
                    <input
                      type="number"
                      min={0}
                      value={row.qty}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^\d]/g, '');
                        setQtyRows((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: val } : r)));
                      }}
                      className="ui-input ui-input-sm text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Arrival Charges & Offer Update (e.g. Shipping, CN Courier, BD Courier, Offer) */}
            <div className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-on-surface">Arrival Invoice Charges & Offer</span>
                <select
                  value={qtyBillMode}
                  onChange={(e) =>
                    setQtyBillMode(e.target.value === 'product_only' ? 'product_only' : 'full_logistics')
                  }
                  className="ui-input ui-input-sm !w-auto"
                >
                  <option value="full_logistics">Full Invoice: Net + CN + Ship + BD (SkyBuy)</option>
                  <option value="product_only">Product + CN Only</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <Field label="Rate / Pc (F)" htmlFor="qty-rate-f">
                  <input
                    id="qty-rate-f"
                    type="number"
                    step="0.01"
                    min={0}
                    value={qtyRatePerPcs}
                    onChange={(e) => setQtyRatePerPcs(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="Offer / Discount (৳)" htmlFor="qty-disc-amt">
                  <input
                    id="qty-disc-amt"
                    type="number"
                    step="0.01"
                    min={0}
                    value={qtyDiscountAmt}
                    onChange={(e) => setQtyDiscountAmt(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="CN Local Courier (I)" htmlFor="qty-cn-i">
                  <input
                    id="qty-cn-i"
                    type="number"
                    step="0.01"
                    min={0}
                    value={qtyCnCourier}
                    onChange={(e) => setQtyCnCourier(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="Weight kg (J)" htmlFor="qty-wt-j">
                  <input
                    id="qty-wt-j"
                    type="number"
                    step="0.001"
                    min={0}
                    value={qtyWeight}
                    onChange={(e) => setQtyWeight(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="Shipping Rate (K)" htmlFor="qty-ship-k">
                  <input
                    id="qty-ship-k"
                    type="number"
                    step="0.01"
                    min={0}
                    value={qtyShipRate}
                    onChange={(e) => setQtyShipRate(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="BD Courier / Trans (O)" htmlFor="qty-bd-o">
                  <input
                    id="qty-bd-o"
                    type="number"
                    step="0.01"
                    min={0}
                    value={qtyBdCourier}
                    onChange={(e) => setQtyBdCourier(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
              </div>
            </div>

            <Field label="Note / Discrepancy reason" htmlFor="qty-reason">
              <input
                id="qty-reason"
                type="text"
                value={qtyReason}
                onChange={(e) => setQtyReason(e.target.value)}
                placeholder="e.g. Received complete / 2 pcs short on carton"
                className="ui-input"
              />
            </Field>

            <label className="flex items-start gap-2.5 rounded-lg border border-outline-variant p-3 text-xs text-on-surface-variant">
              <input
                type="checkbox"
                checked={qtySyncStock}
                onChange={(e) => setQtySyncStock(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {qtyModalMode === 'receive'
                  ? `Add ${qtyPreview.newQty} pcs to MySQL variation stock now`
                  : `Adjust MySQL variation stock by difference (${qtyPreview.deltaFromCurrent > 0 ? `+${qtyPreview.deltaFromCurrent}` : qtyPreview.deltaFromCurrent} pcs)`}
              </span>
            </label>

            {qtyPreview.deltaFromOrdered < 0 && (
              <div className="space-y-3 rounded-xl border border-info/30 bg-info-soft/20 p-3.5 text-xs">
                <label className="flex items-center justify-between gap-2 font-semibold text-on-surface">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={qtyRecordRefund}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setQtyRecordRefund(checked);
                        if (checked && !qtyRefundAmt) {
                          const estDiff = Math.abs(qtyPreview.deltaFromOrdered) * (Number(qtyTarget.rate_per_pcs) || 0);
                          setQtyRefundAmt(String(qtyPreview.suggestedRefund || estDiff || ''));
                        }
                      }}
                    />
                    <span>Record supplier refund for short quantity</span>
                  </span>
                  {qtyPreview.suggestedRefund > 0 && (
                    <Badge tone="info">Overpaid: {formatBDT(qtyPreview.suggestedRefund)}</Badge>
                  )}
                </label>

                {qtyRecordRefund && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Field label="Refund amount (৳)" htmlFor="qty-ref-amt">
                      <input
                        id="qty-ref-amt"
                        type="number"
                        step="0.01"
                        min={0}
                        value={qtyRefundAmt}
                        onChange={(e) => setQtyRefundAmt(e.target.value)}
                        className="ui-input ui-input-sm tabular-nums"
                      />
                    </Field>
                    <Field label="Method" htmlFor="qty-ref-method">
                      <select
                        id="qty-ref-method"
                        value={qtyRefundMethod}
                        onChange={(e) => setQtyRefundMethod(e.target.value)}
                        className="ui-input ui-input-sm"
                      >
                        <option value="cash">Cash</option>
                        <option value="bkash">bKash</option>
                        <option value="nagad">Nagad</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="adjustment">Supplier Credit</option>
                      </select>
                    </Field>
                    <Field label="Date" htmlFor="qty-ref-date">
                      <input
                        id="qty-ref-date"
                        type="date"
                        value={qtyRefundDate}
                        onChange={(e) => setQtyRefundDate(e.target.value)}
                        className="ui-input ui-input-sm tabular-nums"
                      />
                    </Field>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Cancel Specific Product Item Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => !savingCancel && setCancelTarget(null)}
        as="form"
        onSubmit={handleConfirmCancelProduct}
        size="md"
        title={
          <span className="inline-flex items-center gap-2 text-error">
            <Icon name="cancel" size={18} />
            <span>Cancel Product Item — {cancelTarget?.order_code || `#${cancelTarget?.id}`}</span>
          </span>
        }
        description={cancelTarget?.product_name}
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={savingCancel}>
              Keep Item
            </Button>
            <Button type="submit" variant="danger" iconLeft="cancel" isLoading={savingCancel} loadingText="Cancelling…">
              Confirm Cancel Item
            </Button>
          </>
        }
      >
        {cancelTarget && (
          <div className="space-y-4">
            <InlineAlert tone="warning" title="Single-product cancel">
              Only <strong>{cancelTarget.product_name}</strong> will be marked Cancelled; other products in this PO remain active.
              {Number(cancelTarget.net_paid || 0) > 0
                ? ` Net paid for this item: ${formatBDT(cancelTarget.net_paid || 0)}.`
                : ''}
            </InlineAlert>

            <Field label="Cancellation reason" htmlFor="can-item-reason">
              <input
                id="can-item-reason"
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Supplier short / item out of stock"
                className="ui-input"
              />
            </Field>

            {Boolean(cancelTarget.synced_to_mysql) && (
              <label className="flex items-start gap-2.5 rounded-lg border border-outline-variant p-3 text-xs text-on-surface-variant">
                <input
                  type="checkbox"
                  checked={cancelReverseStock}
                  onChange={(e) => setCancelReverseStock(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Deduct previously synced <strong>{cancelTarget.qty} pcs</strong> from MySQL stock
                </span>
              </label>
            )}

            <div className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3.5">
              <p className="text-xs font-semibold text-on-surface">Supplier Payment Return / Refund</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Refund amount (৳)" htmlFor="can-item-ref-amt">
                  <input
                    id="can-item-ref-amt"
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder="0"
                    value={cancelRefundAmt}
                    onChange={(e) => setCancelRefundAmt(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
                <Field label="Return method" htmlFor="can-item-ref-method">
                  <select
                    id="can-item-ref-method"
                    value={cancelRefundMethod}
                    onChange={(e) => setCancelRefundMethod(e.target.value)}
                    className="ui-input ui-input-sm"
                  >
                    <option value="cash">Cash</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="bank">Bank Transfer</option>
                    <option value="adjustment">Supplier Credit</option>
                  </select>
                </Field>
                <Field label="Return date" htmlFor="can-item-ref-date">
                  <input
                    id="can-item-ref-date"
                    type="date"
                    value={cancelRefundDate}
                    onChange={(e) => setCancelRefundDate(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
              </div>
              <Field label="Refund note" htmlFor="can-item-ref-note">
                <input
                  id="can-item-ref-note"
                  type="text"
                  value={cancelRefundNote}
                  onChange={(e) => setCancelRefundNote(e.target.value)}
                  placeholder="Optional reference"
                  className="ui-input ui-input-sm"
                />
              </Field>
              {Number(cancelTarget.paid_total || 0) <= 0 && Number(cancelRefundAmt) > 0 && (
                <label className="flex items-start gap-2 text-[11.5px] text-on-surface-variant">
                  <input
                    type="checkbox"
                    checked={cancelRecordPriorPayment}
                    onChange={(e) => setCancelRecordPriorPayment(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>Also log prior payment so supplier ledger balance stays balanced.</span>
                </label>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Check-mark Product Payment / Refund Modal for a PO */}
      <Modal
        open={Boolean(payOrderTarget)}
        onClose={() => !savingPay && setPayOrderTarget(null)}
        as="form"
        onSubmit={handleConfirmPoBatchPay}
        size="xl"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="payments" size={18} className="text-primary" />
            <span>PO Payment & Refund — {payOrderTarget?.po_code}</span>
          </span>
        }
        description={payOrderTarget ? `${payOrderTarget.supplier_name} · Check-mark products to update payment or receive refund` : undefined}
        footer={
          <>
            <Button variant="outline" onClick={() => setPayOrderTarget(null)} disabled={savingPay}>
              Close
            </Button>
            <Button
              type="submit"
              variant={payType === 'refund' ? 'primary' : 'success'}
              iconLeft="save"
              isLoading={savingPay}
              disabled={totalCheckedAllocAmt <= 0}
            >
              {payType === 'refund'
                ? `Record Refund (${formatBDT(totalCheckedAllocAmt)})`
                : `Record Payment (${formatBDT(totalCheckedAllocAmt)})`}
            </Button>
          </>
        }
      >
        {payOrderTarget && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-outline-variant bg-surface-container-low p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setPayType('payment');
                    const elig = payOrderTarget.items.filter(
                      (it) => String(it.order_status || '') !== 'cancelled' && Number(it.due_amount || 0) > 0
                    );
                    setCheckedItemIds(elig.map((i) => i.id));
                    const next: Record<number, string> = {};
                    for (const it of elig) next[it.id] = String(it.due_amount || 0);
                    setItemAllocAmounts(next);
                  }}
                  className={cx(
                    'rounded-md px-3 py-1.5 font-semibold transition-colors',
                    payType === 'payment' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                  )}
                >
                  Pay Supplier
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPayType('refund');
                    const elig = payOrderTarget.items.filter((it) => Number(it.refund_due || 0) > 0);
                    setCheckedItemIds(elig.map((i) => i.id));
                    const next: Record<number, string> = {};
                    for (const it of elig) next[it.id] = String(it.refund_due || 0);
                    setItemAllocAmounts(next);
                  }}
                  className={cx(
                    'rounded-md px-3 py-1.5 font-semibold transition-colors',
                    payType === 'refund' ? 'bg-info text-white' : 'text-on-surface-variant'
                  )}
                >
                  Receive Refund
                </button>
              </div>
              <Badge tone="primary">Selected Total: {formatBDT(totalCheckedAllocAmt)}</Badge>
            </div>

            {/* Product Checklist */}
            <div className="overflow-hidden rounded-xl border border-outline-variant">
              <table className="ui-table text-xs">
                <thead>
                  <tr>
                    <th className="w-10">Pick</th>
                    <th>Order ID</th>
                    <th>Product</th>
                    <th>Status</th>
                    <th className="num">Bill</th>
                    <th className="num">Paid</th>
                    <th className="num">{payType === 'refund' ? 'Refund Due' : 'Due'}</th>
                    <th className="num w-32">Amount (৳)</th>
                  </tr>
                </thead>
                <tbody>
                  {payOrderTarget.items.map((it) => {
                    const checked = checkedItemIds.includes(it.id);
                    const dueOrRefund = payType === 'refund' ? Number(it.refund_due || 0) : Number(it.due_amount || 0);
                    return (
                      <tr key={it.id} className={cx(checked && 'bg-primary-soft/25')}>
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCheckedPayItem(it)}
                            className="h-4 w-4 accent-primary"
                          />
                        </td>
                        <td className="ui-kbd-id whitespace-nowrap font-semibold text-primary">
                          {it.order_code || payOrderTarget.po_code || `#${it.id}`}
                        </td>
                        <td className="font-medium">{it.product_name}</td>
                        <td>
                          <Badge
                            tone={
                              it.order_status === 'cancelled'
                                ? 'error'
                                : it.order_status === 'ordered'
                                  ? 'warning'
                                  : 'success'
                            }
                          >
                            {it.order_status || 'received'}
                          </Badge>
                        </td>
                        <td className="num">{numFmt(it.supplier_bill || 0)}</td>
                        <td className="num">{numFmt(it.paid_total || 0)}</td>
                        <td className="num font-semibold">{numFmt(dueOrRefund)}</td>
                        <td className="num">
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            disabled={!checked}
                            value={checked ? itemAllocAmounts[it.id] ?? '' : ''}
                            onChange={(e) =>
                              setItemAllocAmounts((prev) => ({ ...prev, [it.id]: e.target.value }))
                            }
                            placeholder="0.00"
                            className="ui-input ui-input-sm text-right tabular-nums disabled:opacity-40"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Method" htmlFor="po-pay-method">
                <select
                  id="po-pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="ui-input ui-input-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="card">Card</option>
                  <option value="adjustment">Adjustment</option>
                </select>
              </Field>
              <Field label="Date" htmlFor="po-pay-date">
                <input
                  id="po-pay-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="ui-input ui-input-sm tabular-nums"
                />
              </Field>
              <Field label="Note" htmlFor="po-pay-note">
                <input
                  id="po-pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Optional reference"
                  className="ui-input ui-input-sm"
                />
              </Field>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
