import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import { Badge, Card, CardHeader, CourierLogo, EmptyState, Modal, ProductThumb, Skeleton, StatusBadge, cx } from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { getLocalDateString, parseShippingAddress } from '../utils/orderHelpers.js';
import { printOrderDocument } from '../utils/orderPrint.js';
import { SteadfastParcelTimeline, SteadfastRiskCheck } from '../components/SteadfastInsights.js';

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
  const { toast, confirm } = useFeedback();

  const [order, setOrder] = useState<any | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [exchanges, setExchanges] = useState<any[]>([]);
  const [paymentLedger, setPaymentLedger] = useState<{
    grand_total: number;
    total_paid: number;
    remaining_due: number;
    is_partial: boolean;
    payments: any[];
  }>({ grand_total: 0, total_paid: 0, remaining_due: 0, is_partial: false, payments: [] });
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
  const [exchangeCourierTarget, setExchangeCourierTarget] = useState<any | null>(null);
  const [exchangeCourierProvider, setExchangeCourierProvider] = useState<'pathao' | 'steadfast'>('pathao');
  const [exchangeCodInput, setExchangeCodInput] = useState('0');
  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethodInput, setPayMethodInput] = useState('cash');
  const [payDateInput, setPayDateInput] = useState(() => getLocalDateString());
  const [payNoteInput, setPayNoteInput] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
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

  const fetchExchangesForOrder = async (targetId: string | number) => {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(String(targetId))}/exchanges`);
      const data = await res.json();
      if (Array.isArray(data?.exchanges)) setExchanges(data.exchanges);
    } catch {
      // Ignore non-fatal exchange list fetch error
    }
  };

  const fetchPaymentsForOrder = async (targetId: string | number) => {
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(String(targetId))}/payments`);
      const data = await res.json();
      if (data?.success) {
        setPaymentLedger({
          grand_total: Number(data.grand_total) || 0,
          total_paid: Number(data.total_paid) || 0,
          remaining_due: Number(data.remaining_due) || 0,
          is_partial: Boolean(data.is_partial),
          payments: Array.isArray(data.payments) ? data.payments : [],
        });
      }
    } catch {
      // Ignore non-fatal payment fetch error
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
      fetch(`/api/orders/${encodeURIComponent(id)}/exchanges`).then((r) => r.json()).catch(() => ({ exchanges: [] })),
      fetch(`/api/orders/${encodeURIComponent(id)}/payments`).then((r) => r.json()).catch(() => null),
    ])
      .then(([orderData, itemsData, exchangesData, paymentsData]) => {
        if (cancelled) return;
        setOrder(orderData);
        if (orderData?.id && Number(orderData.viewed ?? 1) === 0) {
          fetch(`/api/orders/${encodeURIComponent(String(orderData.id))}/mark-viewed`, { method: 'POST' })
            .then(() => {
              if (!cancelled) {
                setOrder((prev: any) => (prev ? { ...prev, viewed: 1 } : prev));
              }
            })
            .catch(() => {
              // Non-fatal viewed update error
            });
        }
        setItems(Array.isArray(itemsData?.items) ? itemsData.items : []);
        setExchanges(Array.isArray(exchangesData?.exchanges) ? exchangesData.exchanges : []);
        if (paymentsData?.success) {
          setPaymentLedger({
            grand_total: Number(paymentsData.grand_total) || 0,
            total_paid: Number(paymentsData.total_paid) || 0,
            remaining_due: Number(paymentsData.remaining_due) || 0,
            is_partial: Boolean(paymentsData.is_partial),
            payments: Array.isArray(paymentsData.payments) ? paymentsData.payments : [],
          });
        } else {
          const isPaidOrd = String(orderData.payment_status || '').toLowerCase() === 'paid';
          const gt = Number(orderData.grand_total) || 0;
          setPaymentLedger({
            grand_total: gt,
            total_paid: isPaidOrd ? gt : 0,
            remaining_due: isPaidOrd ? 0 : gt,
            is_partial: false,
            payments: [],
          });
        }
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
        fetchPaymentsForOrder(data.order.id);
      }
      toast(successMessage);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const loadPathaoStoresForModal = async () => {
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
  };

  const handleShippingSystemChange = async (val: string) => {
    if (!order) return;
    if (val === 'pathao') {
      setShowPathaoModal(true);
      await loadPathaoStoresForModal();
      return;
    }

    if (val === 'steadfast') {
      setShowSteadfastModal(true);
      return;
    }

    setShippingMethod('');
    handleSaveDetails({ shipping_method: '' }, 'Shipping system cleared.');
  };

  const openPayModal = () => {
    const due = Math.max(0, Number(paymentLedger.remaining_due) || 0);
    setPayAmountInput(due > 0 ? String(Math.round(due * 100) / 100) : '');
    setPayMethodInput('cash');
    setPayDateInput(getLocalDateString());
    setPayNoteInput('');
    setShowPayModal(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const amt = Number(payAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast('Enter a valid payment amount.');
      return;
    }
    setSavingPayment(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amt,
          payment_method: payMethodInput,
          payment_date: payDateInput || getLocalDateString(),
          note: payNoteInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record payment');
      if (data.order) {
        setOrder(data.order);
        setPaymentStatus(String(data.order.payment_status || 'unpaid').toLowerCase() === 'paid' ? 'paid' : 'unpaid');
      }
      setPaymentLedger({
        grand_total: Number(data.grand_total) || 0,
        total_paid: Number(data.total_paid) || 0,
        remaining_due: Number(data.remaining_due) || 0,
        is_partial: Boolean(data.is_partial),
        payments: Array.isArray(data.payments) ? data.payments : [],
      });
      setShowPayModal(false);
      toast(
        Number(data.remaining_due) <= 0
          ? `Payment recorded (${formatCurrency2(amt)}). Order is now Paid!`
          : `Partial payment recorded (${formatCurrency2(amt)}). Remaining due: ${formatCurrency2(data.remaining_due)}`
      );
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDeletePayment = async (paymentId: number) => {
    if (!order) return;
    const ok = await confirm({
      title: 'Delete payment record?',
      description: 'Deleting this payment will recalculate remaining due and revert status to Unpaid if balance remains.',
      confirmText: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/orders/${order.id}/payments/${paymentId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete payment');
      if (data.order) {
        setOrder(data.order);
        setPaymentStatus(String(data.order.payment_status || 'unpaid').toLowerCase() === 'paid' ? 'paid' : 'unpaid');
      }
      setPaymentLedger({
        grand_total: Number(data.grand_total) || 0,
        total_paid: Number(data.total_paid) || 0,
        remaining_due: Number(data.remaining_due) || 0,
        is_partial: Boolean(data.is_partial),
        payments: Array.isArray(data.payments) ? data.payments : [],
      });
      toast('Payment record removed.');
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    }
  };

  const getExchangeCourierCodDue = (ex: any) => {
    if (!order) return 0;
    const isPaid = String(order.payment_status || '').trim().toLowerCase() === 'paid';
    const ledgerDue = Number(paymentLedger.remaining_due);
    if (isPaid) {
      const extraPayable = Math.max(0, (Number(ex?.new_total) || 0) - (Number(ex?.previous_total) || 0));
      const extraCollected = Math.max(0, Number(ex?.extra_collected) || 0);
      return Math.max(0, Math.round(Math.min(extraPayable - extraCollected, Number.isFinite(ledgerDue) ? ledgerDue : extraPayable)));
    }
    const fullTotal = Number(ex?.new_total ?? order.grand_total) || 0;
    return Math.max(0, Math.round(Number.isFinite(ledgerDue) ? Math.min(fullTotal, ledgerDue) : fullTotal));
  };

  const openExchangeCourierModal = async (ex: any) => {
    if (!order) return;
    const defaultProvider: 'pathao' | 'steadfast' =
      shippingMethod === 'steadfast' || order.steadfast_consignment_id ? 'steadfast' : 'pathao';
    const defaultCod = getExchangeCourierCodDue(ex);
    setExchangeCourierTarget(ex);
    setExchangeCourierProvider(defaultProvider);
    setExchangeCodInput(String(Math.round(defaultCod)));
    if (defaultProvider === 'pathao' || pathaoStores.length === 0) {
      await loadPathaoStoresForModal();
    }
  };

  const handleConfirmExchangeCourierBooking = async () => {
    if (!order || !exchangeCourierTarget) return;
    if (exchangeCourierProvider === 'pathao' && !selectedPathaoStoreId) {
      toast('Please select a Pathao Store.');
      return;
    }
    setBookingCourier(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/exchanges/${exchangeCourierTarget.id}/send-courier`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: exchangeCourierProvider,
          store_id: exchangeCourierProvider === 'pathao' ? selectedPathaoStoreId : undefined,
          cod_amount: Math.max(0, Math.round(Number(exchangeCodInput) || 0)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to book exchange courier');
      if (data.order) {
        setOrder(data.order);
        setDeliveryStatus(String(data.order.delivery_status || deliveryStatus).toLowerCase());
        setShippingMethod(String(data.order.shipping_method || shippingMethod).toLowerCase());
      }
      await fetchExchangesForOrder(order.id);
      setExchangeCourierTarget(null);
      toast(`Exchange booked to ${exchangeCourierProvider.toUpperCase()} (${data.consignment_id}).`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setBookingCourier(false);
    }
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
      fetchExchangesForOrder(order.id);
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
      fetchExchangesForOrder(order.id);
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
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button variant="ghost" size="sm" iconLeft="chevron_left" onClick={() => navigate('/orders')}>
          Back to Orders
        </Button>
        <div className="flex items-center gap-2">
          {paymentLedger.remaining_due > 0 && (
            <Button
              variant="success"
              size="sm"
              iconLeft="payments"
              onClick={openPayModal}
            >
              Pay Now
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            iconLeft="exchange"
            onClick={() => navigate(`/orders/${order.id}/exchange`)}
          >
            Exchange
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
              {paymentLedger.remaining_due > 0 && (
                <div className="mt-1.5 text-[11px] tabular-nums text-warning">
                  {paymentLedger.total_paid > 0
                    ? `Paid ${formatCurrency2(paymentLedger.total_paid)} · Due ${formatCurrency2(paymentLedger.remaining_due)}`
                    : `Due: ${formatCurrency2(paymentLedger.remaining_due)}`}
                </div>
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
                  className="flex h-9 w-full cursor-not-allowed select-none items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container px-2.5 text-xs font-medium text-on-surface-muted"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <CourierLogo
                      provider={hasPathaoBooking ? 'pathao' : hasSteadfastBooking ? 'steadfast' : shippingMethod}
                      size={15}
                    />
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
                  </span>
                  <Icon name="lock" size={13} className="shrink-0 text-on-surface-muted" />
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="od-shipping-system" className="mb-1.5 block text-xs font-medium text-on-surface-variant">
                  Shipping System
                </label>
                <div className="flex items-center gap-2">
                  {(shippingMethod === 'pathao' || shippingMethod === 'steadfast') && (
                    <CourierLogo provider={shippingMethod} size={18} />
                  )}
                  <select
                    id="od-shipping-system"
                    disabled={saving || bookingCourier}
                    value={['steadfast', 'pathao'].includes(shippingMethod) ? shippingMethod : ''}
                    onChange={(e) => handleShippingSystemChange(e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-md border border-outline-variant bg-surface-container-low px-2.5 text-xs font-medium text-on-surface focus:border-primary focus:outline-none"
                  >
                    <option value="">None</option>
                    <option value="steadfast">Steadfast</option>
                    <option value="pathao">Pathao</option>
                  </select>
                </div>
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
            <div className="mt-3 space-y-3 print:hidden">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                {trackingCodeField}
                {exchanges
                  .filter(
                    (e) =>
                      Boolean(e.courier_consignment_id) &&
                      String(e.courier_consignment_id) !== String(order.pathao_consignment_id || '') &&
                      String(e.courier_consignment_id) !== String(order.steadfast_consignment_id || '')
                  )
                  .map((e, i) => (
                    <div key={`top-ex-cid-${e.id}`}>
                      {renderReadOnlyField(
                        `od-ex-cid-${e.id}`,
                        `Exchange #${exchanges.length - i} (${String(e.courier_provider || 'courier').toUpperCase()})`,
                        String(e.courier_consignment_id || '—'),
                        e.courier_tracking_code ? `Tracking: ${e.courier_tracking_code}` : undefined
                      )}
                    </div>
                  ))}
              </div>
              {hasSteadfastBooking && (
                <SteadfastParcelTimeline
                  orderId={order.id}
                  invoice={order.code}
                  trackingCode={order.steadfast_tracking_code}
                />
              )}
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
              <SteadfastRiskCheck phone={parsedShipping.phone} compact />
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
            {paymentLedger.total_paid > 0 && paymentLedger.remaining_due > 0 && (
              <>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-semibold text-success">Paid :</dt>
                  <dd className="font-semibold tabular-nums text-success">{formatCurrency2(paymentLedger.total_paid)}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="font-semibold text-warning">Remaining Due :</dt>
                  <dd className="font-bold tabular-nums text-warning">{formatCurrency2(paymentLedger.remaining_due)}</dd>
                </div>
              </>
            )}
          </dl>
        </div>
      </Card>

      {/* Walk-in / Partial Payment History Card */}
      <Card padding="none" className="overflow-hidden print:hidden">
        <CardHeader
          icon="payments"
          title="Payment History"
          description="Partial & full payments recorded with exact payment dates"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="success">Paid: {formatCurrency2(paymentLedger.total_paid)}</Badge>
              <Badge tone={paymentLedger.remaining_due > 0 ? 'warning' : 'neutral'}>
                Due: {formatCurrency2(paymentLedger.remaining_due)}
              </Badge>
              {paymentLedger.remaining_due > 0 && (
                <Button variant="primary" size="xs" iconLeft="payments" onClick={openPayModal}>
                  Pay Now
                </Button>
              )}
            </div>
          }
        />

        {paymentLedger.payments.length === 0 ? (
          <EmptyState
            compact
            icon="payments"
            title={paymentLedger.remaining_due > 0 ? 'No partial or full payments recorded yet' : 'Paid in full'}
            description={
              paymentLedger.remaining_due > 0
                ? 'Click Pay Now to record a partial or full payment for this order.'
                : 'No separate counter installments logged.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table text-xs">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Method</th>
                  <th>Source / Note</th>
                  <th className="num">Amount Paid</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {paymentLedger.payments.map((pm) => (
                  <tr key={pm.id}>
                    <td className="whitespace-nowrap font-medium tabular-nums text-on-surface">{pm.payment_date}</td>
                    <td>
                      <Badge tone="neutral">{String(pm.payment_method || 'cash').toUpperCase()}</Badge>
                    </td>
                    <td className="text-on-surface-variant">
                      {pm.note || (pm.source === 'exchange' ? 'Exchange extra payment' : 'Counter / Walk-in payment')}
                    </td>
                    <td className="num font-bold text-success">{formatCurrency2(pm.amount)}</td>
                    <td className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        iconLeft="delete"
                        title="Remove payment record"
                        onClick={() => handleDeletePayment(Number(pm.id))}
                        className="hover:!text-error"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Exchange History & Courier Booking List */}
      <Card padding="none" className="overflow-hidden print:hidden">
        <CardHeader
          icon="exchange"
          title="Exchange"
          description="Previous vs last exchanged products, discount comparison & courier booking"
          actions={
            <div className="flex items-center gap-2">
              <Badge tone={exchanges.length > 0 ? 'primary' : 'neutral'}>
                {exchanges.length} {exchanges.length === 1 ? 'exchange' : 'exchanges'}
              </Badge>
              <Button
                variant="outline"
                size="xs"
                iconLeft="exchange"
                onClick={() => navigate(`/orders/${order.id}/exchange`)}
              >
                New exchange
              </Button>
            </div>
          }
        />

        {exchanges.length === 0 ? (
          <EmptyState
            compact
            icon="exchange"
            title="No exchange recorded for this order"
            description="Click Exchange to swap products, update quantities, adjust discount and track stock changes."
          />
        ) : (
          <div className="divide-y divide-outline-variant">
            {exchanges.map((ex, exIdx) => {
              const prevItems: any[] = Array.isArray(ex.previous_items) ? ex.previous_items : [];
              const nextItems: any[] = Array.isArray(ex.new_items) ? ex.new_items : [];
              const stockAdj: any[] = Array.isArray(ex.stock_adjustments) ? ex.stock_adjustments : [];

              // Identify unchanged vs changed items (only exchanged items get Old / New markers)
              const sigKey = (it: any) =>
                `${Number(it.product_id)}::${String(it.variation || 'Standard').trim().toLowerCase()}::${Math.max(1, Number(it.quantity) || 1)}`;
              const nextSigCounts = new Map<string, number>();
              for (const n of nextItems) {
                const k = sigKey(n);
                nextSigCounts.set(k, (nextSigCounts.get(k) || 0) + 1);
              }
              const prevMatchedFlags = prevItems.map((p) => {
                const k = sigKey(p);
                const rem = nextSigCounts.get(k) || 0;
                if (rem > 0) {
                  nextSigCounts.set(k, rem - 1);
                  return false;
                }
                return true;
              });
              const prevSigCounts = new Map<string, number>();
              for (const p of prevItems) {
                const k = sigKey(p);
                prevSigCounts.set(k, (prevSigCounts.get(k) || 0) + 1);
              }
              const nextMatchedFlags = nextItems.map((n) => {
                const k = sigKey(n);
                const rem = prevSigCounts.get(k) || 0;
                if (rem > 0) {
                  prevSigCounts.set(k, rem - 1);
                  return false;
                }
                return true;
              });

              const origCourierList: { label: string; provider: string; cid: string }[] = [];
              if (order.pathao_consignment_id) {
                origCourierList.push({ label: 'Original', provider: 'pathao', cid: String(order.pathao_consignment_id) });
              }
              if (order.steadfast_consignment_id || order.steadfast_tracking_code) {
                origCourierList.push({
                  label: 'Original',
                  provider: 'steadfast',
                  cid: String(order.steadfast_consignment_id || order.steadfast_tracking_code),
                });
              }
              const exOwnCid = String(ex.courier_consignment_id || '').trim();
              const exOwnProvider = String(ex.courier_provider || '').trim().toLowerCase();
              const isSameAsOriginal = origCourierList.some((o) => o.cid === exOwnCid && o.cid !== '');

              const renderSnapshotCol = (
                heading: string,
                tone: 'previous' | 'last',
                colItems: any[],
                changedFlags: boolean[],
                discountVal: number,
                totalVal: number
              ) => (
                <div className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                      {heading}
                    </span>
                    <Badge tone={tone === 'last' ? 'primary' : 'neutral'}>
                      {colItems.length} {colItems.length === 1 ? 'item' : 'items'}
                    </Badge>
                  </div>
                  <div className="space-y-2.5">
                    {colItems.map((it, i) => {
                      const isChanged = changedFlags[i];
                      return (
                        <div
                          key={`${tone}-${ex.id}-${i}`}
                          className={cx(
                            'flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs',
                            isChanged && tone === 'previous'
                              ? 'border-warning/60 bg-warning/[0.06]'
                              : isChanged && tone === 'last'
                                ? 'border-success/60 bg-success/[0.06]'
                                : 'border-outline-variant bg-surface'
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <ProductThumb src={it.thumbnail_url} alt={it.product_name || 'Product'} size="sm" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {isChanged && (
                                  <Badge tone={tone === 'previous' ? 'warning' : 'success'}>
                                    {tone === 'previous' ? 'Old' : 'New'}
                                  </Badge>
                                )}
                                <p className="truncate font-semibold text-on-surface">
                                  {it.product_name || `Product #${it.product_id}`}
                                </p>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-on-surface-variant">
                                {it.variation || 'Standard'}
                                {it.sku ? ` · ${it.sku}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <p className="font-semibold text-on-surface">
                              {it.quantity} × {formatCurrency2(it.unit_price)}
                            </p>
                            <p className="text-[11px] font-bold text-primary">{formatCurrency2(it.line_total)}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-3 space-y-1 border-t border-outline-variant pt-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-on-surface-variant">
                        {tone === 'previous' ? 'Previous Discount' : 'After Exchange Discount'}
                      </span>
                      <span className={cx('font-semibold tabular-nums', tone === 'last' ? 'text-accent-fg' : 'text-on-surface')}>
                        {formatCurrency2(discountVal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-semibold text-on-surface">
                        {tone === 'previous' ? 'Previous Total' : 'Last Total'}
                      </span>
                      <span className="font-bold tabular-nums text-on-surface">{formatCurrency2(totalVal)}</span>
                    </div>
                  </div>
                </div>
              );

              return (
                <div key={ex.id} className="space-y-4 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="primary">Exchange #{exchanges.length - exIdx}</Badge>
                      <span className="text-xs tabular-nums text-on-surface-variant">
                        {formatDetailDateTime(ex.created_at)}
                      </span>
                      {ex.exchange_note && (
                        <span className="rounded-md bg-surface-container px-2 py-0.5 text-xs text-on-surface-variant">
                          {ex.exchange_note}
                        </span>
                      )}
                    </div>

                    {/* Side-by-side Courier IDs + Send to Courier button right beside Courier ID */}
                    <div className="flex flex-wrap items-center gap-2">
                      {origCourierList.map((oc, oIdx) => (
                        <React.Fragment key={`orig-cid-${ex.id}-${oIdx}`}>
                          <Badge tone="neutral">
                            <CourierLogo provider={oc.provider} size={13} />
                            <span className="font-mono text-[11px]">
                              {oc.label}: {oc.provider.toUpperCase()} · {oc.cid}
                            </span>
                          </Badge>
                        </React.Fragment>
                      ))}

                      {exOwnCid && !isSameAsOriginal && (
                        <Badge tone="success">
                          {exOwnProvider && <CourierLogo provider={exOwnProvider} size={13} />}
                          <span className="font-mono text-[11px]">
                            Exchange: {(exOwnProvider || 'courier').toUpperCase()} · {exOwnCid}
                          </span>
                        </Badge>
                      )}

                      {(!exOwnCid || isSameAsOriginal) && (
                        <Button
                          size="xs"
                          variant="accent"
                          iconLeft="local_shipping"
                          disabled={bookingCourier}
                          onClick={() => openExchangeCourierModal(ex)}
                        >
                          Send to Courier
                        </Button>
                      )}

                      {paymentLedger.remaining_due > 0 && (
                        <Button
                          size="xs"
                          variant="success"
                          iconLeft="payments"
                          onClick={openPayModal}
                        >
                          Pay Now
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Previous vs Last Products + Discount Comparison */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {renderSnapshotCol(
                      'Previous product(s)',
                      'previous',
                      prevItems,
                      prevMatchedFlags,
                      Number(ex.previous_discount) || 0,
                      Number(ex.previous_total) || 0
                    )}
                    {renderSnapshotCol(
                      'Last product(s) after exchange',
                      'last',
                      nextItems,
                      nextMatchedFlags,
                      Number(ex.new_discount) || 0,
                      Number(ex.new_total) || 0
                    )}
                  </div>

                  {/* Stock Adjustments & Extra Payment Log */}
                  {(stockAdj.length > 0 || Number(ex.extra_payable) > 0 || Number(ex.extra_collected) > 0) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {stockAdj.length > 0 && (
                        <>
                          <span className="font-semibold text-on-surface-variant">Stock changes (MySQL & SQLite):</span>
                          {stockAdj.map((adj, aIdx) => (
                            <React.Fragment key={`${ex.id}-adj-${aIdx}`}>
                              <Badge tone={Number(adj.delta) > 0 ? 'success' : 'warning'}>
                                {adj.product_name} ({adj.variation}): {Number(adj.delta) > 0 ? `+${adj.delta}` : adj.delta}
                              </Badge>
                            </React.Fragment>
                          ))}
                        </>
                      )}
                      {Number(ex.extra_payable) > 0 && (
                        <Badge tone="neutral">Extra payable: {formatCurrency2(ex.extra_payable)}</Badge>
                      )}
                      {Number(ex.extra_collected) > 0 && (
                        <Badge tone="success">
                          Extra collected: {formatCurrency2(ex.extra_collected)}
                          {ex.extra_payment_method ? ` (${String(ex.extra_payment_method).toUpperCase()})` : ''}
                        </Badge>
                      )}
                      {Number(ex.extra_payable) > 0 && (
                        <Badge tone={getExchangeCourierCodDue(ex) > 0 ? 'warning' : 'success'}>
                          Courier COD due: {formatCurrency2(getExchangeCourierCodDue(ex))}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Pathao Store Selection Modal */}
      <Modal
        open={showPathaoModal}
        onClose={() => {
          if (!bookingCourier) setShowPathaoModal(false);
        }}
        size="md"
        title={
          <span className="inline-flex items-center gap-2">
            <CourierLogo provider="pathao" size={20} />
            <span>Select Pathao Store</span>
          </span>
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setShowPathaoModal(false)} disabled={bookingCourier}>
              Close
            </Button>
            <Button
              variant="primary"
              className="!border-[#e83330] !bg-[#e83330] !text-white hover:!border-[#cf2825] hover:!bg-[#cf2825]"
              onClick={handleConfirmPathaoBooking}
              isLoading={bookingCourier}
              loadingText="Creating…"
              disabled={loadingPathaoStores || !selectedPathaoStoreId}
            >
              <CourierLogo provider="pathao" size={16} />
              <span>Confirm</span>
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
        title={
          <span className="inline-flex items-center gap-2">
            <CourierLogo provider="steadfast" size={18} />
            <span>Steadfast Courier</span>
          </span>
        }
      >
        <div className="flex flex-col items-center py-3 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center bg-transparent">
            <CourierLogo provider="steadfast" size={44} />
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
              className="!border-[#00a862] !bg-[#00a862] !text-white hover:!border-[#009154] hover:!bg-[#009154]"
              onClick={handleConfirmSteadfastBooking}
              isLoading={bookingCourier}
              loadingText="Creating…"
            >
              <CourierLogo provider="steadfast" size={16} />
              <span>Confirm</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Send Exchange Order to Courier Modal */}
      <Modal
        open={Boolean(exchangeCourierTarget)}
        onClose={() => {
          if (!bookingCourier) setExchangeCourierTarget(null);
        }}
        size="md"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="local_shipping" size={18} className="text-primary" />
            <span>Send Exchange Order to Courier</span>
          </span>
        }
        description="Book a courier parcel for this exchanged order."
        footer={
          <>
            <Button variant="outline" onClick={() => setExchangeCourierTarget(null)} disabled={bookingCourier}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className={
                exchangeCourierProvider === 'pathao'
                  ? '!border-[#e83330] !bg-[#e83330] !text-white hover:!border-[#cf2825] hover:!bg-[#cf2825]'
                  : '!border-[#00a862] !bg-[#00a862] !text-white hover:!border-[#009154] hover:!bg-[#009154]'
              }
              onClick={handleConfirmExchangeCourierBooking}
              isLoading={bookingCourier}
              loadingText="Booking…"
              disabled={exchangeCourierProvider === 'pathao' && (loadingPathaoStores || !selectedPathaoStoreId)}
            >
              <CourierLogo provider={exchangeCourierProvider} size={15} />
              <span>Send to {exchangeCourierProvider === 'pathao' ? 'Pathao' : 'Steadfast'}</span>
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {(['pathao', 'steadfast'] as const).map((prov) => {
              const selected = exchangeCourierProvider === prov;
              return (
                <button
                  key={prov}
                  type="button"
                  onClick={() => {
                    setExchangeCourierProvider(prov);
                    if (prov === 'pathao' && pathaoStores.length === 0) loadPathaoStoresForModal();
                  }}
                  className={cx(
                    'flex items-center justify-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors',
                    selected
                      ? 'border-primary bg-primary-soft/50 text-on-surface'
                      : 'border-outline-variant bg-surface text-on-surface-variant hover:bg-surface-hover'
                  )}
                >
                  <CourierLogo provider={prov} size={20} />
                  <span>{prov === 'pathao' ? 'Pathao' : 'Steadfast'}</span>
                </button>
              );
            })}
          </div>

          <div>
            <label htmlFor="ex-cod-amt" className="ui-label">
              COD Amount to Collect (৳)
            </label>
            <input
              id="ex-cod-amt"
              type="number"
              min="0"
              step="1"
              value={exchangeCodInput}
              onChange={(e) => setExchangeCodInput(e.target.value)}
              className="ui-input tabular-nums"
            />
            <p className="ui-hint">
              {String(order.payment_status || '').trim().toLowerCase() === 'paid'
                ? `Payment Status is Paid — pre-filled with remaining extra amount due (${formatCurrency2(exchangeCodInput)}).`
                : `Payment Status is Unpaid — pre-filled with full order amount (${formatCurrency2(exchangeCodInput)}).`}
            </p>
          </div>

          {exchangeCourierProvider === 'pathao' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-on-surface">Pathao Store</p>
              {loadingPathaoStores ? (
                <div className="flex items-center gap-2 py-4 text-xs text-on-surface-variant">
                  <Icon name="progress_activity" size={16} className="animate-spin text-primary" />
                  Loading Pathao stores…
                </div>
              ) : pathaoStoresError ? (
                <div className="rounded-lg border border-error/30 bg-error/[0.06] px-3 py-2 text-xs text-error">
                  {pathaoStoresError}
                </div>
              ) : (
                <div className="max-h-48 space-y-2 overflow-y-auto">
                  {pathaoStores.map((store) => {
                    const selected = Number(selectedPathaoStoreId) === Number(store.store_id);
                    return (
                      <label
                        key={store.store_id}
                        className={cx(
                          'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors',
                          selected ? 'border-primary bg-primary-soft/40' : 'border-outline-variant hover:bg-surface-container-low'
                        )}
                      >
                        <input
                          type="radio"
                          name="ex-pathao-store"
                          checked={selected}
                          onChange={() => setSelectedPathaoStoreId(Number(store.store_id))}
                          className="mt-0.5 accent-primary"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface">{store.store_name}</p>
                          {store.store_address && <p className="text-[11px] text-on-surface-muted">{store.store_address}</p>}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Pay Now (Full / Partial Payment) Modal */}
      <Modal
        open={showPayModal}
        onClose={() => {
          if (!savingPayment) setShowPayModal(false);
        }}
        as="form"
        onSubmit={handleRecordPayment}
        size="sm"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="payments" size={18} className="text-primary" />
            <span>Record Order Payment</span>
          </span>
        }
        description={`Order #${order.code || order.id} — Record full or partial payment with date.`}
        footer={
          <>
            <Button variant="outline" onClick={() => setShowPayModal(false)} disabled={savingPayment}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={savingPayment} loadingText="Saving…">
              Save payment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs">
            <div>
              <span className="block text-on-surface-muted">Total</span>
              <span className="font-bold tabular-nums text-on-surface">{formatCurrency2(paymentLedger.grand_total)}</span>
            </div>
            <div>
              <span className="block text-on-surface-muted">Paid</span>
              <span className="font-bold tabular-nums text-success">{formatCurrency2(paymentLedger.total_paid)}</span>
            </div>
            <div>
              <span className="block text-on-surface-muted">Due</span>
              <span className="font-bold tabular-nums text-warning">{formatCurrency2(paymentLedger.remaining_due)}</span>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label htmlFor="od-pay-amt" className="ui-label !mb-0">
                Payment Amount (৳)
              </label>
              <button
                type="button"
                onClick={() => setPayAmountInput(String(Math.round(paymentLedger.remaining_due * 100) / 100))}
                className="text-[11px] font-semibold text-primary hover:underline"
              >
                Full Due ({formatCurrency2(paymentLedger.remaining_due)})
              </button>
            </div>
            <input
              id="od-pay-amt"
              type="number"
              min="1"
              max={paymentLedger.remaining_due}
              step="any"
              required
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              className="ui-input text-base font-bold tabular-nums"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="od-pay-date" className="ui-label">
                Payment Date
              </label>
              <input
                id="od-pay-date"
                type="date"
                required
                value={payDateInput}
                onChange={(e) => setPayDateInput(e.target.value)}
                className="ui-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="od-pay-method" className="ui-label">
                Method
              </label>
              <select
                id="od-pay-method"
                value={payMethodInput}
                onChange={(e) => setPayMethodInput(e.target.value)}
                className="ui-input"
              >
                <option value="cash">Cash</option>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="card">Card</option>
                <option value="bank">Bank</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="od-pay-note" className="ui-label">
              Note (optional)
            </label>
            <input
              id="od-pay-note"
              type="text"
              placeholder="e.g. Partial cash received at counter"
              value={payNoteInput}
              onChange={(e) => setPayNoteInput(e.target.value)}
              className="ui-input"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
