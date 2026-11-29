import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import { Card, EmptyState, Modal, ProductThumb, Skeleton, StatusBadge, cx } from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { parseShippingAddress } from '../utils/orderHelpers.js';
import { printOrderDocument } from '../utils/orderPrint.js';

function formatCurrency2(amount: number | string | null | undefined): string {
  const num = Number(amount) || 0;
  return `৳${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDetailDateTime(rawDate: any, unixDate?: any): string {
  let d: Date | null = null;
  if (rawDate) {
    const parsed = new Date(rawDate);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d && unixDate) {
    const parsed = new Date(Number(unixDate) * 1000);
    if (!Number.isNaN(parsed.getTime())) d = parsed;
  }
  if (!d) return '—';

  const pad = (n: number) => String(n).padStart(2, '0');
  const day = pad(d.getDate());
  const month = pad(d.getMonth() + 1);
  const year = d.getFullYear();
  let hours = d.getHours();
  const minutes = pad(d.getMinutes());
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${day}-${month}-${year} ${pad(hours)}:${minutes} ${ampm}`;
}

function formatPaymentMethod(order: any): string {
  const raw = String(order?.payment_type || order?.payment_details || '').trim().toLowerCase();
  if (!raw) return '—';
  if (raw === 'cash') return 'Cash';
  if (raw === 'cash_on_delivery' || raw === 'cod') return 'Cash On Delivery';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatDeliveryType(val: any): string {
  const raw = String(val || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'home_delivery') return 'Home Delivery';
  if (raw === 'pickup_point') return 'Pickup Point';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface PathaoStore {
  store_id: number;
  store_name: string;
  store_address?: string;
  is_default_store?: boolean;
}

function formatCourierStatusLabel(val: any): string {
  const raw = String(val || '').trim();
  if (!raw) return 'Pending';
  if (raw.toLowerCase() === 'in_review') return 'In review';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const DELIVERY_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'picked_up', label: 'Picked Up' },
  { value: 'on_the_way', label: 'On The Way' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useFeedback();

  const [order, setOrder] = useState<any | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [paymentStatus, setPaymentStatus] = useState('unpaid');
  const [deliveryStatus, setDeliveryStatus] = useState('pending');
  const [shippingMethod, setShippingMethod] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [saving, setSaving] = useState(false);

  const [showPathaoModal, setShowPathaoModal] = useState(false);
  const [loadingPathaoStores, setLoadingPathaoStores] = useState(false);
  const [pathaoStoresError, setPathaoStoresError] = useState<string | null>(null);
  const [pathaoStores, setPathaoStores] = useState<PathaoStore[]>([]);
  const [selectedPathaoStoreId, setSelectedPathaoStoreId] = useState<number | null>(null);

  const [showSteadfastModal, setShowSteadfastModal] = useState(false);
  const [bookingCourier, setBookingCourier] = useState(false);
  const [printingInvoice, setPrintingInvoice] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  const handleCopyTrackingCode = async () => {
    const codeToCopy =
      trackingCode.trim() ||
      String(order?.steadfast_tracking_code || order?.pathao_consignment_id || '').trim();
    if (!codeToCopy) {
      toast('No tracking code to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedTracking(true);
      toast('Tracking code copied.');
      setTimeout(() => setCopiedTracking(false), 1500);
    } catch {
      toast('Failed to copy tracking code.');
    }
  };

  const handlePrintInvoice = async () => {
    if (!order || printingInvoice) return;
    setPrintingInvoice(true);
    try {
      await printOrderDocument(order, items, 'invoice');
    } catch (err: any) {
      toast(`Print error: ${err?.message || 'Failed to prepare invoice'}`);
    } finally {
      setPrintingInvoice(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetch(`/api/orders/${encodeURIComponent(id)}`).then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Order not found');
        return d;
      }),
      fetch(`/api/orders/${encodeURIComponent(id)}/items`).then((r) => r.json()),
    ])
      .then(([orderData, itemsData]) => {
        if (cancelled) return;
        setOrder(orderData);
        setItems(Array.isArray(itemsData?.items) ? itemsData.items : []);
        setPaymentStatus(String(orderData.payment_status || 'unpaid').toLowerCase() === 'paid' ? 'paid' : 'unpaid');
        setDeliveryStatus(String(orderData.delivery_status || 'pending').toLowerCase());
        setShippingMethod(String(orderData.shipping_method || '').toLowerCase());
        setTrackingCode(String(orderData.tracking_code || ''));
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Failed to load order details');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    const codeText = String(order?.code || order?.id || '').trim();
    if (!codeText) return;
    QRCode.toDataURL(codeText, { width: 128, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [order?.code, order?.id]);

  const parsedShipping = useMemo(() => {
    const base = parseShippingAddress(order);
    let rawObj: any = {};
    try {
      rawObj =
        typeof order?.shipping_address === 'string'
          ? JSON.parse(order.shipping_address)
          : order?.shipping_address || {};
    } catch {
      rawObj = {};
    }
    const addressParts = [base.address !== 'N/A' ? base.address : '', base.city, base.state].filter(Boolean);
    const dedupedParts = addressParts.filter(
      (part, idx, arr) => arr.findIndex((x) => x.toLowerCase() === part.toLowerCase()) === idx
    );
    const addressLine = [dedupedParts.join(', '), rawObj?.postal_code].filter(Boolean).join(' - ');
    return {
      ...base,
      addressLine: addressLine || base.address,
      country: rawObj?.country || 'Bangladesh',
    };
  }, [order]);

  const totals = useMemo(() => {
    const subTotal = items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
    const tax = items.reduce((sum, item) => sum + (Number(item.tax) || 0), 0);
    const shipping = items.reduce((sum, item) => sum + (Number(item.shipping_cost) || 0), 0);
    const coupon = Number(order?.coupon_discount) || 0;
    const grandTotal =
      order?.grand_total !== undefined && order?.grand_total !== null
        ? Number(order.grand_total) || 0
        : Math.max(0, subTotal + tax + shipping - coupon);
    return { subTotal, tax, shipping, coupon, grandTotal };
  }, [items, order?.coupon_discount, order?.grand_total]);

  const handleSaveDetails = async (
    patch: { payment_status?: string; delivery_status?: string; shipping_method?: string; tracking_code?: string },
    successMessage: string
  ) => {
    if (!order) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/details`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update order');
      if (data.order) {
        setOrder(data.order);
        setPaymentStatus(String(data.order.payment_status || 'unpaid').toLowerCase());
        setDeliveryStatus(String(data.order.delivery_status || 'pending').toLowerCase());
        setShippingMethod(String(data.order.shipping_method || '').toLowerCase());
        if (data.order.tracking_code !== undefined && data.order.tracking_code !== null) {
          setTrackingCode(String(data.order.tracking_code));
        }
      }
      toast(successMessage);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleShippingSystemChange = async (val: string) => {
    if (!order) return;
    if (val === 'pathao') {
      setShowPathaoModal(true);
      setLoadingPathaoStores(true);
      setPathaoStoresError(null);
      setPathaoStores([]);
      setSelectedPathaoStoreId(null);
      try {
        const res = await fetch('/api/orders/pathao/stores');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load Pathao stores');
        const storesList: PathaoStore[] = Array.isArray(data.stores) ? data.stores : [];
        setPathaoStores(storesList);
        const defaultStore = storesList.find((s) => s.is_default_store) || storesList[0];
        if (defaultStore) setSelectedPathaoStoreId(Number(defaultStore.store_id));
      } catch (err: any) {
        setPathaoStoresError(err.message || 'Failed to load Pathao store list');
      } finally {
        setLoadingPathaoStores(false);
      }
      return;
    }

    if (val === 'steadfast') {
      setShowSteadfastModal(true);
      return;
    }

    setShippingMethod('');
    handleSaveDetails({ shipping_method: '' }, 'Shipping system cleared.');
  };

  const handleConfirmPathaoBooking = async () => {
    if (!order || !selectedPathaoStoreId) return;
    setBookingCourier(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/send-pathao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store_id: selectedPathaoStoreId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create Pathao order');
      if (data.order) {
        setOrder(data.order);
        setDeliveryStatus(String(data.order.delivery_status || 'confirmed').toLowerCase());
        setShippingMethod('pathao');
      }
      setShowPathaoModal(false);
      toast(`Pathao order created (${data.consignment_id || data.order?.pathao_consignment_id}).`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setBookingCourier(false);
    }
  };

  const handleConfirmSteadfastBooking = async () => {
    if (!order) return;
    setBookingCourier(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/send-steadfast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create Steadfast order');
      if (data.order) {
        setOrder(data.order);
        setDeliveryStatus(String(data.order.delivery_status || 'confirmed').toLowerCase());
        setShippingMethod('steadfast');
      }
      setShowSteadfastModal(false);
      toast(`Steadfast order created (${data.consignment?.consignment_id || data.order?.steadfast_consignment_id}).`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setBookingCourier(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-9 w-36" />
        </div>
        <Card padding="lg" className="space-y-6">
          <Skeleton className="h-8 w-44" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Skeleton className="h-44 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
          <Skeleton className="h-48 w-full" />
        </Card>
      </div>
    );
  }

  if (error || !order) {
    return (
      <Card padding="lg">
        <EmptyState
          icon="error"
          title="Order not found"
          description={error || 'Unable to locate this order.'}
          action={
            <Button variant="primary" iconLeft="chevron_left" onClick={() => navigate('/orders')}>
              Back to Orders
            </Button>
          }
        />
      </Card>
    );
  }

  const isPaymentLocked = String(order.payment_status || '').trim().toLowerCase() === 'paid';
  const currentDeliveryLower = String(order.delivery_status || '').trim().toLowerCase();
  const isDelivered = currentDeliveryLower === 'delivered';
  const isDeliveryLocked = isDelivered || currentDeliveryLower === 'cancelled';
  const lockedDeliveryLabel =
    DELIVERY_STATUS_OPTIONS.find((o) => o.value === currentDeliveryLower)?.label ||
    (currentDeliveryLower === 'delivered' ? 'Delivered' : currentDeliveryLower === 'cancelled' ? 'Cancelled' : currentDeliveryLower);

  const hasPathaoBooking = Boolean(order.pathao_consignment_id);
  const hasSteadfastBooking =
    !hasPathaoBooking && Boolean(order.steadfast_consignment_id || order.steadfast_tracking_code);
  const isCourierBooked = hasPathaoBooking || hasSteadfastBooking;

  const renderReadOnlyField = (idAttr: string, label: string, value: string, extraTitle?: string) => (
    <div>
      <label htmlFor={idAttr} className="mb-1.5 block text-xs font-medium text-on-surface-variant">
        {label}
      </label>
      <div
        id={idAttr}
        title={extraTitle || value}
        className="flex h-9 w-full cursor-not-allowed select-none items-center truncate rounded-md border border-outline-variant bg-surface-container px-2.5 text-xs font-medium text-on-surface-muted"
      >
        <span className="truncate">{value || '—'}</span>
      </div>
    </div>
  );

  const trackingCodeField = (
    <div className={cx(isCourierBooked && 'lg:col-start-6')}>
      <label htmlFor="od-tracking-code" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
        Tracking Code
      </label>
      <div className="flex h-9 items-stretch">
        <input
          id="od-tracking-code"
          type="text"
          disabled={isDelivered}
          value={trackingCode}
          placeholder={isDelivered ? 'Locked (Delivered)' : 'Enter tracking code'}
          title={isDelivered ? 'Order is Delivered and tracking code cannot be changed' : undefined}
          onChange={(e) => setTrackingCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isDelivered) {
              handleSaveDetails({ tracking_code: trackingCode }, 'Tracking code saved.');
            }
          }}
          className="min-w-0 flex-1 rounded-l-md border border-r-0 border-outline-variant bg-surface-container-low px-2.5 text-xs text-on-surface placeholder:text-on-surface-muted focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-container disabled:text-on-surface-muted disabled:opacity-70"
        />
        <button
          type="button"
          disabled={!isDelivered && saving}
          title={isDelivered ? 'Copy tracking code' : 'Save tracking code'}
          aria-label={isDelivered ? 'Copy tracking code' : 'Save tracking code'}
          onClick={() => {
            if (isDelivered) {
              handleCopyTrackingCode();
            } else {
              handleSaveDetails({ tracking_code: trackingCode }, 'Tracking code saved.');
            }
          }}
          className="flex w-9 shrink-0 items-center justify-center rounded-r-md border border-outline-variant bg-surface-container text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Icon name={isDelivered ? (copiedTracking ? 'check' : 'content_copy') : 'save'} size={14} className={copiedTracking ? 'text-success' : undefined} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Button variant="ghost" size="sm" iconLeft="chevron_left" onClick={() => navigate('/orders')}>
          Back to Orders
        </Button>
        <Button
          variant="outline"
          size="sm"
          iconLeft="printer"
          isLoading={printingInvoice}
          loadingText="Preparing…"
          onClick={handlePrintInvoice}
        >
          Print
        </Button>
      </div>

      <Card padding="none" className="overflow-hidden print:border-0 print:shadow-none">
        {/* Header + Top Status / Tracking Controls */}
        <div className="border-b border-outline-variant/60 px-6 py-5">
          <h1 className="text-[15px] font-semibold text-on-surface">Order Details</h1>

          <div
            className={cx(
              'mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 print:hidden',
              isCourierBooked ? 'lg:grid-cols-6' : 'lg:ml-auto lg:max-w-[780px] lg:grid-cols-4'
            )}
          >
            <div>
              <label htmlFor="od-payment-status" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                Payment Status
              </label>
              {isPaymentLocked ? (
                <div
                  id="od-payment-status"
                  title="Payment status is Paid and cannot be changed"
                  className="flex h-9 w-full cursor-not-allowed select-none items-center justify-between rounded-md border border-outline-variant bg-surface-container px-2.5 text-xs font-medium text-on-surface-muted"
                >
                  <span>Paid</span>
                  <Icon name="lock" size={13} className="text-on-surface-muted" />
                </div>
              ) : (
                <select
                  id="od-payment-status"
                  disabled={saving}
                  value={paymentStatus}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPaymentStatus(val);
                    handleSaveDetails({ payment_status: val }, `Payment status set to ${val === 'paid' ? 'Paid' : 'Unpaid'}.`);
                  }}
                  className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs font-medium text-on-surface focus:border-primary focus:outline-none"
                >
                  <option value="unpaid">Unpaid</option>
                  <option value="paid">Paid</option>
                </select>
              )}
            </div>

            <div>
              <label htmlFor="od-delivery-status" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                Delivery Status
              </label>
              {isDeliveryLocked ? (
                <div
                  id="od-delivery-status"
                  title={`Delivery status is ${lockedDeliveryLabel} and cannot be changed`}
                  className="flex h-9 w-full cursor-not-allowed select-none items-center justify-between rounded-md border border-outline-variant bg-surface-container px-2.5 text-xs font-medium text-on-surface-muted"
                >
                  <span>{lockedDeliveryLabel}</span>
                  <Icon name="lock" size={13} className="text-on-surface-muted" />
                </div>
              ) : (
                <select
                  id="od-delivery-status"
                  disabled={saving}
                  value={deliveryStatus}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDeliveryStatus(val);
                    handleSaveDetails({ delivery_status: val }, `Delivery status updated to ${val}.`);
                  }}
                  className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs font-medium text-on-surface focus:border-primary focus:outline-none"
                >
                  {DELIVERY_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  {!DELIVERY_STATUS_OPTIONS.some((o) => o.value === deliveryStatus) && (
                    <option value={deliveryStatus}>{deliveryStatus}</option>
                  )}
                </select>
              )}
            </div>

            {isCourierBooked || isDelivered ? (
              <div className="min-w-0">
                <label htmlFor="od-shipping-system" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                  Shipping System
                </label>
                <div
                  id="od-shipping-system"
                  title={isDelivered ? 'Order is Delivered and shipping system cannot be changed' : 'Courier is already booked'}
                  className="flex h-9 w-full cursor-not-allowed select-none items-center justify-between rounded-md border border-outline-variant bg-surface-container px-2.5 text-xs font-medium text-on-surface-muted"
                >
                  <span className="truncate">
                    {hasPathaoBooking
                      ? 'Pathao'
                      : hasSteadfastBooking
                        ? 'Steadfast'
                        : shippingMethod === 'pathao'
                          ? 'Pathao'
                          : shippingMethod === 'steadfast'
                            ? 'Steadfast'
                            : 'None'}
                  </span>
                  <Icon name="lock" size={13} className="shrink-0 text-on-surface-muted" />
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="od-shipping-system" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                  Shipping System
                </label>
                <select
                  id="od-shipping-system"
                  disabled={saving || bookingCourier}
                  value={['steadfast', 'pathao'].includes(shippingMethod) ? shippingMethod : ''}
                  onChange={(e) => handleShippingSystemChange(e.target.value)}
                  className="h-9 w-full rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs font-medium text-on-surface focus:border-primary focus:outline-none"
                >
                  <option value="">None</option>
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao">Pathao</option>
                </select>
              </div>
            )}

            {hasPathaoBooking && (
              <>
                {renderReadOnlyField('od-pathao-status', 'Pathao Status', formatCourierStatusLabel(order.pathao_status || 'Pending'))}
                {renderReadOnlyField('od-pathao-cid', 'Pathao Consignment Id', String(order.pathao_consignment_id || '—'))}
                {renderReadOnlyField('od-pathao-fee', 'Pathao Delivery Fee', `${Number(order.pathao_delivery_fee) || 0} TK`)}
              </>
            )}

            {hasSteadfastBooking && (
              <>
                {renderReadOnlyField('od-sf-status', 'Steadfast Status', formatCourierStatusLabel(order.steadfast_status || 'In review'))}
                {renderReadOnlyField('od-sf-cid', 'Steadfast Consignment Id', String(order.steadfast_consignment_id || '—'))}
                {renderReadOnlyField('od-sf-tracking', 'Steadfast Tracking Code', String(order.steadfast_tracking_code || '—'))}
              </>
            )}

            {!isCourierBooked && trackingCodeField}
          </div>

          {isCourierBooked && (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 print:hidden">
              {trackingCodeField}
            </div>
          )}
        </div>

        {/* Middle Info Block: Left QR + Customer + Sold by, Right Order Summary */}
        <div className="grid grid-cols-1 gap-8 px-6 py-6 md:grid-cols-2">
          <div className="space-y-4">
            {qrDataUrl && (
              <div className="inline-block rounded border border-outline-variant/60 bg-white p-1">
                <img src={qrDataUrl} alt={`Order ${order.code} QR`} className="h-24 w-24 block" />
              </div>
            )}

            <div className="space-y-0.5 text-sm leading-relaxed">
              <p className="font-semibold text-on-surface">{parsedShipping.name}</p>
              {parsedShipping.email && <p className="text-on-surface-variant">{parsedShipping.email}</p>}
              <p className="text-on-surface-variant">{parsedShipping.phone}</p>
              {parsedShipping.addressLine && (
                <p className="text-on-surface-variant">{parsedShipping.addressLine}</p>
              )}
              <p className="text-on-surface-variant">{parsedShipping.country}</p>
            </div>

            <div className="space-y-0.5 pt-1 text-sm leading-relaxed">
              <p className="font-semibold text-on-surface">Sold by:</p>
              <p className="text-on-surface-variant">Shakherhat.com</p>
              <p className="text-on-surface-variant">Ashuganj, Brahmanbaria, Bangladesh</p>
            </div>
          </div>

          <div className="flex md:justify-end">
            <dl className="w-full max-w-[360px] space-y-2 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-on-surface-variant">Order #</dt>
                <dd className="font-semibold tabular-nums text-primary">{order.code || order.id}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-on-surface-variant">Order status</dt>
                <dd>
                  <StatusBadge status={order.delivery_status} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-on-surface-variant">Order date</dt>
                <dd className="tabular-nums text-on-surface-variant">
                  {formatDetailDateTime(order.created_at, order.date)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-on-surface-variant">Total amount</dt>
                <dd className="font-medium tabular-nums text-on-surface">
                  {formatCurrency2(order.grand_total)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-on-surface-variant">Payment method</dt>
                <dd className="text-on-surface-variant">{formatPaymentMethod(order)}</dd>
              </div>
              <div className="flex items-start justify-between gap-4">
                <dt className="shrink-0 text-on-surface-variant">Additional Info</dt>
                <dd className="text-right text-on-surface-variant">
                  {order.additional_info || order.order_note || ''}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Items Table */}
        <div className="px-6 pb-4">
          <div className="overflow-x-auto rounded-md border border-outline-variant">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant bg-surface-container-low text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="w-12 px-4 py-3">#</th>
                  <th className="w-24 px-4 py-3">Photo</th>
                  <th className="px-4 py-3">DESCRIPTION</th>
                  <th className="w-40 px-4 py-3">DELIVERY TYPE</th>
                  <th className="w-20 px-4 py-3 text-center">QTY</th>
                  <th className="w-28 px-4 py-3 text-right">PRICE</th>
                  <th className="w-28 px-4 py-3 text-right">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-on-surface-muted">
                      No line items found for this order.
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => {
                    const qty = Math.max(1, Number(item.quantity) || 1);
                    const lineTotal = Number(item.price) || 0;
                    const unitPrice = lineTotal / qty;
                    const deliveryTypeLabel = formatDeliveryType(item.shipping_type || order.shipping_type);
                    return (
                      <tr key={item.id || idx} className="hover:bg-surface-container-low/40">
                        <td className="px-4 py-3.5 text-on-surface-variant tabular-nums">{idx + 1}</td>
                        <td className="px-4 py-3.5">
                          <ProductThumb
                            src={item.thumbnail_url}
                            alt={item.product_name || 'Product'}
                            size="lg"
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="text-sm font-medium text-on-surface">
                            {item.product_name || `Product #${item.product_id}`}
                            {item.variation && item.variation !== 'Standard' && (
                              <span className="ml-1.5 text-xs font-normal text-on-surface-muted">
                                {item.variation}
                              </span>
                            )}
                          </p>
                          {item.sku && (
                            <p className="mt-0.5 text-xs text-on-surface-muted">SKU: {item.sku}</p>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-on-surface-variant">{deliveryTypeLabel}</td>
                        <td className="px-4 py-3.5 text-center tabular-nums text-on-surface">{qty}</td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-on-surface-variant">
                          {formatCurrency2(unitPrice)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-medium tabular-nums text-on-surface">
                          {formatCurrency2(lineTotal)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Totals + Print */}
        <div className="flex flex-col items-end px-6 pb-6 pt-2">
          <dl className="w-full max-w-[270px] divide-y divide-outline-variant/60 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-semibold text-on-surface">Sub Total :</dt>
              <dd className="tabular-nums text-on-surface-variant">{formatCurrency2(totals.subTotal)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-semibold text-on-surface">Tax :</dt>
              <dd className="tabular-nums text-on-surface-variant">{formatCurrency2(totals.tax)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-semibold text-on-surface">Shipping :</dt>
              <dd className="tabular-nums text-on-surface-variant">{formatCurrency2(totals.shipping)}</dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-semibold text-on-surface">Coupon :</dt>
              <dd className="tabular-nums text-on-surface-variant">{formatCurrency2(totals.coupon)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="font-semibold text-on-surface">Total :</dt>
              <dd className={cx('text-xl font-bold tabular-nums text-on-surface')}>
                {formatCurrency2(totals.grandTotal)}
              </dd>
            </div>
          </dl>
        </div>
      </Card>

      {/* Pathao Store Selection Modal */}
      <Modal
        open={showPathaoModal}
        onClose={() => {
          if (!bookingCourier) setShowPathaoModal(false);
        }}
        size="md"
        title="Select Store Name"
        footer={
          <>
            <Button variant="outline" onClick={() => setShowPathaoModal(false)} disabled={bookingCourier}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={handleConfirmPathaoBooking}
              isLoading={bookingCourier}
              loadingText="Creating…"
              disabled={loadingPathaoStores || !selectedPathaoStoreId}
            >
              Confirm
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs font-semibold text-on-surface">Store Name</p>
          {loadingPathaoStores ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-on-surface-variant">
              <Icon name="progress_activity" size={18} className="animate-spin text-primary" />
              Loading Pathao stores…
            </div>
          ) : pathaoStoresError ? (
            <div className="rounded-lg border border-error/30 bg-error/[0.06] px-4 py-3 text-sm text-error">
              {pathaoStoresError}
            </div>
          ) : pathaoStores.length === 0 ? (
            <div className="rounded-lg border border-outline-variant px-4 py-6 text-center text-sm text-on-surface-muted">
              No active Pathao stores found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {pathaoStores.map((store) => {
                const selected = Number(selectedPathaoStoreId) === Number(store.store_id);
                return (
                  <label
                    key={store.store_id}
                    className={cx(
                      'flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors',
                      selected
                        ? 'border-primary bg-primary-soft/40'
                        : 'border-outline-variant hover:bg-surface-container-low'
                    )}
                  >
                    <input
                      type="radio"
                      name="pathao-store"
                      checked={selected}
                      onChange={() => setSelectedPathaoStoreId(Number(store.store_id))}
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-on-surface">{store.store_name}</p>
                      {store.store_address && (
                        <p className="mt-0.5 text-xs text-on-surface-muted">{store.store_address}</p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Steadfast Confirmation Alert Modal */}
      <Modal
        open={showSteadfastModal}
        onClose={() => {
          if (!bookingCourier) setShowSteadfastModal(false);
        }}
        size="sm"
        title="Steadfast Courier"
      >
        <div className="flex flex-col items-center py-3 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-warning/15 text-warning">
            <Icon name="warning" size={32} />
          </div>
          <p className="text-base font-semibold text-on-surface">
            Would you like to create this order in Steadfast Courier?
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Button
              variant="outline"
              onClick={() => setShowSteadfastModal(false)}
              disabled={bookingCourier}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="!border-emerald-600 !bg-emerald-500 !text-white hover:!bg-emerald-600"
              onClick={handleConfirmSteadfastBooking}
              isLoading={bookingCourier}
              loadingText="Creating…"
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
