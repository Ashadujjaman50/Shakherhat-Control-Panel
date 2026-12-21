import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, CourierLogo, EmptyState, Field, InlineAlert, Modal, PageHeader, ProductThumb, SearchInput, Skeleton, StatusBadge, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { QtyStepper } from '../components/ui/inputs.js';
import { formatBDT, getOrderCourierInfo, parseShippingAddress } from '../utils/orderHelpers.js';

interface ExchangeLineItem {
  key: string;
  order_detail_id: number | null;
  product_id: number;
  product_name: string;
  variation: string;
  sku: string;
  thumbnail_url: string | null;
  price: number;
  quantity: number;
  shipping_cost: number;
  tax: number;
  coupon_discount: number;
  available_stock?: number;
  available_variations?: string[];
  available_variation_stocks?: { variant: string; qty: number }[];
}

interface CatalogVariantOption {
  key: string;
  product_id: number;
  stock_id: number | null;
  name: string;
  variant: string;
  sku: string;
  price: number;
  qty: number;
  thumbnail_url: string | null;
}

export default function OrderExchange() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useFeedback();

  const [order, setOrder] = useState<any | null>(null);
  const [originalItems, setOriginalItems] = useState<ExchangeLineItem[]>([]);
  const [newItems, setNewItems] = useState<ExchangeLineItem[]>([]);
  const [pastExchanges, setPastExchanges] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [previousDiscount, setPreviousDiscount] = useState(0);
  const [newDiscountInput, setNewDiscountInput] = useState('');
  const [shippingCostInput, setShippingCostInput] = useState('');
  const [exchangeNote, setExchangeNote] = useState('');
  const [collectExtraNow, setCollectExtraNow] = useState(false);
  const [extraCollectedInput, setExtraCollectedInput] = useState('');
  const [extraPaymentMethod, setExtraPaymentMethod] = useState('cash');
  const [saving, setSaving] = useState(false);

  // Catalog search modal state (either replacing an existing row index or adding a new item)
  const [pickerTargetIdx, setPickerTargetIdx] = useState<number | 'add' | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [onlyStock, setOnlyStock] = useState(false);
  const [catalogVariants, setCatalogVariants] = useState<CatalogVariantOption[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const loadOrderData = async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [orderRes, itemsRes, exRes] = await Promise.all([
        fetch(`/api/orders/${encodeURIComponent(id)}`).then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.error || 'Order not found');
          return d;
        }),
        fetch(`/api/orders/${encodeURIComponent(id)}/items`).then((r) => r.json()),
        fetch(`/api/orders/${encodeURIComponent(id)}/exchanges`).then((r) => r.json()).catch(() => ({ exchanges: [] })),
      ]);

      const rawItems = Array.isArray(itemsRes?.items) ? itemsRes.items : [];
      const mapped: ExchangeLineItem[] = rawItems.map((it: any, idx: number) => {
        const qty = Math.max(1, Number(it.quantity) || 1);
        const lineTotal = Number(it.price) || 0;
        return {
          key: `orig-${it.id || idx}-${it.product_id}`,
          order_detail_id: it.id ? Number(it.id) : null,
          product_id: Number(it.product_id),
          product_name: String(it.product_name || `Product #${it.product_id}`),
          variation: String(it.variation || '').trim() || 'Standard',
          sku: String(it.sku || ''),
          thumbnail_url: it.thumbnail_url || null,
          price: qty > 0 ? Math.round((lineTotal / qty) * 100) / 100 : 0,
          quantity: qty,
          shipping_cost: Number(it.shipping_cost) || 0,
          tax: Number(it.tax) || 0,
          coupon_discount: Number(it.coupon_discount) || 0,
          available_stock: it.available_stock !== undefined ? Number(it.available_stock) : undefined,
          available_variations: Array.isArray(it.available_variations) ? it.available_variations : undefined,
          available_variation_stocks: Array.isArray(it.available_variation_stocks) ? it.available_variation_stocks : undefined,
        };
      });

      const prevSub = mapped.reduce((s, it) => s + it.price * it.quantity, 0);
      const prevTax = mapped.reduce((s, it) => s + (Number(it.tax) || 0), 0);
      const totalShip = mapped.reduce((s, it) => s + (Number(it.shipping_cost) || 0), 0);
      const prevGrand =
        orderRes?.grand_total !== undefined && orderRes?.grand_total !== null
          ? Number(orderRes.grand_total) || 0
          : prevSub + prevTax + totalShip;
      const orderCoupon = Number(orderRes?.coupon_discount) || 0;
      const itemCoupons = mapped.reduce((s, it) => s + (Number(it.coupon_discount) || 0), 0);
      const impliedDisc = Math.max(0, prevSub + prevTax + totalShip - prevGrand);
      const totalDisc = orderCoupon > 0 ? orderCoupon : impliedDisc > 0 ? impliedDisc : itemCoupons;

      setOrder(orderRes);
      setOriginalItems(mapped);
      setNewItems(mapped.map((m) => ({ ...m })));
      setPreviousDiscount(totalDisc);
      setNewDiscountInput('');
      setShippingCostInput(totalShip > 0 ? String(totalShip) : '');
      setPastExchanges(Array.isArray(exRes?.exchanges) ? exRes.exchanges : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load order for exchange');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrderData();
  }, [id]);

  // Fetch catalog variants when picker opens or search query changes
  useEffect(() => {
    if (pickerTargetIdx === null) return;
    let cancelled = false;
    setLoadingCatalog(true);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ view: 'variants', limit: '80', q: pickerQuery.trim() });
        if (onlyStock) params.set('in_stock', '1');
        const res = await fetch(`/api/pos/products?${params.toString()}`);
        const data = await res.json();
        if (!cancelled) {
          setCatalogVariants(Array.isArray(data?.variants) ? data.variants : []);
        }
      } catch {
        if (!cancelled) setCatalogVariants([]);
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pickerTargetIdx, pickerQuery, onlyStock]);

  const totals = useMemo(() => {
    const prevSub = originalItems.reduce((s, it) => s + it.price * it.quantity, 0);
    const prevTax = originalItems.reduce((s, it) => s + (Number(it.tax) || 0), 0);
    const prevShip = originalItems.reduce((s, it) => s + (Number(it.shipping_cost) || 0), 0);
    const prevTotal =
      order?.grand_total !== undefined && order?.grand_total !== null
        ? Number(order.grand_total) || 0
        : Math.max(0, prevSub + prevTax + prevShip - previousDiscount);

    const newSub = newItems.reduce((s, it) => s + (Number(it.price) || 0) * Math.max(1, Number(it.quantity) || 1), 0);
    const discountAdj = Number(newDiscountInput) || 0;
    const effectiveDiscount = Math.max(0, previousDiscount + discountAdj);
    const newShip = Math.max(0, Number(shippingCostInput) || 0);
    const newTotal = Math.max(0, newSub + newShip + prevTax - effectiveDiscount);

    return {
      prevSub,
      prevShip,
      prevTax,
      prevTotal,
      newSub,
      discountAdj,
      effectiveDiscount,
      newShip,
      newTotal,
      diff: newTotal - prevTotal,
    };
  }, [originalItems, newItems, order?.grand_total, previousDiscount, newDiscountInput, shippingCostInput]);

  // Live stock delta preview (delta > 0 -> increases stock, delta < 0 -> decreases stock)
  const stockImpact = useMemo(() => {
    const oldMap = new Map<string, { product_name: string; variation: string; qty: number }>();
    for (const it of originalItems) {
      const v = it.variation && it.variation !== 'Standard' ? it.variation : 'Standard';
      const k = `${it.product_id}::${v.toLowerCase()}`;
      const cur = oldMap.get(k);
      if (cur) cur.qty += it.quantity;
      else oldMap.set(k, { product_name: it.product_name, variation: v, qty: it.quantity });
    }

    const newMap = new Map<string, { product_name: string; variation: string; qty: number }>();
    for (const it of newItems) {
      const v = it.variation && it.variation !== 'Standard' ? it.variation : 'Standard';
      const k = `${it.product_id}::${v.toLowerCase()}`;
      const cur = newMap.get(k);
      if (cur) cur.qty += it.quantity;
      else newMap.set(k, { product_name: it.product_name, variation: v, qty: it.quantity });
    }

    const keys = new Set([...oldMap.keys(), ...newMap.keys()]);
    const rows: { key: string; product_name: string; variation: string; delta: number }[] = [];
    for (const k of keys) {
      const o = oldMap.get(k);
      const n = newMap.get(k);
      const delta = (o?.qty || 0) - (n?.qty || 0);
      if (delta !== 0) {
        const ref = n || o!;
        rows.push({ key: k, product_name: ref.product_name, variation: ref.variation, delta });
      }
    }
    return rows;
  }, [originalItems, newItems]);

  const getCatalogStockForItem = (item: ExchangeLineItem): number | undefined => {
    if (item.available_variation_stocks && item.available_variation_stocks.length > 0) {
      const matched = item.available_variation_stocks.find(
        (v) => v.variant.trim().toLowerCase() === item.variation.trim().toLowerCase()
      );
      if (matched) return Math.max(0, Number(matched.qty) || 0);
    }
    return item.available_stock !== undefined ? Math.max(0, Number(item.available_stock) || 0) : undefined;
  };

  const getMaxAllowedQty = (item: ExchangeLineItem): number | undefined => {
    const whStock = getCatalogStockForItem(item);
    if (whStock === undefined) return undefined;
    const origQty = originalItems
      .filter(
        (o) =>
          Number(o.product_id) === Number(item.product_id) &&
          o.variation.trim().toLowerCase() === item.variation.trim().toLowerCase()
      )
      .reduce((sum, o) => sum + o.quantity, 0);
    return Math.max(1, whStock + origQty);
  };

  const handleSelectVariant = (opt: CatalogVariantOption) => {
    const stockQty = Math.max(0, Number(opt.qty) || 0);
    if (stockQty <= 0) {
      toast('Stock out product cannot be selected.');
      return;
    }
    const variantName = opt.variant || 'Standard';
    const origHeld = originalItems
      .filter(
        (o) =>
          Number(o.product_id) === Number(opt.product_id) &&
          o.variation.trim().toLowerCase() === variantName.toLowerCase()
      )
      .reduce((sum, o) => sum + o.quantity, 0);
    const maxAllowed = stockQty + origHeld;

    if (pickerTargetIdx === 'add') {
      const existingIdx = newItems.findIndex(
        (it) => Number(it.product_id) === Number(opt.product_id) && it.variation.toLowerCase() === variantName.toLowerCase()
      );
      if (existingIdx >= 0) {
        setNewItems((prev) =>
          prev.map((it, i) =>
            i === existingIdx ? { ...it, quantity: Math.min(maxAllowed, it.quantity + 1), available_stock: stockQty } : it
          )
        );
      } else {
        setNewItems((prev) => [
          ...prev,
          {
            key: `new-${Date.now()}-${opt.product_id}`,
            order_detail_id: null,
            product_id: Number(opt.product_id),
            product_name: opt.name,
            variation: variantName,
            sku: opt.sku || '',
            thumbnail_url: opt.thumbnail_url || null,
            price: Number(opt.price) || 0,
            quantity: 1,
            shipping_cost: 0,
            tax: 0,
            coupon_discount: 0,
            available_stock: stockQty,
          },
        ]);
      }
    } else if (typeof pickerTargetIdx === 'number') {
      setNewItems((prev) =>
        prev.map((it, i) =>
          i === pickerTargetIdx
            ? {
                ...it,
                product_id: Number(opt.product_id),
                product_name: opt.name,
                variation: variantName,
                sku: opt.sku || '',
                thumbnail_url: opt.thumbnail_url || null,
                price: Number(opt.price) || 0,
                quantity: Math.max(1, Math.min(it.quantity, maxAllowed)),
                available_stock: stockQty,
                available_variations: undefined,
                available_variation_stocks: undefined,
              }
            : it
        )
      );
    }
    setPickerTargetIdx(null);
    setPickerQuery('');
  };

  const handleSubmitExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (newItems.length === 0) {
      toast('Exchange order must contain at least one product.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: newItems.map((it) => ({
            order_detail_id: it.order_detail_id,
            product_id: it.product_id,
            product_name: it.product_name,
            variation: it.variation === 'Standard' ? '' : it.variation,
            sku: it.sku,
            thumbnail_url: it.thumbnail_url,
            price: Number(it.price) || 0,
            quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
          })),
          discount_adjustment: Number(newDiscountInput) || 0,
          discount: totals.effectiveDiscount,
          shipping_cost: Math.max(0, Number(shippingCostInput) || 0),
          extra_collected: collectExtraNow ? Math.max(0, Number(extraCollectedInput) || 0) : 0,
          extra_payment_method: collectExtraNow ? extraPaymentMethod : '',
          exchange_note: exchangeNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save exchange');

      toast(`Exchange completed for Order #${order.code || order.id}. Stock & SQLite audit updated.`);
      navigate(`/orders/${order.id}`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-48" />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="space-y-6 xl:col-span-8">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
          <div className="xl:col-span-4">
            <Skeleton className="h-80 w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !order) {
    return (
      <Card padding="lg">
        <EmptyState
          icon="error"
          title="Order not found"
          description={error || 'Unable to load this order for exchange.'}
          action={
            <Button variant="primary" iconLeft="chevron_left" onClick={() => navigate('/orders')}>
              Back to Orders
            </Button>
          }
        />
      </Card>
    );
  }

  const shippingInfo = parseShippingAddress(order);
  const courierInfo = getOrderCourierInfo(order);
  const isAlreadyCourierBooked = Boolean(
    order.pathao_consignment_id || order.steadfast_consignment_id || order.steadfast_tracking_code
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" iconLeft="chevron_left" onClick={() => navigate('/orders')}>
            Back to Orders
          </Button>
          <Button variant="outline" size="sm" iconLeft="visibility" onClick={() => navigate(`/orders/${order.id}`)}>
            Order Detail
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={order.delivery_status} />
          {isAlreadyCourierBooked ? (
            <Badge tone="neutral">
              <CourierLogo provider={courierInfo.provider} size={13} />
              <span>Booked: {courierInfo.consignmentId}</span>
            </Badge>
          ) : (
            <Badge tone="warning" dot>Courier not booked</Badge>
          )}
        </div>
      </div>

      <PageHeader
        title={`Exchange Order #${order.code || order.id}`}
        description={`${shippingInfo.name} · ${shippingInfo.phone} — Swap products or adjust quantities, sync stock & save full audit in SQLite.`}
      />

      <form onSubmit={handleSubmitExchange} className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Previous & Replacement Products */}
        <div className="space-y-6 xl:col-span-8">
          {/* Previous Items Snapshot */}
          <Card className="overflow-hidden">
            <CardHeader
              icon="receipt_long"
              title="Previous products in order"
              description="Items currently assigned before this exchange"
              actions={
                <Badge tone="neutral">
                  Prev Discount: {formatBDT(previousDiscount)} · Total: {formatBDT(totals.prevTotal)}
                </Badge>
              }
            />
            <div className="overflow-x-auto">
              <table className="ui-table text-xs">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Variation</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit price</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {originalItems.map((it) => (
                    <tr key={it.key}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <ProductThumb src={it.thumbnail_url} alt={it.product_name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-on-surface">{it.product_name}</p>
                            {it.sku && <p className="font-mono text-[11px] text-on-surface-muted">{it.sku}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="text-on-surface-variant">{it.variation}</td>
                      <td className="num font-semibold">{it.quantity}</td>
                      <td className="num">{formatBDT(it.price)}</td>
                      <td className="num font-semibold">{formatBDT(it.price * it.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Editable Exchanged Items */}
          <Card>
            <CardHeader
              icon="exchange"
              title="Exchange / New products & quantities"
              description="Replace a product, adjust variation or quantity, or add items"
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  iconLeft="add"
                  onClick={() => {
                    setPickerQuery('');
                    setPickerTargetIdx('add');
                  }}
                >
                  Add product
                </Button>
              }
            />
            <div className="space-y-3 p-5">
              {newItems.map((item, idx) => {
                const maxAllowedQty = getMaxAllowedQty(item);
                const variationOpts = item.available_variation_stocks?.length
                  ? item.available_variation_stocks
                  : (item.available_variations || []).map((v) => ({ variant: v, qty: getCatalogStockForItem(item) ?? 1 }));
                return (
                <div
                  key={item.key}
                  className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <ProductThumb src={item.thumbnail_url} alt={item.product_name} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-on-surface">{item.product_name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
                        {variationOpts.length > 1 ? (
                          <select
                            aria-label={`Select variation for ${item.product_name}`}
                            value={item.variation}
                            onChange={(e) => {
                              const nextVar = e.target.value;
                              const nextOpt = variationOpts.find((v) => v.variant === nextVar);
                              const origHeldForVar = originalItems
                                .filter(
                                  (o) =>
                                    Number(o.product_id) === Number(item.product_id) &&
                                    o.variation.trim().toLowerCase() === nextVar.trim().toLowerCase()
                                )
                                .reduce((sum, o) => sum + o.quantity, 0);
                              const nextMax = nextOpt ? Math.max(1, nextOpt.qty + origHeldForVar) : undefined;
                              setNewItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        variation: nextVar,
                                        quantity: nextMax ? Math.min(it.quantity, nextMax) : it.quantity,
                                      }
                                    : it
                                )
                              );
                            }}
                            className="ui-input ui-input-sm !h-7 !w-auto !py-0 text-xs"
                          >
                            {variationOpts.map((v) => {
                              const isOrigVar = originalItems.some(
                                (o) =>
                                  Number(o.product_id) === Number(item.product_id) &&
                                  o.variation.trim().toLowerCase() === v.variant.trim().toLowerCase()
                              );
                              const isDisabled = v.qty <= 0 && !isOrigVar;
                              return (
                                <option key={v.variant} value={v.variant} disabled={isDisabled}>
                                  {v.variant} ({v.qty > 0 ? `Stock: ${v.qty}` : 'Out of stock'})
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          <Badge tone="neutral">{item.variation || 'Standard'}</Badge>
                        )}
                        {item.sku && <span className="font-mono text-[11px] text-on-surface-muted">{item.sku}</span>}
                        {maxAllowedQty !== undefined && (
                          <span className="text-[11px] tabular-nums text-on-surface-muted">Max: {maxAllowedQty}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPickerQuery('');
                            setPickerTargetIdx(idx);
                          }}
                          className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                        >
                          <Icon name="exchange" size={13} />
                          Change product
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                    <div>
                      <span className="mb-1 block text-[11px] text-on-surface-muted">Unit Price</span>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={item.price}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          setNewItems((prev) => prev.map((it, i) => (i === idx ? { ...it, price: val } : it)));
                        }}
                        aria-label={`Unit price for ${item.product_name}`}
                        className="ui-input ui-input-sm w-24 text-right tabular-nums"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-[11px] text-on-surface-muted">Qty</span>
                      <QtyStepper
                        value={item.quantity}
                        max={maxAllowedQty}
                        label={item.product_name}
                        onDec={() =>
                          setNewItems((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, quantity: Math.max(1, it.quantity - 1) } : it))
                          )
                        }
                        onInc={() =>
                          setNewItems((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    quantity: maxAllowedQty !== undefined ? Math.min(maxAllowedQty, it.quantity + 1) : it.quantity + 1,
                                  }
                                : it
                            )
                          )
                        }
                      />
                    </div>
                    <div className="min-w-[76px] text-right">
                      <span className="mb-1 block text-[11px] text-on-surface-muted">Total</span>
                      <span className="text-sm font-bold tabular-nums text-on-surface">
                        {formatBDT(item.price * item.quantity)}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      iconOnly
                      iconLeft="delete"
                      title="Remove item"
                      disabled={newItems.length <= 1}
                      onClick={() => setNewItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="hover:!text-error"
                    />
                  </div>
                </div>
                );
              })}

              {/* Discount, Shipping & Reason */}
              <div className="grid grid-cols-1 gap-4 border-t border-outline-variant pt-4 sm:grid-cols-3">
                <Field
                  label="New Discount (Adjustment)"
                  hint={`0 = keep Prev ${formatBDT(previousDiscount)} · + adds discount, - reduces`}
                  htmlFor="ex-discount"
                >
                  <input
                    id="ex-discount"
                    type="number"
                    step="any"
                    placeholder="0"
                    value={newDiscountInput}
                    onChange={(e) => setNewDiscountInput(e.target.value)}
                    className="ui-input tabular-nums"
                  />
                </Field>
                <Field label="Shipping Cost (৳)" htmlFor="ex-shipping">
                  <input
                    id="ex-shipping"
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0"
                    value={shippingCostInput}
                    onChange={(e) => setShippingCostInput(e.target.value)}
                    className="ui-input tabular-nums"
                  />
                </Field>
                <Field label="Exchange Note / Reason" htmlFor="ex-note">
                  <input
                    id="ex-note"
                    type="text"
                    placeholder="e.g. Size / color swap"
                    value={exchangeNote}
                    onChange={(e) => setExchangeNote(e.target.value)}
                    className="ui-input"
                  />
                </Field>
              </div>
            </div>
          </Card>
        </div>

        {/* Right: Stock Delta Preview + Exchange Summary + Save */}
        <div className="space-y-6 xl:col-span-4">
          <div className="xl:sticky xl:top-[84px] space-y-4">
            <Card>
              <CardHeader icon="payments" title="Exchange summary" description="Totals, discount & stock changes" />
              <div className="space-y-4 p-5 text-sm">
                <div className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Previous subtotal</span>
                    <span className="tabular-nums text-on-surface">{formatBDT(totals.prevSub)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Previous discount</span>
                    <span className="tabular-nums text-on-surface">{formatBDT(previousDiscount)}</span>
                  </div>
                  <div className="flex justify-between border-b border-outline-variant pb-2">
                    <span className="font-semibold text-on-surface">Previous total</span>
                    <span className="font-bold tabular-nums text-on-surface">{formatBDT(totals.prevTotal)}</span>
                  </div>

                  <div className="flex justify-between pt-1">
                    <span className="text-on-surface-variant">New subtotal</span>
                    <span className="tabular-nums text-on-surface">{formatBDT(totals.newSub)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Shipping + Tax</span>
                    <span className="tabular-nums text-on-surface">{formatBDT(totals.newShip + totals.prevTax)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Previous discount (applied)</span>
                    <span className="tabular-nums text-on-surface">-{formatBDT(previousDiscount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">New discount adjustment</span>
                    <span
                      className={cx(
                        'font-semibold tabular-nums',
                        totals.discountAdj > 0 ? 'text-accent-fg' : totals.discountAdj < 0 ? 'text-warning' : 'text-on-surface-muted'
                      )}
                    >
                      {totals.discountAdj > 0
                        ? `-${formatBDT(totals.discountAdj)}`
                        : totals.discountAdj < 0
                          ? `+${formatBDT(Math.abs(totals.discountAdj))}`
                          : '৳0'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Total effective discount</span>
                    <span className="font-semibold tabular-nums text-accent-fg">-{formatBDT(totals.effectiveDiscount)}</span>
                  </div>
                  <div className="flex justify-between border-t border-outline-variant pt-2 text-sm">
                    <span className="font-semibold text-primary">New Grand Total</span>
                    <span className="text-base font-bold tabular-nums text-primary">{formatBDT(totals.newTotal)}</span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-on-surface-variant">Net adjustment</span>
                    <span
                      className={cx(
                        'font-bold tabular-nums',
                        totals.diff > 0 ? 'text-warning' : totals.diff < 0 ? 'text-success' : 'text-on-surface-muted'
                      )}
                    >
                      {totals.diff > 0
                        ? `+${formatBDT(totals.diff)} extra`
                        : totals.diff < 0
                          ? `-${formatBDT(Math.abs(totals.diff))} lower`
                          : '৳0 (Even)'}
                    </span>
                  </div>
                </div>

                {/* Extra Payment Collection (Walk-in / Counter) & Courier COD Preview */}
                {(() => {
                  const isPaidOrder = String(order.payment_status || '').trim().toLowerCase() === 'paid';
                  const isWalkInOrder =
                    String(order.order_source || '').trim().toLowerCase() === 'walkin' ||
                    String(order.payment_type || '').trim().toLowerCase() === 'cash';
                  const extraPayable = Math.max(0, totals.diff);
                  const maxCollectible = isPaidOrder ? extraPayable : totals.newTotal;
                  const collectedAmt = collectExtraNow
                    ? Math.min(maxCollectible, Math.max(0, Number(extraCollectedInput) || 0))
                    : 0;
                  const courierCodDue = isPaidOrder
                    ? Math.max(0, Math.round(extraPayable - collectedAmt))
                    : Math.max(0, Math.round(totals.newTotal - collectedAmt));

                  return (
                    <div className="space-y-3 rounded-xl border border-outline-variant bg-surface p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-on-surface">Payment & Courier COD</span>
                        <div className="flex items-center gap-1.5">
                          {isWalkInOrder && <Badge tone="neutral">Walk-in</Badge>}
                          <Badge tone={isPaidOrder ? 'success' : 'warning'} dot>
                            {isPaidOrder ? 'Paid' : 'Unpaid'}
                          </Badge>
                        </div>
                      </div>

                      {extraPayable > 0 && (
                        <div className="space-y-2.5 border-t border-outline-variant pt-2.5">
                          <label className="flex cursor-pointer items-center justify-between gap-2 select-none">
                            <span className="flex items-center gap-2 font-medium text-on-surface">
                              <input
                                type="checkbox"
                                checked={collectExtraNow}
                                onChange={(e) => {
                                  const next = e.target.checked;
                                  setCollectExtraNow(next);
                                  if (next) {
                                    setExtraCollectedInput(String(Math.round(extraPayable)));
                                  } else {
                                    setExtraCollectedInput('');
                                  }
                                }}
                                className="rounded border-outline-variant text-primary focus:ring-primary"
                              />
                              <span>Collect extra payment now {isWalkInOrder ? '(Walk-in)' : ''}</span>
                            </span>
                            <span className="font-bold tabular-nums text-warning">{formatBDT(extraPayable)}</span>
                          </label>

                          {collectExtraNow && (
                            <div className="grid grid-cols-2 gap-2.5">
                              <div>
                                <label htmlFor="ex-extra-paid" className="mb-1 block text-[11px] text-on-surface-muted">
                                  Collected (৳)
                                </label>
                                <input
                                  id="ex-extra-paid"
                                  type="number"
                                  min="0"
                                  max={Math.round(maxCollectible)}
                                  step="any"
                                  value={extraCollectedInput}
                                  onChange={(e) => setExtraCollectedInput(e.target.value)}
                                  className="ui-input ui-input-sm tabular-nums"
                                />
                              </div>
                              <div>
                                <label htmlFor="ex-extra-method" className="mb-1 block text-[11px] text-on-surface-muted">
                                  Method
                                </label>
                                <select
                                  id="ex-extra-method"
                                  value={extraPaymentMethod}
                                  onChange={(e) => setExtraPaymentMethod(e.target.value)}
                                  className="ui-input ui-input-sm"
                                >
                                  <option value="cash">Cash</option>
                                  <option value="bkash">bKash</option>
                                  <option value="nagad">Nagad</option>
                                  <option value="card">Card</option>
                                  <option value="bank">Bank</option>
                                </select>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-outline-variant pt-2">
                        <span className="text-on-surface-variant">
                          {isPaidOrder ? 'Courier COD (Extra due only)' : 'Courier COD (Full amount)'}
                        </span>
                        <span className="text-sm font-bold tabular-nums text-primary">{formatBDT(courierCodDue)}</span>
                      </div>
                    </div>
                  );
                })()}

                {/* Live Stock Changes */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                    Stock adjustment preview
                  </p>
                  {stockImpact.length === 0 ? (
                    <p className="rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs text-on-surface-muted">
                      No stock quantity changes yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {stockImpact.map((s) => (
                        <div
                          key={s.key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-outline-variant bg-surface px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-on-surface">{s.product_name}</p>
                            <p className="text-[11px] text-on-surface-muted">{s.variation}</p>
                          </div>
                          <Badge tone={s.delta > 0 ? 'success' : 'warning'}>
                            {s.delta > 0 ? `+${s.delta} return to stock` : `${s.delta} deduct from stock`}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {pastExchanges.length > 0 && (
                  <InlineAlert tone="info">
                    This order already has {pastExchanges.length} recorded exchange(s). Saving will add a new exchange entry and preserve full history.
                  </InlineAlert>
                )}

                <div className="flex gap-2 pt-1">
                  <Button type="button" variant="outline" className="flex-1" onClick={() => navigate(`/orders/${order.id}`)} disabled={saving}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" iconLeft="save" className="flex-1" isLoading={saving} loadingText="Saving…">
                    Confirm exchange
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </form>

      {/* Searchable Product & Variation Picker Modal */}
      <Modal
        open={pickerTargetIdx !== null}
        onClose={() => setPickerTargetIdx(null)}
        size="lg"
        title={pickerTargetIdx === 'add' ? 'Add product to exchange' : 'Select replacement product'}
        description="Search by product name, variation, SKU or barcode. Stock-out items cannot be selected."
        headerExtra={
          <div className="-mt-2 flex items-center justify-end px-5 pb-2.5 sm:px-6">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-2.5 py-1 text-xs font-medium text-on-surface select-none hover:border-primary/40">
              <input
                type="checkbox"
                checked={onlyStock}
                onChange={(e) => setOnlyStock(e.target.checked)}
                className="rounded border-outline-variant text-primary focus:ring-primary"
              />
              <span>Only stock</span>
            </label>
          </div>
        }
      >
        <div className="space-y-4">
          <SearchInput
            value={pickerQuery}
            onChange={setPickerQuery}
            placeholder="Search product name, SKU or variation..."
          />
          <div className="custom-scrollbar max-h-[380px] space-y-1.5 overflow-y-auto pr-1">
            {loadingCatalog ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-on-surface-variant">
                <Icon name="progress_activity" size={18} className="animate-spin text-primary" />
                Loading catalog…
              </div>
            ) : catalogVariants.length === 0 ? (
              <EmptyState compact icon="search" title="No matching products" description={onlyStock ? 'No in-stock items match your search. Uncheck Only stock or try another term.' : 'Try another name, SKU or variation.'} />
            ) : (
              catalogVariants.map((opt) => {
                const outOfStock = (Number(opt.qty) || 0) <= 0;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => handleSelectVariant(opt)}
                    className={cx(
                      'flex w-full items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface px-3.5 py-2.5 text-left transition-colors',
                      outOfStock ? 'cursor-not-allowed opacity-50' : 'hover:border-primary/40 hover:bg-surface-hover'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProductThumb src={opt.thumbnail_url} alt={opt.name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-on-surface">{opt.name}</p>
                        <p className="truncate text-xs text-on-surface-variant">
                          {opt.variant || 'Standard'} {opt.sku ? `· ${opt.sku}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold tabular-nums text-primary">{formatBDT(opt.price)}</p>
                      <p className={cx('text-[11px] tabular-nums', opt.qty > 0 ? 'text-on-surface-muted' : 'text-error')}>
                        {opt.qty > 0 ? `Stock: ${opt.qty}` : 'Out of stock'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
