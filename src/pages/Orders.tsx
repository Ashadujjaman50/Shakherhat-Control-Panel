import React, { useEffect, useRef, useState } from "react";
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CourierLogo, EmptyState, InlineAlert, KeyValue, Modal, PageHeader, ProductThumb, SearchInput, SegmentedControl,
  StatusBadge, TableSkeleton, Tabs, Skeleton, cx, prettyStatus,
} from '../components/ui/primitives.js';
import type { BadgeTone } from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField, QtyStepper } from '../components/ui/inputs.js';
import { formatBDT, formatLocalDateTime, getLocalDateString, getOrderCourierInfo, getOrderItemEditEligibility, parseShippingAddress } from '../utils/orderHelpers.js';
import { downloadOrderInvoicePdf, printOrderDocument } from '../utils/orderPrint.js';
import { SteadfastParcelTimeline, SteadfastRiskCheck } from '../components/SteadfastInsights.js';

interface EditableOrderItem {
  id: string;
  order_detail_id?: number;
  product_id: number;
  name: string;
  variation: string;
  original_variation?: string;
  original_quantity?: number;
  price: number;
  quantity: number;
  thumbnail_url?: string | null;
  available_variations: string[];
  available_variation_stocks: { variant: string; qty: number }[];
}

function VariationStockSelect({
  value,
  originalValue,
  options,
  disabled,
  ariaLabel,
  onChange,
}: {
  value: string;
  originalValue?: string;
  options: { variant: string; qty: number }[];
  disabled?: boolean;
  ariaLabel: string;
  onChange: (nextVariant: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 220 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const currentOpt = options.find((o) => o.variant === value);
  const currentQty = currentOpt ? currentOpt.qty : 0;

  const toggleOpen = () => {
    if (disabled) return;
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuW = Math.max(220, rect.width);
      const maxLeft = Math.max(8, window.innerWidth - menuW - 12);
      const fitsBelow = rect.bottom + 240 < window.innerHeight;
      setPos({
        top: fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - 220),
        left: Math.min(rect.left, maxLeft),
        width: menuW,
      });
    }
    setOpen((prev) => !prev);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        disabled={disabled}
        onClick={toggleOpen}
        className="ui-input ui-input-sm flex w-full min-w-[180px] max-w-[260px] items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="truncate text-on-surface">
          {value}{' '}
          <span className={cx('tabular-nums', currentQty <= 0 ? 'text-error' : 'text-on-surface-variant')}>
            ({currentQty})
          </span>
        </span>
        <Icon name="chevron_down" size={14} className="shrink-0 text-on-surface-muted" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{ top: pos.top, left: pos.left, minWidth: pos.width }}
            className="custom-scrollbar fixed z-[230] max-h-60 max-w-[300px] overflow-y-auto rounded-xl border border-outline-variant bg-surface-raised p-1 shadow-xl"
          >
            {options.map((opt) => {
              const isSelected = opt.variant === value;
              const isOrderedOut = Boolean(originalValue && opt.variant === originalValue && opt.qty <= 0);
              const isOutOfStock = opt.qty <= 0;
              return (
                <button
                  key={opt.variant}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isOutOfStock}
                  onClick={() => {
                    if (isOutOfStock) return;
                    onChange(opt.variant);
                    setOpen(false);
                  }}
                  className={cx(
                    'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                    isSelected && 'bg-primary/10 font-semibold text-primary',
                    !isOutOfStock && !isSelected && 'text-on-surface hover:bg-surface-container',
                    isOutOfStock && 'cursor-not-allowed opacity-45'
                  )}
                >
                  <span className="truncate">
                    {opt.variant}
                    {isOrderedOut ? ' · Ordered' : ''}
                  </span>
                  <span
                    className={cx(
                      'shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                      isOutOfStock ? 'bg-error/10 text-error' : 'bg-surface-container text-on-surface-variant'
                    )}
                  >
                    {opt.qty}
                  </span>
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}

function isSteadfastPartialReturnStatus(rawStatus: any): boolean {
  const norm = String(rawStatus || '').trim().replace(/[\s_()-]+/g, ' ').toLowerCase();
  return norm.includes('partial');
}

function OrderNoteBadge({ note }: { note: string }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeLeft: boolean }>({
    top: 0,
    left: 0,
    placeLeft: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const visible = hovered || pinned;

  const updateCoords = () => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estWidth = 260;
    const placeLeft = rect.right + 12 + estWidth > window.innerWidth;
    setCoords({
      top: rect.top + rect.height / 2,
      left: placeLeft ? rect.left - 10 : rect.right + 10,
      placeLeft,
    });
  };

  useEffect(() => {
    if (!visible) return;
    updateCoords();
    const onScrollOrResize = () => updateCoords();
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [visible]);

  useEffect(() => {
    if (!pinned) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (
        btnRef.current?.contains(e.target as Node) ||
        popRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setPinned(false);
      setHovered(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pinned]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label="View order note"
        onMouseEnter={() => {
          updateCoords();
          setHovered(true);
        }}
        onMouseLeave={() => setHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          updateCoords();
          setPinned((prev) => !prev);
        }}
        className="inline-flex h-[18px] w-[18px] items-center justify-center rounded bg-sky-500 text-white shadow-2xs transition-colors hover:bg-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-400/50"
      >
        <svg viewBox="0 0 16 16" fill="none" className="h-3 w-3" aria-hidden="true">
          <path
            d="M3.25 2.5h9.5c.41 0 .75.34.75.75v6.56c0 .2-.08.39-.22.53l-2.94 2.94a.75.75 0 0 1-.53.22H3.25a.75.75 0 0 1-.75-.75v-9.5c0-.41.34-.75.75-.75Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M5 5.75h6M5 8.5h4.25M9.75 13.25v-3.5h3.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {visible &&
        createPortal(
          <div
            ref={popRef}
            role="tooltip"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: coords.placeLeft ? 'translate(-100%, -50%)' : 'translate(0, -50%)',
            }}
            className="z-[9999] max-w-[260px] rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium leading-relaxed text-white shadow-xl"
          >
            <span
              className={cx(
                'pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 bg-slate-900',
                coords.placeLeft ? '-right-1' : '-left-1'
              )}
            />
            <div className="relative whitespace-pre-wrap break-words">{note}</div>
          </div>,
          document.body
        )}
    </>
  );
}

interface PartialReturnLineItem {
  order_detail_id: number;
  product_id: number;
  product_name: string;
  variation: string;
  thumbnail_url?: string | null;
  ordered_qty: number;
  unit_price: number;
  kept_qty: number;
  tax: number;
  coupon_discount: number;
}

export default function Orders() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<any[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewOrder, setPreviewOrder] = useState<any | null>(null);
  const [modalMode, setModalMode] = useState<'courier' | 'edit_cost' | null>(null);
  const [selectedOrders, setSelectedOrders] = useState<Set<number>>(new Set());
  const [syncingPathao, setSyncingPathao] = useState(false);
  const [livePathaoData, setLivePathaoData] = useState<any | null>(null);
  const [updatingPathao, setUpdatingPathao] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [sendingToCourier, setSendingToCourier] = useState(false);
  const [manualConsignmentId, setManualConsignmentId] = useState("");
  const [savingManualConsignment, setSavingManualConsignment] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const { toast, confirm } = useFeedback();

  // Unified Courier + Order Editing UI State
  const [selectedCourierProvider, setSelectedCourierProvider] = useState<'pathao' | 'steadfast'>('pathao');
  const [steadfastConsignmentInput, setSteadfastConsignmentInput] = useState('');
  const [savingSteadfastConsignment, setSavingSteadfastConsignment] = useState(false);
  const [syncingSteadfast, setSyncingSteadfast] = useState(false);
  const [liveSteadfastData, setLiveSteadfastData] = useState<any | null>(null);
  const [updatingSteadfast, setUpdatingSteadfast] = useState(false);
  const [manualOrderStatus, setManualOrderStatus] = useState('pending');
  const [savingStatus, setSavingStatus] = useState(false);
  const [restoreStockOnSync, setRestoreStockOnSync] = useState(true);
  const [pathaoReturnCustomerPaid, setPathaoReturnCustomerPaid] = useState<string>('0');
  const [pathaoReturnDeliveryFee, setPathaoReturnDeliveryFee] = useState<string>('0');
  const [pathaoReturnCharge, setPathaoReturnCharge] = useState<string>('0');
  const [pathaoReturnPackaging, setPathaoReturnPackaging] = useState<string>('0');
  const [partialReturnMode, setPartialReturnMode] = useState<'partial' | 'return_all'>('partial');
  const [partialReturnItems, setPartialReturnItems] = useState<PartialReturnLineItem[]>([]);
  const [partialDeliveryCharge, setPartialDeliveryCharge] = useState<string>('0');
  const [partialCourierDeliveryFee, setPartialCourierDeliveryFee] = useState<string>('115');
  const [partialPackagingCost, setPartialPackagingCost] = useState<string>('0');
  const [partialDiscount, setPartialDiscount] = useState<string>('0');
  const [partialMarkPaid, setPartialMarkPaid] = useState(false);
  const [loadingPartialItems, setLoadingPartialItems] = useState(false);
  const [partialAlreadyRestored, setPartialAlreadyRestored] = useState(false);
  const [partialOrderTax, setPartialOrderTax] = useState<number>(0);

  // Order Items Editor UI State
  const [editableItems, setEditableItems] = useState<EditableOrderItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [savingItems, setSavingItems] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [orderShippingTotal, setOrderShippingTotal] = useState<number>(0);
  const [orderTaxTotal, setOrderTaxTotal] = useState<number>(0);
  const [orderDiscountTotal, setOrderDiscountTotal] = useState<number>(0);

  // Courier & Packaging Cost UI State
  const [expenseProvider, setExpenseProvider] = useState<'pathao' | 'steadfast' | 'manual'>('steadfast');
  const [courierFeeInput, setCourierFeeInput] = useState<string>('0');
  const [packagingCostInput, setPackagingCostInput] = useState<string>('0');
  const [returnFeeInput, setReturnFeeInput] = useState<string>('0');
  const [codCommissionInput, setCodCommissionInput] = useState<string>('0');
  const [codCommissionManual, setCodCommissionManual] = useState(false);
  const [customerPaidReturnFeeInput, setCustomerPaidReturnFeeInput] = useState<string>('0');
  const [otherCostInput, setOtherCostInput] = useState<string>('0');
  const [courierFeeDefaults, setCourierFeeDefaults] = useState({
    steadfast_delivery_fee: 115,
    pathao_delivery_fee: 110,
    pathao_return_fee: 60,
    steadfast_return_fee: 0,
    cod_commission_pct: 1,
    packaging_cost: 0,
  });
  const [savingExpense, setSavingExpense] = useState(false);

  const showToast = (msg: string) => toast(msg);

  const [searchQuery, setSearchQuery] = useState("");
  const [courierFilter, setCourierFilter] = useState("All Couriers");
  const [statusFilter, setStatusFilter] = useState("All");
  const [courierStatusFilter, setCourierStatusFilter] = useState("All Courier Statuses");
  const [paymentFilter, setPaymentFilter] = useState("All Payment");

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, courierFilter, statusFilter, courierStatusFilter, paymentFilter]);

  // Selection is tracked by row position on the visible page, so it must be cleared
  // whenever the page or the filtered list changes — otherwise export picks the wrong orders.
  useEffect(() => {
    setSelectedOrders(new Set());
  }, [currentPage, searchQuery, courierFilter, statusFilter, courierStatusFilter, paymentFilter]);

  const refreshOrders = () => {
    fetch('/api/orders')
      .then(res => res.json())
      .then(data => {
        setOrders(data.data || []);
        setLoading(false);
      })
      .catch(err => {
        console.error(err);
        setLoading(false);
      });
  };

  useEffect(() => {
    refreshOrders();
    fetch('/api/pos/products')
      .then(r => r.json())
      .then(d => { if (d.products) setCatalogProducts(d.products); })
      .catch(() => {});
  }, []);

  const openOrderModal = async (order: any, mode: 'courier' | 'edit_cost' = 'courier') => {
    const courierInfo = getOrderCourierInfo(order);
    setPreviewOrder(order);
    setModalMode(mode);
    setLivePathaoData(null);
    setLiveSteadfastData(null);
    setPartialReturnItems([]);
    setPartialReturnMode('partial');
    setPartialDeliveryCharge('0');
    setPartialDiscount('0');
    setPartialMarkPaid(false);
    setPartialAlreadyRestored(false);
    setRestoreStockOnSync(true);
    setSyncError(null);
    setItemSearch('');
    setOrderShippingTotal(0);
    setOrderTaxTotal(0);
    setOrderDiscountTotal(Number(order.coupon_discount) || 0);
    setSelectedCourierProvider(courierInfo.provider === 'Steadfast' ? 'steadfast' : 'pathao');
    setSteadfastConsignmentInput('');
    setManualOrderStatus(order.delivery_status || 'pending');
    if (mode !== 'edit_cost') {
      setLoadingItems(false);
      return;
    }
    setLoadingItems(true);

    try {
      const [itemsRes, expRes] = await Promise.all([
        fetch(`/api/orders/${order.id}/items`),
        fetch(`/api/orders/${order.id}/expenses`),
      ]);
      const itemsData = await itemsRes.json();
      const expData = await expRes.json();

      if (itemsData.success && Array.isArray(itemsData.items)) {
        const loadedShip = itemsData.items.reduce((s: number, it: any) => s + (Number(it.shipping_cost) || 0), 0);
        const loadedTax = itemsData.items.reduce((s: number, it: any) => s + (Number(it.tax) || 0), 0);
        const loadedItemDisc = itemsData.items.reduce((s: number, it: any) => s + (Number(it.coupon_discount) || 0), 0);
        const orderDisc = Number(order.coupon_discount) || 0;
        setOrderShippingTotal(loadedShip);
        setOrderTaxTotal(loadedTax);
        setOrderDiscountTotal(
          orderDisc > 0 && loadedItemDisc > 0 ? Math.max(orderDisc, loadedItemDisc) : orderDisc + loadedItemDisc
        );
        setEditableItems(
          itemsData.items.map((it: any) => {
            const qty = Math.max(1, Number(it.quantity) || 1);
            const totalLine = Number(it.price) || 0;
            const availVars: string[] = it.available_variations || [it.variation || 'Standard'];
            const varStocks: { variant: string; qty: number }[] =
              Array.isArray(it.available_variation_stocks) && it.available_variation_stocks.length > 0
                ? it.available_variation_stocks.map((v: any) => ({
                    variant: String(v.variant || 'Standard'),
                    qty: Number(v.qty) || 0,
                  }))
                : availVars.map((v: string) => ({
                    variant: v,
                    qty: Number(it.available_stock) || 0,
                  }));
            return {
              id: `od-${it.id}`,
              order_detail_id: Number(it.id),
              product_id: Number(it.product_id),
              name: it.product_name || `Product #${it.product_id}`,
              variation: it.variation || 'Standard',
              original_variation: it.variation || 'Standard',
              original_quantity: qty,
              price: Number((totalLine / qty).toFixed(2)),
              quantity: qty,
              thumbnail_url: it.thumbnail_url || null,
              available_variations: availVars,
              available_variation_stocks: varStocks,
            };
          })
        );
      }

      if (expData.fee_defaults) {
        setCourierFeeDefaults(expData.fee_defaults);
      }
      if (expData.success && expData.expense) {
        const expProv = String(expData.expense.courier_provider || '').toLowerCase();
        setExpenseProvider(expProv === 'pathao' ? 'pathao' : expProv === 'steadfast' ? 'steadfast' : 'manual');
        setCourierFeeInput(String(expData.expense.delivery_fee ?? 0));
        setPackagingCostInput(String(expData.expense.packaging_cost ?? 0));
        setReturnFeeInput(String(expData.expense.return_fee ?? 0));
        setCodCommissionInput(String(expData.expense.cod_commission ?? 0));
        setCodCommissionManual(Boolean(expData.expense.cod_commission_manual));
        setCustomerPaidReturnFeeInput(String(expData.expense.customer_paid_delivery_fee ?? 0));
        setOtherCostInput(String(expData.expense.other_cost ?? 0));
      }
    } catch (e) {
      console.error('Failed loading order modal details:', e);
    } finally {
      setLoadingItems(false);
    }
  };

  const filteredOrders = orders.filter(order => {
    let match = true;
    const courierInfo = getOrderCourierInfo(order);

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const { name, phone } = parseShippingAddress(order);

      const sMatch =
        (order.combined_order_id && String(order.combined_order_id).toLowerCase().includes(q)) ||
        (order.code && String(order.code).toLowerCase().includes(q)) ||
        (order.invoice_number && String(order.invoice_number).toLowerCase().includes(q)) ||
        (order.pathao_consignment_id && String(order.pathao_consignment_id).toLowerCase().includes(q)) ||
        (order.steadfast_consignment_id && String(order.steadfast_consignment_id).toLowerCase().includes(q)) ||
        (order.steadfast_tracking_code && String(order.steadfast_tracking_code).toLowerCase().includes(q)) ||
        (name && name.toLowerCase().includes(q)) ||
        (phone && phone.toLowerCase().includes(q));
      if (!sMatch) match = false;
    }

    if (courierFilter !== 'All Couriers') {
      if (courierInfo.provider.toLowerCase() !== courierFilter.toLowerCase()) match = false;
    }

    if (statusFilter !== 'All') {
      // DB values are snake_case (picked_up, on_the_way); filter labels use spaces.
      const ds = String(order.delivery_status || '').toLowerCase().replace(/_/g, ' ');
      if (ds !== statusFilter.toLowerCase()) match = false;
    }

    if (courierStatusFilter !== 'All Courier Statuses') {
      const activeCourierStatus = (order.pathao_status || order.steadfast_status || '').replace(/_/g, ' ').toLowerCase();
      if (activeCourierStatus !== courierStatusFilter.toLowerCase()) match = false;
    }

    if (paymentFilter !== 'All Payment') {
      if (order.payment_status?.toLowerCase() !== paymentFilter.toLowerCase()) match = false;
    }

    return match;
  });

  const totalPages = Math.ceil(filteredOrders.length / itemsPerPage);
  const paginatedOrders = filteredOrders.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const toggleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked && paginatedOrders.length > 0) {
      setSelectedOrders(new Set(paginatedOrders.map((_, i) => i)));
    } else {
      setSelectedOrders(new Set());
    }
  };

  const toggleSelectOrder = (index: number) => {
    const newSet = new Set(selectedOrders);
    if (newSet.has(index)) {
      newSet.delete(index);
    } else {
      newSet.add(index);
    }
    setSelectedOrders(newSet);
  };

  const handleSyncPathao = async () => {
    if (!previewOrder?.pathao_consignment_id) return;
    setSyncingPathao(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/sync-pathao`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consignment_id: previewOrder.pathao_consignment_id })
      });
      const data = await res.json();
      if (!res.ok) {
        setSyncError(data.error || 'Unknown error occurred while syncing.');
        return;
      }
      if (data && data.data) {
        const liveObj = { ...data.data, _mapped_delivery_status: data.mapped_delivery_status };
        setLivePathaoData(liveObj);
        setRestoreStockOnSync(true);
        const liveSt = String(liveObj.order_status || liveObj.order_status_slug || '').trim().toLowerCase();
        const isRet = liveObj._mapped_delivery_status === 'cancelled' || ['return', 'returned', 'paid return'].includes(liveSt);
        if (isRet) {
          try {
            const expRes = await fetch(`/api/orders/${previewOrder.id}/expenses`);
            const expData = await expRes.json();
            const apiFee = Math.max(0, Number(liveObj.delivery_fee ?? previewOrder.pathao_delivery_fee ?? expData?.expense?.delivery_fee) || 0);
            const autoRet = apiFee > 0 && apiFee < 110 ? Math.round(apiFee * 0.5 * 100) / 100 : Math.max(60, Math.round(apiFee * 0.5 * 100) / 100);
            setPathaoReturnDeliveryFee(String(apiFee));
            setPathaoReturnCharge(String(autoRet));
            setPathaoReturnCustomerPaid(String(Number(expData?.expense?.customer_paid_delivery_fee ?? 0)));
            setPathaoReturnPackaging(String(Number(expData?.expense?.packaging_cost ?? 0)));
          } catch {
            const apiFee = Math.max(0, Number(liveObj.delivery_fee ?? previewOrder.pathao_delivery_fee) || 0);
            const autoRet = apiFee > 0 && apiFee < 110 ? Math.round(apiFee * 0.5 * 100) / 100 : Math.max(60, Math.round(apiFee * 0.5 * 100) / 100);
            setPathaoReturnDeliveryFee(String(apiFee));
            setPathaoReturnCharge(String(autoRet));
            setPathaoReturnCustomerPaid('0');
            setPathaoReturnPackaging('0');
          }
        }
      } else {
        setSyncError('Received invalid data format from Pathao API.');
      }
    } catch (e: any) {
      console.error(e);
      setSyncError(e.message || 'Network error occurred while syncing.');
    } finally {
      setSyncingPathao(false);
    }
  };

  const isPathaoCancelLive = Boolean(
    livePathaoData &&
      (livePathaoData._mapped_delivery_status === 'cancelled' ||
        ['return', 'returned', 'paid return'].includes(
          String(livePathaoData.order_status || livePathaoData.order_status_slug || '').trim().toLowerCase()
        ))
  );

  const isSteadfastCancelLive = Boolean(
    liveSteadfastData && liveSteadfastData.mapped?.delivery_status === 'cancelled'
  );
  const isSteadfastPartialReturnLive = Boolean(
    liveSteadfastData && isSteadfastPartialReturnStatus(liveSteadfastData.live_status)
  );
  const partialTotalKeptQty = partialReturnItems.reduce((sum, it) => sum + Math.max(0, Number(it.kept_qty) || 0), 0);
  const partialResolvedIsPartial = isSteadfastPartialReturnLive && partialReturnMode === 'partial' && partialTotalKeptQty > 0;
  const partialKeptSubtotal = partialReturnItems.reduce((sum, it) => sum + it.unit_price * it.kept_qty, 0);
  const partialDeliveryChargeNum = Math.max(0, Number(partialDeliveryCharge) || 0);
  const partialDiscountNum = Math.max(0, Number(partialDiscount) || 0);
  const partialPreviewGrandTotal = Math.max(0, partialKeptSubtotal + partialDeliveryChargeNum + partialOrderTax - partialDiscountNum);

  const loadPartialReturnEditorData = async (order: any) => {
    setLoadingPartialItems(true);
    try {
      const [itemsRes, expRes] = await Promise.all([
        fetch(`/api/orders/${order.id}/items`),
        fetch(`/api/orders/${order.id}/expenses`),
      ]);
      const itemsData = await itemsRes.json();
      const expData = await expRes.json();

      if (itemsData.success && Array.isArray(itemsData.items)) {
        const mapped: PartialReturnLineItem[] = itemsData.items.map((it: any) => {
          const qty = Math.max(1, Number(it.quantity) || 1);
          const totalLine = Number(it.price) || 0;
          return {
            order_detail_id: Number(it.id),
            product_id: Number(it.product_id),
            product_name: it.product_name || `Product #${it.product_id}`,
            variation: it.variation || 'Standard',
            thumbnail_url: it.thumbnail_url || null,
            ordered_qty: qty,
            unit_price: Number((totalLine / qty).toFixed(2)),
            kept_qty: 0,
            tax: Number(it.tax) || 0,
            coupon_discount: Number(it.coupon_discount) || 0,
          };
        });
        setPartialReturnItems(mapped);
        const shipSum = itemsData.items.reduce((s: number, it: any) => s + (Number(it.shipping_cost) || 0), 0);
        const taxSum = itemsData.items.reduce((s: number, it: any) => s + (Number(it.tax) || 0), 0);
        const itemDiscSum = itemsData.items.reduce((s: number, it: any) => s + (Number(it.coupon_discount) || 0), 0);
        const orderDisc = Number(order.coupon_discount) || 0;
        const resolvedDiscount = orderDisc > 0 && itemDiscSum > 0 ? Math.max(orderDisc, itemDiscSum) : orderDisc + itemDiscSum;
        setPartialOrderTax(taxSum);
        setPartialDiscount(String(resolvedDiscount));
        const defaultDelivery = shipSum > 0 ? shipSum : Number(expData?.expense?.customer_paid_delivery_fee ?? 0);
        setPartialDeliveryCharge(String(defaultDelivery));
        const sfDefaultFee = Number(expData?.fee_defaults?.steadfast_delivery_fee ?? 115);
        setPartialCourierDeliveryFee(String(sfDefaultFee));
        setPartialPackagingCost(String(Number(expData?.expense?.packaging_cost ?? 0)));
        setPartialAlreadyRestored(Boolean(itemsData.already_stock_restored));
        const hasMultipleUnits = mapped.length > 1 || mapped.some((m) => m.ordered_qty > 1);
        setPartialReturnMode(hasMultipleUnits ? 'partial' : 'return_all');
      } else {
        setPartialReturnItems([]);
        setPartialReturnMode('return_all');
        setPartialDiscount(String(Number(order.coupon_discount) || 0));
        setPartialDeliveryCharge(String(Number(expData?.order_shipping_cost ?? expData?.expense?.customer_paid_delivery_fee ?? 0)));
        setPartialCourierDeliveryFee(String(Number(expData?.fee_defaults?.steadfast_delivery_fee ?? 115)));
        setPartialPackagingCost(String(Number(expData?.expense?.packaging_cost ?? 0)));
      }
      setPartialMarkPaid(true);
    } catch (e) {
      console.error('Failed loading partial return editor data:', e);
    } finally {
      setLoadingPartialItems(false);
    }
  };

  const handleUpdatePathao = async () => {
    if (!previewOrder || !livePathaoData) return;
    setUpdatingPathao(true);
    setSyncError(null);
    try {
      const targetId = previewOrder.id || previewOrder.code;
      const res = await fetch(`/api/orders/${targetId}/pathao-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pathao_data: livePathaoData,
          restore_stock: isPathaoCancelLive ? restoreStockOnSync : false,
          ...(isPathaoCancelLive
            ? {
                return_resolution: {
                  delivery_fee: Math.max(0, Number(pathaoReturnDeliveryFee) || 0),
                  return_fee: Math.max(0, Number(pathaoReturnCharge) || 0),
                  customer_paid_delivery_fee: Math.max(0, Number(pathaoReturnCustomerPaid) || 0),
                  packaging_cost: Math.max(0, Number(pathaoReturnPackaging) || 0),
                },
              }
            : {}),
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status in database');

      const updatedOrder = {
        ...previewOrder,
        pathao_status: data.pathao_status,
        delivery_status: data.delivery_status,
        payment_status: data.payment_status,
        delivery_status_update_datetime: JSON.stringify(data.updated_dates || {})
      };

      setOrders(prev => prev.map(o => (String(o.id) === String(previewOrder.id) || String(o.code) === String(previewOrder.code)) ? updatedOrder : o));
      setPreviewOrder(updatedOrder);
      if (data.delivery_status) setManualOrderStatus(data.delivery_status);
      setLivePathaoData(null);
      if (data.stock_restored) {
        showToast(`Order #${previewOrder.code || previewOrder.id} updated & stock restored!`);
      } else {
        showToast(`Order #${previewOrder.code || previewOrder.id} status updated in database!`);
      }
      refreshOrders();
    } catch (e: any) {
      console.error(e);
      setSyncError(e.message || 'Failed to update order status');
    } finally {
      setUpdatingPathao(false);
    }
  };

  const handleRowSync = async (order: any) => {
    if (order.steadfast_consignment_id || order.steadfast_tracking_code) {
      try {
        const res = await fetch(`/api/orders/${order.id}/sync-steadfast`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({})
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Steadfast sync failed');
        if (data.requires_partial_resolution) {
          await openOrderModal(order, 'courier');
          setSelectedCourierProvider('steadfast');
          setLiveSteadfastData(data);
          setRestoreStockOnSync(true);
          await loadPartialReturnEditorData(order);
          return;
        }
        setOrders(prev => prev.map(o => (o.id === order.id ? data.order : o)));
        showToast(`Order #${order.code} synced with Steadfast (${data.order?.steadfast_status})!`);
      } catch (e: any) {
        showToast(`Steadfast Sync Error: ${e.message}`);
      }
      return;
    }

    if (!order.pathao_consignment_id) {
      showToast(`Order #${order.code || order.id} has no Consignment ID.`);
      return;
    }
    try {
      const targetId = order.id || order.code;
      const updateRes = await fetch(`/api/orders/${targetId}/pathao-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });

      const updateData = await updateRes.json();
      if (!updateRes.ok) throw new Error(updateData.error || 'Failed to sync order status in DB');

      const updatedOrder = {
        ...order,
        pathao_status: updateData.pathao_status,
        delivery_status: updateData.delivery_status,
        payment_status: updateData.payment_status,
        delivery_status_update_datetime: JSON.stringify(updateData.updated_dates || {})
      };

      setOrders(prev => prev.map(o => (String(o.id) === String(order.id) || String(o.code) === String(order.code)) ? updatedOrder : o));
      if (previewOrder?.id === order.id || previewOrder?.code === order.code) {
        setPreviewOrder(updatedOrder);
        if (updateData.delivery_status) setManualOrderStatus(updateData.delivery_status);
      }
      showToast(`Order #${order.code || order.id} synced with Pathao!`);
      refreshOrders();
    } catch (e: any) {
      console.error(e);
      showToast(`Sync Error: ${e.message}`);
    }
  };

  const handleManualConsignment = async () => {
    if (!previewOrder || !manualConsignmentId) return;
    setSavingManualConsignment(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/manual-consignment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consignment_id: manualConsignmentId })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');

      const updatedOrder = {
        ...previewOrder,
        pathao_consignment_id: manualConsignmentId,
        shipping_method: 'pathao'
      };
      setPreviewOrder(updatedOrder);
      setOrders(orders.map(o => o.id === previewOrder.id ? updatedOrder : o));
      setManualConsignmentId("");
      showToast('Pathao Consignment ID saved!');
    } catch (e: any) {
      console.error(e);
      setSyncError(e.message);
    } finally {
      setSavingManualConsignment(false);
    }
  };

  const handleSendToCourier = async () => {
    if (!previewOrder) return;
    setSendingToCourier(true);
    setSyncError(null);
    try {
      if (selectedCourierProvider === 'steadfast') {
        const res = await fetch(`/api/orders/${previewOrder.id}/send-steadfast`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to send to Steadfast');
        setPreviewOrder(data.order);
        setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
        setSteadfastConsignmentInput(data.order?.steadfast_consignment_id || '');
        showToast(`Dispatched #${previewOrder.code} to Steadfast!`);
        return;
      }

      const res = await fetch(`/api/orders/${previewOrder.id}/send-pathao`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send to courier');

      const updatedOrder = {
        ...previewOrder,
        pathao_consignment_id: data.consignment_id,
        shipping_method: 'pathao',
        delivery_status: 'confirmed',
        pathao_status: 'Pending',
        pathao_delivery_fee: data.delivery_fee
      };
      setPreviewOrder(updatedOrder);
      setOrders(orders.map(o => o.id === previewOrder.id ? updatedOrder : o));
      showToast(`Dispatched #${previewOrder.code || previewOrder.id} to Pathao!`);
    } catch (e: any) {
      console.error(e);
      setSyncError(e.message);
    } finally {
      setSendingToCourier(false);
    }
  };

  const handleManualSteadfastConsignment = async () => {
    if (!previewOrder || !steadfastConsignmentInput) return;
    setSavingSteadfastConsignment(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/steadfast-consignment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consignment_id: steadfastConsignmentInput })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      setSteadfastConsignmentInput('');
      showToast('Steadfast Consignment ID attached!');
    } catch (e: any) {
      setSyncError(e.message);
    } finally {
      setSavingSteadfastConsignment(false);
    }
  };

  const handleSyncSteadfast = async () => {
    if (!previewOrder) return;
    setSyncingSteadfast(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/sync-steadfast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consignment_id: previewOrder.steadfast_consignment_id || steadfastConsignmentInput || undefined,
          preview_only: true,
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Steadfast sync failed');
      setLiveSteadfastData(data);
      setRestoreStockOnSync(true);
      if (isSteadfastPartialReturnStatus(data.live_status)) {
        await loadPartialReturnEditorData(previewOrder);
      }
    } catch (e: any) {
      setSyncError(e.message);
    } finally {
      setSyncingSteadfast(false);
    }
  };

  const handleUpdateSteadfast = async () => {
    if (!previewOrder || !liveSteadfastData) return;
    if (isSteadfastPartialReturnLive && partialReturnMode === 'partial' && partialTotalKeptQty === 0) {
      const msg = 'Please check at least one kept product, or switch to "Return All (Delivery Fee)".';
      setSyncError(msg);
      toast(msg, 'error', 'Select kept product');
      return;
    }
    setUpdatingSteadfast(true);
    setSyncError(null);
    try {
      const payload: Record<string, any> = {
        steadfast_data: liveSteadfastData,
        restore_stock: isSteadfastPartialReturnLive || isSteadfastCancelLive ? restoreStockOnSync : false,
      };
      if (isSteadfastPartialReturnLive) {
        payload.partial_resolution = {
          mode: partialResolvedIsPartial ? 'partial' : 'return_all',
          delivery_charge: partialDeliveryChargeNum,
          courier_delivery_fee: Math.max(0, Number(partialCourierDeliveryFee) || 0),
          packaging_cost: Math.max(0, Number(partialPackagingCost) || 0),
          discount: partialDiscountNum,
          mark_paid: partialResolvedIsPartial ? partialMarkPaid : false,
          items: partialReturnItems.map((it) => ({
            order_detail_id: it.order_detail_id,
            product_id: it.product_id,
            kept_qty: partialReturnMode === 'partial' ? it.kept_qty : 0,
          })),
        };
      }
      const res = await fetch(`/api/orders/${previewOrder.id}/steadfast-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update Steadfast status');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      if (data.order?.delivery_status) setManualOrderStatus(data.order.delivery_status);
      setLiveSteadfastData(null);
      setPartialReturnItems([]);
      if (data.partial_resolution_mode === 'partial') {
        showToast(
          `Order #${previewOrder.code} updated to Partial Delivered (${formatBDT(data.order?.grand_total)})${data.stock_restored ? ' & returned items restored to stock' : ''}!`
        );
      } else if (data.stock_restored) {
        showToast(`Order #${previewOrder.code} updated to ${data.order?.steadfast_status} & stock restored!`);
      } else {
        showToast(`Order #${previewOrder.code} Steadfast status updated to ${data.order?.steadfast_status}!`);
      }
      refreshOrders();
    } catch (e: any) {
      setSyncError(e.message);
    } finally {
      setUpdatingSteadfast(false);
    }
  };

  const handleApplyStatusUpdate = async () => {
    if (!previewOrder) return;
    setSavingStatus(true);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delivery_status: manualOrderStatus })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Status update failed');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      showToast(`Order #${previewOrder.code} status updated to ${manualOrderStatus}!`);
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setSavingStatus(false);
    }
  };

  const handleSaveEditedItems = async () => {
    if (!previewOrder || editableItems.length === 0 || !canEditItems) return;
    setSavingItems(true);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/items`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shipping_total: orderShippingTotal,
          items: editableItems.map(i => ({
            order_detail_id: i.order_detail_id,
            product_id: i.product_id,
            variation: i.variation,
            price: i.price,
            quantity: i.quantity,
          }))
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed saving items');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      showToast(`Order #${previewOrder.code} items updated & stock adjusted! New Total: ${formatBDT(data.grand_total)}`);
      fetch(`/api/orders/${data.order.id}/items`)
        .then(r => r.json())
        .then(itemsData => {
          if (itemsData.success && Array.isArray(itemsData.items)) {
            setEditableItems(
              itemsData.items.map((it: any) => {
                const qty = Math.max(1, Number(it.quantity) || 1);
                const totalLine = Number(it.price) || 0;
                const availVars: string[] = it.available_variations || [it.variation || 'Standard'];
                const varStocks: { variant: string; qty: number }[] =
                  Array.isArray(it.available_variation_stocks) && it.available_variation_stocks.length > 0
                    ? it.available_variation_stocks.map((v: any) => ({
                        variant: String(v.variant || 'Standard'),
                        qty: Number(v.qty) || 0,
                      }))
                    : availVars.map((v: string) => ({ variant: v, qty: Number(it.available_stock) || 0 }));
                return {
                  id: `od-${it.id}`,
                  order_detail_id: Number(it.id),
                  product_id: Number(it.product_id),
                  name: it.product_name || `Product #${it.product_id}`,
                  variation: it.variation || 'Standard',
                  original_variation: it.variation || 'Standard',
                  original_quantity: qty,
                  price: Number((totalLine / qty).toFixed(2)),
                  quantity: qty,
                  thumbnail_url: it.thumbnail_url || null,
                  available_variations: availVars,
                  available_variation_stocks: varStocks,
                };
              })
            );
          }
        })
        .catch(() => {});
      fetch('/api/pos/products')
        .then(r => r.json())
        .then(d => { if (d.products) setCatalogProducts(d.products); })
        .catch(() => {});
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setSavingItems(false);
    }
  };

  const handleSaveOrderExpenses = async () => {
    if (!previewOrder) return;
    setSavingExpense(true);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/expenses`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courier_provider: expenseProvider,
          delivery_fee: Math.max(0, Number(courierFeeInput) || 0),
          packaging_cost: Math.max(0, Number(packagingCostInput) || 0),
          return_fee: Math.max(0, Number(returnFeeInput) || 0),
          cod_commission: codCommissionManual ? Math.max(0, Number(codCommissionInput) || 0) : effectiveCodCommission,
          cod_commission_manual: codCommissionManual,
          customer_paid_delivery_fee: Math.max(0, Number(customerPaidReturnFeeInput) || 0),
          other_cost: Math.max(0, Number(otherCostInput) || 0),
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed saving order expenses');
      if (data.expense) {
        setCodCommissionInput(String(data.expense.cod_commission ?? 0));
        setCodCommissionManual(Boolean(data.expense.cod_commission_manual));
      }
      if (data.order) {
        setPreviewOrder(data.order);
        setOrders((prev) => prev.map((o) => (o.id === previewOrder.id ? data.order : o)));
        if (data.order_shipping_cost !== undefined) {
          setOrderShippingTotal(Number(data.order_shipping_cost) || 0);
        }
      }
      showToast(`Order #${previewOrder.code} courier & packaging costs saved.`);
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewOrder(null);
    setModalMode(null);
    setLivePathaoData(null);
    setLiveSteadfastData(null);
    setPartialReturnItems([]);
    setPartialReturnMode('partial');
    setPartialDeliveryCharge('0');
    setPartialDiscount('0');
    setPartialMarkPaid(false);
    setPartialAlreadyRestored(false);
    setRestoreStockOnSync(true);
    setSyncError(null);
  };

  const editEligibility = getOrderItemEditEligibility(previewOrder);
  const canEditItems = editEligibility.allowed;

  const handleAddItemToOrder = (product: any) => {
    if (!canEditItems) return;
    const varStocks: { variant: string; qty: number }[] = Array.isArray(product.variations) && product.variations.length > 0
      ? product.variations.map((v: any) => ({
          variant: String(typeof v === 'string' ? v : v.variant || 'Standard'),
          qty: typeof v === 'string' ? (Number(product.current_stock) || 0) : (Number(v.qty) || 0),
        }))
      : [{ variant: 'Standard', qty: Number(product.current_stock) || 0 }];
    const firstInStock = varStocks.find((v) => v.qty > 0);
    if (!firstInStock) {
      showToast(`${product.name} is out of stock (0 available).`);
      return;
    }
    setEditableItems((prev) => [
      ...prev,
      {
        id: `new-${Date.now()}-${product.id}`,
        product_id: product.id,
        name: product.name,
        variation: firstInStock.variant,
        price: Number(product.unit_price) || 0,
        quantity: 1,
        thumbnail_url: product.thumbnail_url || null,
        available_variations: varStocks.map((v) => v.variant),
        available_variation_stocks: varStocks,
      },
    ]);
  };

  const getItemMaxQty = (item: EditableOrderItem) => {
    const matched = item.available_variation_stocks.find((s) => s.variant === item.variation);
    const varStock = matched ? matched.qty : 0;
    const isOrig = Boolean(item.original_variation && item.variation === item.original_variation);
    return isOrig ? (item.original_quantity || 1) + varStock : Math.max(1, varStock);
  };

  const handleItemQtyChange = (id: string, delta: number) => {
    if (!canEditItems) return;
    setEditableItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const maxQty = getItemMaxQty(item);
        return { ...item, quantity: Math.min(maxQty, Math.max(1, item.quantity + delta)) };
      })
    );
  };

  const handleRemoveItem = (id: string) => {
    if (!canEditItems) return;
    setEditableItems((prev) => prev.filter((item) => item.id !== id));
  };

  const editedSubtotal = editableItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const liveOrderGrandTotal =
    !loadingItems && editableItems.length > 0
      ? Math.max(0, editedSubtotal + orderShippingTotal + orderTaxTotal - orderDiscountTotal)
      : Number(previewOrder?.grand_total) || 0;
  const isPreviewReturned = (() => {
    const ds = String(previewOrder?.delivery_status || '').trim().toLowerCase();
    const ps = String(previewOrder?.pathao_status || '').trim().toLowerCase();
    const ss = String(previewOrder?.steadfast_status || '').trim().toLowerCase();
    return (
      ['cancel', 'cancelled'].includes(ds) ||
      ['return', 'returned', 'paid return'].includes(ps) ||
      ['return', 'returned', 'cancelled'].includes(ss) ||
      (ss.includes('partial') && ss.includes('return'))
    );
  })();
  const deliveryFeeNum = Math.max(0, Number(courierFeeInput) || 0);
  const returnFeeNum = Math.max(0, Number(returnFeeInput) || 0);
  const packagingCostNum = Math.max(0, Number(packagingCostInput) || 0);
  const otherCostNum = Math.max(0, Number(otherCostInput) || 0);
  const customerPaidReturnFeeNum = Math.max(0, Number(customerPaidReturnFeeInput) || 0);
  const codRate = (Number(courierFeeDefaults.cod_commission_pct) || 1) / 100;
  const autoCodCommission = (() => {
    if (expenseProvider === 'manual' || codRate <= 0) return 0;
    const collected = isPreviewReturned ? customerPaidReturnFeeNum : liveOrderGrandTotal;
    if (collected <= 0) return 0;
    if (expenseProvider === 'pathao') {
      return Math.round(collected * codRate * 100) / 100;
    }
    return Math.round(Math.max(0, collected - deliveryFeeNum) * codRate * 100) / 100;
  })();
  const effectiveCodCommission = codCommissionManual ? Math.max(0, Number(codCommissionInput) || 0) : autoCodCommission;
  const totalCourierDeduction = Math.round((deliveryFeeNum + returnFeeNum + effectiveCodCommission) * 100) / 100;
  const totalOrderExpenses = Math.round((totalCourierDeduction + packagingCostNum + otherCostNum) * 100) / 100;
  const liveNetPayout = Math.round((liveOrderGrandTotal - totalCourierDeduction) * 100) / 100;
  const liveCourierReturnNetLoss = Math.round((totalCourierDeduction - customerPaidReturnFeeNum) * 100) / 100;
  const liveTotalReturnLoss = Math.round((liveCourierReturnNetLoss + packagingCostNum + otherCostNum) * 100) / 100;

  const computePathaoReturnForFee = (fee: number) => {
    if (fee <= 0) return courierFeeDefaults.pathao_return_fee;
    const half = Math.round(fee * 0.5 * 100) / 100;
    return fee < 110 ? half : Math.max(courierFeeDefaults.pathao_return_fee, half);
  };

  const handleCourierFeeInputChange = (val: string) => {
    setCourierFeeInput(val);
    if (expenseProvider === 'pathao' && isPreviewReturned) {
      const feeNum = Math.max(0, Number(val) || 0);
      setReturnFeeInput(String(computePathaoReturnForFee(feeNum)));
    }
  };

  const handleExpenseProviderSwitch = (nextProv: 'pathao' | 'steadfast' | 'manual') => {
    setExpenseProvider(nextProv);
    setCodCommissionManual(false);
    if (nextProv === 'pathao') {
      const apiFee = Math.max(0, Number(previewOrder?.pathao_delivery_fee) || 0);
      const resolvedFee = apiFee > 0 ? apiFee : courierFeeDefaults.pathao_delivery_fee;
      setCourierFeeInput(String(resolvedFee));
      setReturnFeeInput(String(isPreviewReturned ? computePathaoReturnForFee(resolvedFee) : 0));
    } else if (nextProv === 'steadfast') {
      setCourierFeeInput(String(courierFeeDefaults.steadfast_delivery_fee));
      setReturnFeeInput(String(isPreviewReturned ? courierFeeDefaults.steadfast_return_fee : 0));
    } else {
      setCourierFeeInput('0');
      setReturnFeeInput('0');
    }
  };

  const exportToCSV = () => {
    const ordersToExport = selectedOrders.size > 0 ? paginatedOrders.filter((_, i) => selectedOrders.has(i)) : orders;
    if (ordersToExport.length === 0) return;
    const headers = [
      'id', 'combined_order_id', 'user_id', 'guest_id', 'seller_id', 'assign_delivery_boy', 'shipping_address', 'billing_address', 'additional_info', 'shipping_type', 'shipping_method', 'order_from', 'order_source', 'operator', 'pickup_point_id', 'carrier_id', 'delivery_status', 'delivery_status_update_datetime', 'payment_type', 'payment_status', 'payment_details', 'grand_total', 'coupon_discount', 'code', 'invoice_number', 'order_note', 'tracking_code', 'shiprocket_order_id', 'shiprocket_shipment_id', 'shiprocket_status', 'shiprocket_order_status', 'shiprocket_status_code', 'pickup_address_id', 'shiprocket_awb', 'shiprocket_courier_id', 'shiprocket_courier_name', 'awb_assigned_at', 'shiprocket_label_url', 'shiprocket_manifest_url', 'pickup_scheduled_at', 'pickup_token', 'steadfast_consignment_id', 'steadfast_tracking_code', 'steadfast_status', 'pathao_consignment_id', 'pathao_status', 'redx_tracking_id', 'redx_status', 'redx_charge', 'pathao_delivery_fee', 'date', 'viewed', 'delivery_viewed', 'cancel_request', 'cancel_request_at', 'payment_status_viewed', 'commission_calculated', 'delivery_history_date', 'notified', 'delivered_date', 'created_at', 'updated_at'
    ];

    const csvRows = [headers.join(',')];
    const escape = (val: any) => {
      if (val == null) return '""';
      let str = String(val);
      str = str.replace(/\\u([0-9a-fA-F]{4})/g, (match, grp) => String.fromCharCode(parseInt(grp, 16)));
      return `"${str.replace(/"/g, '""')}"`;
    };

    ordersToExport.forEach(order => {
      const row = headers.map(header => escape(order[header]));
      csvRows.push(row.join(','));
    });

    const csvData = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const csvUrl = URL.createObjectURL(csvData);
    const hiddenElement = document.createElement('a');
    hiddenElement.href = csvUrl;
    hiddenElement.target = '_blank';
    hiddenElement.download = `orders_${getLocalDateString()}.csv`;
    hiddenElement.click();
  };

  const exportToPDF = async () => {
    const ordersToExport = selectedOrders.size > 0 ? paginatedOrders.filter((_, i) => selectedOrders.has(i)) : orders;
    if (ordersToExport.length === 0) return;
    setIsExportingPDF(true);
    try {
      const doc = new jsPDF();

      const fontUrl = 'https://raw.githubusercontent.com/google/fonts/main/ofl/hindsiliguri/HindSiliguri-Regular.ttf';
      const response = await fetch(fontUrl);
      const fontBuffer = await response.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(fontBuffer);
      const len = bytes.byteLength;
      for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const fontBase64 = btoa(binary);

      doc.addFileToVFS('HindSiliguri.ttf', fontBase64);
      doc.addFont('HindSiliguri.ttf', 'HindSiliguri', 'normal');

      const tableColumn = ["Order ID", "Customer Name", "Phone", "Total", "Status", "Courier Status"];
      const tableRows: any[] = [];

      ordersToExport.forEach(order => {
        const { name, phone } = parseShippingAddress(order);
        const courier = getOrderCourierInfo(order);
        const orderData = [
          order.code || 'N/A',
          name,
          phone,
          `BDT ${order.grand_total}`,
          order.delivery_status || 'N/A',
          `${courier.provider}: ${courier.status}`
        ];
        tableRows.push(orderData);
      });

      autoTable(doc, {
        head: [tableColumn],
        body: tableRows,
        startY: 20,
        styles: { font: 'HindSiliguri' }
      });

      doc.setFont('HindSiliguri');
      doc.text("Orders Report", 14, 15);
      doc.save(`orders_${getLocalDateString()}.pdf`);
    } catch (err) {
      console.error("Failed to generate PDF", err);
      toast('Failed to generate PDF. Please try again.', 'error');
    } finally {
      setIsExportingPDF(false);
    }
  };

  const pageList: (number | string)[] = (() => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else if (currentPage <= 4) {
      pages.push(1, 2, 3, 4, 5, '...', totalPages);
    } else if (currentPage >= totalPages - 3) {
      pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
    } else {
      pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
    }
    return pages;
  })();

  const activeFilterCount = [
    courierFilter !== 'All Couriers',
    statusFilter !== 'All',
    courierStatusFilter !== 'All Courier Statuses',
    paymentFilter !== 'All Payment',
    !!searchQuery,
  ].filter(Boolean).length;

  const clearFilters = () => {
    setSearchQuery('');
    setCourierFilter('All Couriers');
    setStatusFilter('All');
    setCourierStatusFilter('All Courier Statuses');
    setPaymentFilter('All Payment');
  };

  // Courier names are identity, not state: keep them neutral so status colors stay meaningful.
  const providerTone = (_p: string): BadgeTone => 'neutral';

  const [rowMenu, setRowMenu] = useState<{ order: any; top: number; left: number } | null>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!rowMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (rowMenuRef.current && !rowMenuRef.current.contains(target) && !target?.closest('[data-row-menu-trigger]')) {
        setRowMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRowMenu(null);
    };
    const onResize = () => setRowMenu(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [rowMenu]);

  const toggleRowMenu = (order: any, anchor: HTMLElement) => {
    if (rowMenu && rowMenu.order.id === order.id) {
      setRowMenu(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 216;
    const approxHeight = 252;
    const openUp = rect.bottom + approxHeight > window.innerHeight - 12 && rect.top > approxHeight;
    const top = openUp ? Math.max(8, rect.top - approxHeight) : rect.bottom + 4;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    setRowMenu({ order, top, left });
  };

  const fetchOrderItemsForAction = async (orderId: number | string) => {
    const res = await fetch(`/api/orders/${orderId}/items`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load order items');
    return Array.isArray(data.items) ? data.items : [];
  };

  const handlePrintAction = async (order: any, mode: 'invoice' | 'thermal' | 'shipping_label') => {
    setRowMenu(null);
    try {
      const items = await fetchOrderItemsForAction(order.id);
      await printOrderDocument(order, items, mode);
    } catch (err: any) {
      toast(`Failed to print: ${err.message}`, 'error');
    }
  };

  const handleDownloadInvoiceAction = async (order: any) => {
    setRowMenu(null);
    try {
      const items = await fetchOrderItemsForAction(order.id);
      await downloadOrderInvoicePdf(order, items);
    } catch (err: any) {
      toast(`Failed to download invoice: ${err.message}`, 'error');
    }
  };

  const handlePaymentNotificationAction = async (order: any) => {
    setRowMenu(null);
    const { name, phone } = parseShippingAddress(order);
    if (!phone || phone === 'Unknown') {
      toast('Customer phone number is missing for this order.', 'error');
      return;
    }
    const isPaid = String(order.payment_status || '').toLowerCase() === 'paid';
    const message = isPaid
      ? `Dear ${name}, we have received your payment for order #${order.code} (BDT ${Number(order.grand_total) || 0}). Thank you - Shakherhat`
      : `Dear ${name}, payment of BDT ${Number(order.grand_total) || 0} for your order #${order.code} is pending. Thank you - Shakherhat`;

    const ok = await confirm({
      title: `Send Payment Notification to ${name}?`,
      description: `SMS to ${phone}: "${message}"`,
      confirmLabel: 'Send SMS',
      tone: 'primary',
    });
    if (!ok) return;

    try {
      const res = await fetch('/api/customers/send-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile_number: phone, message }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send SMS');
      toast(`Payment notification sent to ${phone}.`);
    } catch (err: any) {
      toast(`SMS error: ${err.message}`, 'error');
    }
  };

  const handleDeleteOrderAction = async (order: any) => {
    setRowMenu(null);
    const ok = await confirm({
      title: `Delete order #${order.code}?`,
      description: 'This permanently deletes the order and restores product stock if not already restored.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restore_stock: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete order');
      toast(
        data.stock_restored
          ? `Order #${order.code} deleted and item quantities restocked.`
          : `Order #${order.code} deleted.`
      );
      refreshOrders();
    } catch (err: any) {
      toast(`Delete error: ${err.message}`, 'error');
    }
  };

  const renderOrderChannelBadges = (order: any) => {
    const isNew = Number(order.viewed ?? 1) === 0;
    const isPos = String(order.order_from || '').trim().toLowerCase() === 'pos';
    const rawSource = String(order.order_source || '').trim().toLowerCase();
    const showSource = rawSource && rawSource !== 'null' && rawSource !== 'registered';
    const noteText = String(order.order_note || '').trim();
    if (!isNew && !isPos && !showSource && !noteText) return null;

    const sourceBadgeClass =
      rawSource === 'whatsapp'
        ? 'bg-emerald-500 text-white'
        : rawSource === 'walkin'
          ? 'bg-amber-400 text-slate-900'
          : rawSource === 'facebook'
            ? 'bg-sky-500 text-white'
            : 'bg-surface-container-highest text-on-surface-variant';
    const sourceLabel =
      rawSource === 'whatsapp'
        ? 'Whatsapp'
        : rawSource === 'walkin'
          ? 'Walkin'
          : rawSource === 'facebook'
            ? 'Facebook'
            : rawSource.charAt(0).toUpperCase() + rawSource.slice(1);

    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        {isNew && (
          <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none bg-violet-600 text-white">
            new
          </span>
        )}
        {isPos && (
          <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none bg-pink-500 text-white">
            POS
          </span>
        )}
        {showSource && (
          <span className={cx('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none', sourceBadgeClass)}>
            {sourceLabel}
          </span>
        )}
        {noteText && <OrderNoteBadge note={noteText} />}
      </span>
    );
  };

  const renderRowActions = (order: any) => (
    <div className="flex items-center justify-end gap-0.5">
      <Button variant="ghost" size="sm" iconOnly title="Order details" iconLeft="picture_as_pdf" onClick={() => navigate(`/orders/${order.id}`)} />
      <Button variant="ghost" size="sm" iconOnly title="Manage order & courier" iconLeft="visibility" onClick={() => openOrderModal(order, 'courier')} />
      <Button variant="ghost" size="sm" iconOnly title="Edit items & cost/margin" iconLeft="edit_note" onClick={() => openOrderModal(order, 'edit_cost')} />
      <Button variant="ghost" size="sm" iconOnly title="Exchange order" iconLeft="exchange" onClick={() => navigate(`/orders/${order.id}/exchange`)} />
      <Button variant="ghost" size="sm" iconOnly title="Sync courier status" iconLeft="sync" onClick={() => handleRowSync(order)} />
      <Button
        variant="ghost"
        size="sm"
        iconOnly
        data-row-menu-trigger="true"
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={rowMenu?.order.id === order.id}
        iconLeft="more_vert"
        onClick={(e) => {
          e.stopPropagation();
          toggleRowMenu(order, e.currentTarget);
        }}
      />
    </div>
  );

  const previewInfo = previewOrder ? parseShippingAddress(previewOrder) : null;

  const restoreStockSyncCheckbox = (
    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-error/25 bg-error/[0.04] p-3 text-xs text-on-surface-variant">
      <input
        type="checkbox"
        checked={restoreStockOnSync}
        onChange={(e) => setRestoreStockOnSync(e.target.checked)}
        className="mt-0.5 rounded border-outline-variant text-primary focus:ring-primary"
      />
      <span>Put the ordered quantities back into product stock. The order itself is kept for reports.</span>
    </label>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Orders & courier"
        description="Track every order, book Pathao or Steadfast, edit items and record delivery costs."
        actions={
          <>
            <Button variant="outline" size="sm" iconLeft="picture_as_pdf" isLoading={isExportingPDF} loadingText="Exporting…" onClick={exportToPDF}>
              Export PDF
            </Button>
            <Button variant="outline" size="sm" iconLeft="download" onClick={exportToCSV}>
              Export CSV
            </Button>
          </>
        }
      />

      {/* ---------- Filters ---------- */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
          <div className="sm:col-span-2 lg:col-span-1">
            <span className="ui-label">Search</span>
            <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Order code, name, phone, consignment…" ariaLabel="Search orders" />
          </div>
          <div>
            <label className="ui-label" htmlFor="f-courier">Courier</label>
            <select id="f-courier" className="ui-input" value={courierFilter} onChange={(e) => setCourierFilter(e.target.value)}>
              <option>All Couriers</option>
              <option>Pathao</option>
              <option>Steadfast</option>
              <option>Unassigned</option>
            </select>
          </div>
          <div>
            <label className="ui-label" htmlFor="f-status">Order status</label>
            <select id="f-status" className="ui-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option>All</option>
              <option>Pending</option>
              <option>Confirmed</option>
              <option>Picked Up</option>
              <option>On The Way</option>
              <option>Delivered</option>
              <option>Cancelled</option>
            </select>
          </div>
          <div>
            <label className="ui-label" htmlFor="f-cstatus">Courier status</label>
            <select id="f-cstatus" className="ui-input" value={courierStatusFilter} onChange={(e) => setCourierStatusFilter(e.target.value)}>
              <option>All Courier Statuses</option>
              <option>Pending</option>
              <option>Picked</option>
              <option>In Review</option>
              <option>Delivered (Pending Approval)</option>
              <option>At Sorting</option>
              <option>Assigned for Delivery</option>
              <option>At Delivery Hub</option>
              <option>On the Way To Delivery Hub</option>
              <option>In Transit</option>
              <option>On Hold</option>
              <option>Delivered</option>
              <option>Partial Delivery</option>
              <option>Partial Delivered</option>
              <option>Partial Delivered (Pending Approval)</option>
              <option>Partial Delivered (Return Processing)</option>
              <option>Partial Delivered (Rider Returning)</option>
              <option>Partial Delivered (Return Received)</option>
              <option>Cancelled (Pending Approval)</option>
              <option>Cancelled (Return Processing)</option>
              <option>Cancelled (Rider Returning)</option>
              <option>Cancelled (Return Received)</option>
              <option>Exceptional</option>
              <option>Return Requested</option>
              <option>Return</option>
              <option>Paid Return</option>
            </select>
          </div>
          <div>
            <label className="ui-label" htmlFor="f-pay">Payment</label>
            <select id="f-pay" className="ui-input" value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
              <option>All Payment</option>
              <option>Paid</option>
              <option>Unpaid</option>
            </select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3 text-[13px] text-on-surface-variant">
          <p>
            <span className="font-semibold tabular-nums text-on-surface">{filteredOrders.length.toLocaleString()}</span> matching orders
            {selectedOrders.size > 0 && <span className="ml-2 font-semibold text-primary">· {selectedOrders.size} selected for export</span>}
          </p>
          {activeFilterCount > 0 && (
            <Button variant="link" size="sm" onClick={clearFilters}>
              Clear {activeFilterCount} filter{activeFilterCount > 1 ? 's' : ''}
            </Button>
          )}
        </div>
      </Card>

      {/* ---------- Orders list ---------- */}
      <Card className="overflow-hidden">
        {/* Tablet & desktop table */}
        <div className="custom-scrollbar hidden overflow-x-auto md:block">
          <table className="ui-table min-w-[920px]">
            <thead>
              <tr>
                <th className="w-12 !pr-0">
                  <input
                    type="checkbox"
                    aria-label="Select all orders on this page"
                    onChange={toggleSelectAll}
                    checked={paginatedOrders.length > 0 && selectedOrders.size === paginatedOrders.length}
                  />
                </th>
                <th>Order</th>
                <th>Customer</th>
                <th className="num">Total</th>
                <th>Order status</th>
                <th>Courier</th>
                <th>Payment</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton rows={8} cols={8} />
              ) : (
                paginatedOrders.map((order, i) => {
                  const { name, phone } = parseShippingAddress(order);
                  const courier = getOrderCourierInfo(order);
                  return (
                    <tr key={order.id} data-selected={selectedOrders.has(i)}>
                      <td className="!pr-0">
                        <input type="checkbox" aria-label={`Select order ${order.code}`} checked={selectedOrders.has(i)} onChange={() => toggleSelectOrder(i)} />
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button type="button" onClick={() => openOrderModal(order, 'courier')} className="ui-kbd-id font-medium text-primary hover:underline">
                            {order.code}
                          </button>
                          {renderOrderChannelBadges(order)}
                        </div>
                        {courier.consignmentId && (
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-on-surface-variant">
                            <CourierLogo provider={courier.provider} size={13} />
                            <span>{courier.provider} · <span className="ui-kbd-id">{courier.consignmentId}</span></span>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="max-w-[220px] truncate font-medium text-on-surface">{name}</div>
                        <div className="text-xs tabular-nums text-on-surface-variant">{phone}</div>
                      </td>
                      <td className="num font-semibold">{formatBDT(order.grand_total)}</td>
                      <td>
                        <StatusBadge status={order.delivery_status} />
                      </td>
                      <td>
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone={providerTone(courier.provider)}>
                            <span className="inline-flex items-center gap-1.5">
                              <CourierLogo provider={courier.provider} size={14} />
                              <span>{courier.provider}</span>
                            </span>
                          </Badge>
                          <span className="text-xs text-on-surface-variant">{courier.status}</span>
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={order.payment_status || 'N/A'} />
                      </td>
                      <td>{renderRowActions(order)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <ul className="divide-y divide-outline-variant md:hidden">
          {loading
            ? Array.from({ length: 5 }).map((_, i) => (
                <li key={i} className="space-y-2 p-4">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-3 w-48" />
                  <Skeleton className="h-3 w-24" />
                </li>
              ))
            : paginatedOrders.map((order, i) => {
                const { name, phone } = parseShippingAddress(order);
                const courier = getOrderCourierInfo(order);
                return (
                  <li key={order.id} className={cx('p-4', selectedOrders.has(i) && 'bg-brand/5')}>
                    <div className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1" aria-label={`Select order ${order.code}`} checked={selectedOrders.has(i)} onChange={() => toggleSelectOrder(i)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button type="button" onClick={() => openOrderModal(order, 'courier')} className="ui-kbd-id text-left font-medium text-primary">
                              {order.code}
                            </button>
                            {renderOrderChannelBadges(order)}
                          </div>
                          <span className="font-semibold tabular-nums text-on-surface">{formatBDT(order.grand_total)}</span>
                        </div>
                        <p className="mt-1 truncate text-sm font-medium text-on-surface">{name}</p>
                        <p className="text-xs tabular-nums text-on-surface-variant">{phone}</p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={order.delivery_status} />
                          <Badge tone={providerTone(courier.provider)}>
                            <span className="inline-flex items-center gap-1.5">
                              <CourierLogo provider={courier.provider} size={14} />
                              <span>{courier.provider}</span>
                            </span>
                          </Badge>
                          <StatusBadge status={order.payment_status || 'N/A'} />
                        </div>
                      </div>
                    </div>
                    <div className="mt-2">{renderRowActions(order)}</div>
                  </li>
                );
              })}
        </ul>

        {!loading && paginatedOrders.length === 0 && (
          <EmptyState
            icon="package_2"
            title={orders.length === 0 ? 'No orders yet' : 'No orders match these filters'}
            description={orders.length === 0 ? 'Orders from the store and POS will appear here.' : 'Try a different search or clear the filters.'}
            action={activeFilterCount > 0 ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
          />
        )}

        {/* Pagination */}
        <div className="flex flex-col gap-3 border-t border-outline-variant bg-surface-container-low px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-on-surface-variant">
            Showing{' '}
            <span className="font-semibold tabular-nums text-on-surface">
              {filteredOrders.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}–{Math.min(currentPage * itemsPerPage, filteredOrders.length)}
            </span>{' '}
            of <span className="font-semibold tabular-nums text-on-surface">{filteredOrders.length.toLocaleString()}</span>
            <span className="text-on-surface-muted"> · {orders.length.toLocaleString()} total</span>
          </p>
          <nav aria-label="Pagination" className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              iconOnly
              iconLeft="chevron_left"
              title="Previous page"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
            />
            <div className="hidden items-center gap-1 sm:flex">
              {pageList.map((page, index) =>
                page === '...' ? (
                  <span key={index} className="w-8 text-center text-on-surface-muted" aria-hidden="true">…</span>
                ) : (
                  <button
                    key={index}
                    type="button"
                    onClick={() => setCurrentPage(page as number)}
                    aria-current={page === currentPage ? 'page' : undefined}
                    className={cx(
                      'h-8 min-w-8 rounded-md px-2 text-[13px] font-semibold tabular-nums transition-colors',
                      page === currentPage ? 'bg-brand text-on-brand' : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                    )}
                  >
                    {page}
                  </button>
                )
              )}
            </div>
            <span className="px-2 text-[13px] tabular-nums text-on-surface-variant sm:hidden">
              {totalPages === 0 ? 0 : currentPage} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              iconOnly
              iconLeft="chevron_right"
              title="Next page"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages || totalPages === 0}
            />
          </nav>
        </div>
      </Card>

      {/* ---------- Courier & status dialog ---------- */}
      <Modal
        open={!!previewOrder && modalMode === 'courier'}
        onClose={handleClosePreview}
        size={isSteadfastPartialReturnLive ? '2xl' : 'xl'}
        title={
          <span className="flex flex-wrap items-center gap-2">
            Order <span className="ui-kbd-id text-[15px] text-primary">{previewOrder?.code}</span>
            {previewOrder && <StatusBadge status={previewOrder.delivery_status} />}
          </span>
        }
        description={
          previewOrder && (
            <>
              Total <span className="font-semibold tabular-nums text-on-surface">{formatBDT(previewOrder.grand_total)}</span>
              {previewInfo && <> · {previewInfo.name}</>}
              {previewOrder.created_at && <> · <span className="tabular-nums">{formatLocalDateTime(previewOrder.created_at)}</span></>}
            </>
          )
        }
        headerExtra={
          <div className="border-b border-outline-variant px-3 sm:px-4">
            <Tabs
              value="courier"
              onChange={() => {}}
              tabs={[{ key: 'courier', label: 'Courier & status', icon: 'local_shipping' }] as const}
            />
          </div>
        }
        bodyClassName="pt-4"
        footer={
          previewOrder && (
            <>
              <Button variant="outline" onClick={handleClosePreview}>Close</Button>
              {previewOrder.delivery_status === 'pending' &&
                ((selectedCourierProvider === 'pathao' && !previewOrder.pathao_consignment_id) ||
                  (selectedCourierProvider === 'steadfast' && !previewOrder.steadfast_consignment_id)) && (
                  <Button
                    variant="primary"
                    onClick={handleSendToCourier}
                    isLoading={sendingToCourier}
                    loadingText="Sending…"
                    className={
                      selectedCourierProvider === 'steadfast'
                        ? '!border-[#00a862] !bg-[#00a862] !text-white hover:!border-[#009154] hover:!bg-[#009154]'
                        : '!border-[#e83330] !bg-[#e83330] !text-white hover:!border-[#cf2825] hover:!bg-[#cf2825]'
                    }
                  >
                    <CourierLogo provider={selectedCourierProvider} size={16} />
                    <span>Send to {selectedCourierProvider === 'steadfast' ? 'Steadfast' : 'Pathao'}</span>
                  </Button>
                )}
              {selectedCourierProvider === 'pathao' &&
                (livePathaoData ? (
                  <Button variant="primary" iconLeft="check" onClick={handleUpdatePathao} isLoading={updatingPathao} loadingText="Updating…">
                    Update Pathao status
                  </Button>
                ) : (
                  previewOrder.pathao_consignment_id && (
                    <Button variant="primary" iconLeft="sync" onClick={handleSyncPathao} isLoading={syncingPathao} loadingText="Syncing…">
                      Sync Pathao status
                    </Button>
                  )
                ))}
              {selectedCourierProvider === 'steadfast' &&
                (liveSteadfastData ? (
                  <Button variant="primary" iconLeft="check" onClick={handleUpdateSteadfast} isLoading={updatingSteadfast} loadingText="Updating…">
                    Update Steadfast status
                  </Button>
                ) : (
                  (previewOrder.steadfast_consignment_id || previewOrder.steadfast_tracking_code) && (
                    <Button variant="primary" iconLeft="sync" onClick={handleSyncSteadfast} isLoading={syncingSteadfast} loadingText="Syncing…">
                      Sync Steadfast status
                    </Button>
                  )
                ))}
            </>
          )
        }
      >
        {previewOrder && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="space-y-5">
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">Customer</h3>
                <div className="rounded-xl border border-outline-variant p-4">
                  <p className="font-semibold text-on-surface">{previewInfo?.name}</p>
                  <a href={`tel:${previewInfo?.phone}`} className="mt-0.5 inline-flex items-center gap-1.5 text-sm tabular-nums text-primary hover:underline">
                    <Icon name="phone" size={14} />
                    {previewInfo?.phone}
                  </a>
                  <p className="mt-2 flex gap-1.5 text-[13px] leading-relaxed text-on-surface-variant">
                    <Icon name="location" size={14} className="mt-0.5" />
                    <span className="min-w-0 break-words">{previewInfo?.address}</span>
                  </p>
                  <SteadfastRiskCheck phone={previewInfo?.phone} compact />
                </div>
              </section>

              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">Order status</h3>
                <div className="rounded-xl border border-outline-variant">
                  <div className="divide-y divide-outline-variant px-4">
                    <KeyValue label="Current status"><StatusBadge status={previewOrder.delivery_status} /></KeyValue>
                    <KeyValue label="Payment"><StatusBadge status={previewOrder.payment_status} /></KeyValue>
                  </div>
                  <div className="space-y-2 border-t border-outline-variant p-4">
                    <label className="ui-label" htmlFor="manual-status">Update order status</label>
                    {['delivered', 'cancelled'].includes(String(previewOrder.delivery_status || '').toLowerCase()) ? (
                      <div className="flex h-9 items-center justify-between rounded-lg border border-outline-variant bg-surface-container px-3 text-xs font-medium text-on-surface-muted">
                        <span>{prettyStatus(previewOrder.delivery_status)} (locked)</span>
                        <Icon name="lock" size={14} className="text-on-surface-muted" />
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <select id="manual-status" value={manualOrderStatus} onChange={(e) => setManualOrderStatus(e.target.value)} className="ui-input flex-1">
                          <option value="pending">Pending</option>
                          <option value="confirmed">Confirmed</option>
                          <option value="picked_up">Picked Up</option>
                          <option value="on_the_way">On The Way</option>
                          <option value="delivered">Delivered</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <Button variant="outline" isLoading={savingStatus} onClick={handleApplyStatusUpdate}>Apply</Button>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">Courier</h3>
                <SegmentedControl
                  ariaLabel="Courier provider"
                  size="xs"
                  value={selectedCourierProvider}
                  onChange={setSelectedCourierProvider}
                  options={[
                    {
                      key: 'pathao',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <CourierLogo provider="pathao" size={14} />
                          <span>Pathao</span>
                        </span>
                      ),
                    },
                    {
                      key: 'steadfast',
                      label: (
                        <span className="inline-flex items-center gap-1.5">
                          <CourierLogo provider="steadfast" size={14} />
                          <span>Steadfast</span>
                        </span>
                      ),
                    },
                  ] as const}
                />
              </div>

              {selectedCourierProvider === 'pathao' ? (
                <div className="space-y-3">
                  {!previewOrder.pathao_consignment_id && (
                    <div className="rounded-xl border border-outline-variant p-4">
                      <label className="ui-label" htmlFor="manual-cid">Attach an existing Pathao consignment ID</label>
                      <div className="flex gap-2">
                        <input
                          id="manual-cid"
                          type="text"
                          className="ui-input ui-kbd-id flex-1"
                          placeholder="e.g. DA12345678"
                          value={manualConsignmentId}
                          onChange={(e) => setManualConsignmentId(e.target.value)}
                        />
                        <Button variant="primary" onClick={handleManualConsignment} isLoading={savingManualConsignment} loadingText="Saving…" disabled={!manualConsignmentId}>
                          Attach
                        </Button>
                      </div>
                      {previewOrder.delivery_status === 'pending' && (
                        <p className="ui-hint">Or book a new consignment with “Send to Pathao” below.</p>
                      )}
                    </div>
                  )}

                  {previewOrder.pathao_consignment_id && (
                    <div className="divide-y divide-outline-variant rounded-xl border border-outline-variant px-4">
                      <KeyValue label="Consignment ID"><span className="ui-kbd-id text-primary">{previewOrder.pathao_consignment_id}</span></KeyValue>
                      <KeyValue label="Pathao status"><StatusBadge status={previewOrder.pathao_status || 'N/A'} /></KeyValue>
                      <KeyValue label="Delivery fee"><span className="tabular-nums">{formatBDT(previewOrder.pathao_delivery_fee || 0)}</span></KeyValue>
                    </div>
                  )}

                  {syncError && <InlineAlert tone="error" title="Sync error">{syncError}</InlineAlert>}

                  {livePathaoData && (
                    <>
                      <div className="rounded-xl border border-success/30 bg-success/[0.06] px-4">
                        <p className="flex items-center gap-1.5 pt-3 text-xs font-semibold text-success">
                          <Icon name="check_circle" size={14} /> Live data from Pathao — review, then update
                        </p>
                        <div className="divide-y divide-success/15">
                          <KeyValue label="Live status"><StatusBadge status={livePathaoData.order_status} /></KeyValue>
                          {livePathaoData.payment_status && <KeyValue label="Payment">{prettyStatus(livePathaoData.payment_status)}</KeyValue>}
                          {livePathaoData.delivery_fee !== undefined && (
                            <KeyValue label="Fee"><span className="tabular-nums">{formatBDT(livePathaoData.delivery_fee)}</span></KeyValue>
                          )}
                        </div>
                      </div>
                      {isPathaoCancelLive && (
                        <>
                          <div className="space-y-3 rounded-xl border border-outline-variant bg-surface p-3.5">
                            <div>
                              <h4 className="text-xs font-semibold text-on-surface">Pathao return & paid return setup</h4>
                              <p className="text-[11px] text-on-surface-variant">
                                Enter the fee paid by customer (if any). Pathao return charge adjusts automatically (৳80 → ৳40, ৳110/৳120 → ৳60).
                              </p>
                            </div>
                            <div className="grid grid-cols-2 gap-2.5">
                              <MoneyField
                                id="p-ret-cust"
                                label="Customer paid fee"
                                value={pathaoReturnCustomerPaid}
                                min="0"
                                onChange={setPathaoReturnCustomerPaid}
                              />
                              <MoneyField
                                id="p-ret-del"
                                label="Pathao delivery"
                                value={pathaoReturnDeliveryFee}
                                min="0"
                                onChange={(val) => {
                                  setPathaoReturnDeliveryFee(val);
                                  const f = Math.max(0, Number(val) || 0);
                                  const r = f > 0 && f < 110 ? Math.round(f * 0.5 * 100) / 100 : Math.max(60, Math.round(f * 0.5 * 100) / 100);
                                  setPathaoReturnCharge(String(r));
                                }}
                              />
                              <MoneyField
                                id="p-ret-chg"
                                label="Return charge"
                                value={pathaoReturnCharge}
                                min="0"
                                onChange={setPathaoReturnCharge}
                              />
                              <MoneyField
                                id="p-ret-pkg"
                                label="Packaging cost"
                                value={pathaoReturnPackaging}
                                min="0"
                                onChange={setPathaoReturnPackaging}
                              />
                            </div>
                            {(() => {
                              const pDel = Math.max(0, Number(pathaoReturnDeliveryFee) || 0);
                              const pRet = Math.max(0, Number(pathaoReturnCharge) || 0);
                              const pCust = Math.max(0, Number(pathaoReturnCustomerPaid) || 0);
                              const pPkg = Math.max(0, Number(pathaoReturnPackaging) || 0);
                              const pCod = pCust > 0 ? Math.round(pCust * 0.01 * 100) / 100 : 0;
                              const pLoss = Math.round((pDel + pRet + pCod - pCust + pPkg) * 100) / 100;
                              return (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary-soft/60 px-3 py-2 text-xs">
                                  <span className="text-on-surface-variant">
                                    Pathao {formatBDT(pDel)} + Ret {formatBDT(pRet)}
                                    {pCod > 0 ? ` + 1% (${formatBDT(pCod)})` : ''}
                                    {pCust > 0 ? ` − Customer ${formatBDT(pCust)}` : ''}
                                    {pPkg > 0 ? ` + Pkg ${formatBDT(pPkg)}` : ''}
                                  </span>
                                  <span className={cx('font-bold tabular-nums', pLoss >= 0 ? 'text-error' : 'text-success')}>
                                    {pLoss >= 0 ? `Actual Loss: ${formatBDT(pLoss)}` : `Net Surplus: +${formatBDT(Math.abs(pLoss))}`}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                          {restoreStockSyncCheckbox}
                        </>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {!previewOrder.steadfast_consignment_id && !previewOrder.steadfast_tracking_code && (
                    <div className="rounded-xl border border-outline-variant p-4">
                      <label className="ui-label" htmlFor="sf-id">Attach an existing Steadfast consignment ID</label>
                      <div className="flex gap-2">
                        <input
                          id="sf-id"
                          type="text"
                          value={steadfastConsignmentInput}
                          onChange={(e) => setSteadfastConsignmentInput(e.target.value)}
                          placeholder="e.g. 323194045"
                          className="ui-input ui-kbd-id flex-1"
                        />
                        <Button
                          variant="primary"
                          onClick={handleManualSteadfastConsignment}
                          isLoading={savingSteadfastConsignment}
                          loadingText="Saving…"
                          disabled={!steadfastConsignmentInput}
                        >
                          Attach
                        </Button>
                      </div>
                      {previewOrder.delivery_status === 'pending' && (
                        <p className="ui-hint">Or book a new consignment with “Send to Steadfast” below.</p>
                      )}
                    </div>
                  )}

                  {(previewOrder.steadfast_consignment_id || previewOrder.steadfast_tracking_code || previewOrder.steadfast_status) && (
                    <div className="space-y-2.5">
                      <div className="divide-y divide-outline-variant rounded-xl border border-outline-variant px-4">
                        {previewOrder.steadfast_consignment_id && (
                          <KeyValue label="Consignment ID"><span className="ui-kbd-id text-primary">{previewOrder.steadfast_consignment_id}</span></KeyValue>
                        )}
                        <KeyValue label="Steadfast status"><StatusBadge status={previewOrder.steadfast_status || 'Not synced'} /></KeyValue>
                        {previewOrder.steadfast_tracking_code && (
                          <KeyValue label="Tracking code"><span className="ui-kbd-id text-primary">{previewOrder.steadfast_tracking_code}</span></KeyValue>
                        )}
                      </div>
                      <SteadfastParcelTimeline
                        orderId={previewOrder.id}
                        invoice={previewOrder.code}
                        trackingCode={previewOrder.steadfast_tracking_code}
                      />
                    </div>
                  )}

                  {syncError && <InlineAlert tone="error" title="Steadfast error">{syncError}</InlineAlert>}

                  {liveSteadfastData && (
                    <>
                      <div className="rounded-xl border border-success/30 bg-success/[0.06] px-4">
                        <p className="flex items-center gap-1.5 pt-3 text-xs font-semibold text-success">
                          <Icon name="check_circle" size={14} /> Live data from Steadfast — review, then update
                        </p>
                        <div className="divide-y divide-success/15">
                          <KeyValue label="Live status"><StatusBadge status={liveSteadfastData.live_status} /></KeyValue>
                          <KeyValue label="Order status">
                            <StatusBadge
                              status={
                                isSteadfastPartialReturnLive
                                  ? partialResolvedIsPartial
                                    ? 'delivered'
                                    : 'cancelled'
                                  : liveSteadfastData.mapped?.delivery_status
                              }
                            />
                          </KeyValue>
                          <KeyValue label="Payment">
                            {isSteadfastPartialReturnLive
                              ? partialResolvedIsPartial && partialMarkPaid
                                ? 'Paid'
                                : `No change (${prettyStatus(previewOrder.payment_status)})`
                              : liveSteadfastData.mapped?.payment_status === 'paid'
                                ? 'Paid'
                                : `No change (${prettyStatus(previewOrder.payment_status)})`}
                          </KeyValue>
                        </div>
                      </div>

                      {isSteadfastPartialReturnLive && (
                        <div className="space-y-3 rounded-xl border border-outline-variant bg-surface p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h4 className="text-xs font-semibold text-on-surface">Partial delivery & return setup</h4>
                              <p className="text-[11px] text-on-surface-variant">
                                Select kept products or choose Return All with delivery charge only.
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-surface-container p-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSyncError(null);
                                setPartialReturnMode('partial');
                                if (partialReturnItems.length === 1 && partialReturnItems[0].kept_qty === 0) {
                                  setPartialReturnItems((prev) => prev.map((x) => ({ ...x, kept_qty: x.ordered_qty })));
                                }
                              }}
                              className={cx(
                                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                                partialReturnMode === 'partial'
                                  ? 'bg-surface text-on-surface shadow-xs'
                                  : 'text-on-surface-variant hover:text-on-surface'
                              )}
                            >
                              Some Kept (Partial)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSyncError(null);
                                setPartialReturnMode('return_all');
                              }}
                              className={cx(
                                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                                partialReturnMode === 'return_all'
                                  ? 'bg-surface text-on-surface shadow-xs'
                                  : 'text-on-surface-variant hover:text-on-surface'
                              )}
                            >
                              Return All (Delivery Fee)
                            </button>
                          </div>

                          {loadingPartialItems ? (
                            <div className="space-y-2 py-2">
                              <Skeleton className="h-10 w-full" />
                              <Skeleton className="h-10 w-full" />
                            </div>
                          ) : partialReturnMode === 'partial' ? (
                            <div className="space-y-2">
                              {partialReturnItems.map((it) => {
                                const isKept = it.kept_qty > 0;
                                const retQty = Math.max(0, it.ordered_qty - it.kept_qty);
                                return (
                                  <div
                                    key={it.order_detail_id}
                                    className={cx(
                                      'flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 transition-colors',
                                      isKept ? 'border-success/40 bg-success/[0.04]' : 'border-outline-variant bg-surface-container-low/50'
                                    )}
                                  >
                                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                                      <input
                                        type="checkbox"
                                        checked={isKept}
                                        onChange={() => {
                                          setSyncError(null);
                                          setPartialReturnItems((prev) =>
                                            prev.map((x) =>
                                              x.order_detail_id === it.order_detail_id
                                                ? { ...x, kept_qty: x.kept_qty > 0 ? 0 : it.ordered_qty }
                                                : x
                                            )
                                          );
                                        }}
                                        className="h-4 w-4 rounded border-outline-variant text-primary focus:ring-primary"
                                      />
                                      <ProductThumb src={it.thumbnail_url} alt={it.product_name} size="xs" />
                                      <div className="min-w-0">
                                        <p className="truncate text-xs font-medium text-on-surface">{it.product_name}</p>
                                        <p className="text-[11px] text-on-surface-variant">
                                          {it.variation} · {formatBDT(it.unit_price)} × {it.ordered_qty}
                                          {retQty > 0 && (
                                            <span className="ml-1.5 font-medium text-error">
                                              (Return {retQty} → stock)
                                            </span>
                                          )}
                                        </p>
                                      </div>
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                      {it.ordered_qty > 1 && (
                                        <QtyStepper
                                          value={it.kept_qty}
                                          label={`Kept qty for ${it.product_name}`}
                                          max={it.ordered_qty}
                                          onDec={() => {
                                            setSyncError(null);
                                            setPartialReturnItems((prev) =>
                                              prev.map((x) =>
                                                x.order_detail_id === it.order_detail_id
                                                  ? { ...x, kept_qty: Math.max(0, x.kept_qty - 1) }
                                                  : x
                                              )
                                            );
                                          }}
                                          onInc={() => {
                                            setSyncError(null);
                                            setPartialReturnItems((prev) =>
                                              prev.map((x) =>
                                                x.order_detail_id === it.order_detail_id
                                                  ? { ...x, kept_qty: Math.min(it.ordered_qty, x.kept_qty + 1) }
                                                  : x
                                              )
                                            );
                                          }}
                                        />
                                      )}
                                      <Badge tone={isKept ? 'success' : 'error'}>
                                        {isKept ? `Kept (${it.kept_qty})` : 'Returned'}
                                      </Badge>
                                    </div>
                                  </div>
                                );
                              })}

                              {partialTotalKeptQty === 0 && (
                                <p className="text-[11px] font-medium text-warning">
                                  Check at least one product above to mark it Kept, or switch to &quot;Return All (Delivery Fee)&quot;.
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-outline-variant bg-surface-container-low p-2.5 text-[11px] leading-relaxed text-on-surface-variant">
                              All <span className="font-semibold text-on-surface">{partialReturnItems.length}</span> product line(s) remain untouched in the MySQL Order table for records. Only order status becomes <span className="font-semibold text-error">Cancelled</span> and returned quantities go back to stock.
                            </div>
                          )}

                          <div className="space-y-2.5 border-t border-outline-variant pt-2.5">
                            {partialResolvedIsPartial ? (
                              <>
                                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                  <MoneyField
                                    id="partial-delivery-charge"
                                    label="Delivery charge"
                                    value={partialDeliveryCharge}
                                    min="0"
                                    onChange={setPartialDeliveryCharge}
                                  />
                                  <MoneyField
                                    id="partial-discount"
                                    label="Discount"
                                    value={partialDiscount}
                                    min="0"
                                    onChange={setPartialDiscount}
                                  />
                                </div>
                                <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-outline-variant px-3 text-xs font-medium text-on-surface">
                                  <input
                                    type="checkbox"
                                    checked={partialMarkPaid}
                                    onChange={(e) => setPartialMarkPaid(e.target.checked)}
                                    className="rounded border-outline-variant text-primary focus:ring-primary"
                                  />
                                  <span>Mark payment as Paid</span>
                                </label>
                              </>
                            ) : (
                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                <MoneyField
                                  id="partial-delivery-charge"
                                  label="Customer paid fee"
                                  value={partialDeliveryCharge}
                                  min="0"
                                  onChange={setPartialDeliveryCharge}
                                />
                                <MoneyField
                                  id="partial-courier-fee"
                                  label="Steadfast charge"
                                  value={partialCourierDeliveryFee}
                                  min="0"
                                  onChange={setPartialCourierDeliveryFee}
                                />
                                <MoneyField
                                  id="partial-pkg-cost"
                                  label="Packaging cost"
                                  value={partialPackagingCost}
                                  min="0"
                                  onChange={setPartialPackagingCost}
                                />
                              </div>
                            )}
                          </div>

                          {(() => {
                            const sfCharge = Math.max(0, Number(partialCourierDeliveryFee) || 0);
                            const sfPkg = Math.max(0, Number(partialPackagingCost) || 0);
                            const sfCod = Math.round(Math.max(0, partialDeliveryChargeNum - sfCharge) * 0.01 * 100) / 100;
                            const sfLoss = Math.round((sfCharge + sfCod - partialDeliveryChargeNum + sfPkg) * 100) / 100;
                            return (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary-soft/60 px-3 py-2 text-xs">
                                <span className="text-on-surface-variant">
                                  {partialResolvedIsPartial
                                    ? `Kept: ${partialTotalKeptQty} pcs · MySQL Order keeps delivered items only`
                                    : `Courier ${formatBDT(sfCharge)}${sfCod > 0 ? ` + 1% (${formatBDT(sfCod)})` : ''} − Customer ${formatBDT(partialDeliveryChargeNum)}${sfPkg > 0 ? ` + Pkg ${formatBDT(sfPkg)}` : ''}`}
                                </span>
                                {partialResolvedIsPartial ? (
                                  <span className="font-bold tabular-nums text-on-surface">
                                    New Total: {formatBDT(partialPreviewGrandTotal)}
                                  </span>
                                ) : sfLoss >= 0 ? (
                                  <span className="font-bold tabular-nums text-error">
                                    Actual Loss: {formatBDT(sfLoss)}
                                  </span>
                                ) : (
                                  <span className="font-bold tabular-nums text-success">
                                    Net Surplus: +{formatBDT(Math.abs(sfLoss))}
                                  </span>
                                )}
                              </div>
                            );
                          })()}

                          {partialAlreadyRestored && (
                            <p className="text-[11px] text-on-surface-muted">
                              Note: Stock restoration was already logged previously for this order, so duplicate stock won&apos;t be added.
                            </p>
                          )}
                        </div>
                      )}

                      {(isSteadfastCancelLive || isSteadfastPartialReturnLive) && !partialAlreadyRestored && restoreStockSyncCheckbox}
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </Modal>

      {/* ---------- Edit items & Cost & margin dialog ---------- */}
      <Modal
        open={!!previewOrder && modalMode === 'edit_cost'}
        onClose={handleClosePreview}
        size="3xl"
        title={
          <span className="flex flex-wrap items-center gap-2">
            Order <span className="ui-kbd-id text-[15px] text-primary">{previewOrder?.code}</span>
            {previewOrder && <StatusBadge status={previewOrder.delivery_status} />}
          </span>
        }
        description={
          previewOrder && (
            <>
              Total <span className="font-semibold tabular-nums text-on-surface">{formatBDT(previewOrder.grand_total)}</span>
              {previewInfo && <> · {previewInfo.name}</>}
              {previewOrder.created_at && <> · <span className="tabular-nums">{formatLocalDateTime(previewOrder.created_at)}</span></>}
            </>
          )
        }
        headerExtra={
          <div className="border-b border-outline-variant px-3 sm:px-4">
            <Tabs
              value="edit_cost"
              onChange={() => {}}
              tabs={[{ key: 'edit_cost', label: 'Edit items & Cost & margin', icon: 'edit_note', count: editableItems.length }] as const}
            />
          </div>
        }
        bodyClassName="pt-4"
        footer={
          previewOrder && (
            <>
              <Button variant="outline" onClick={handleClosePreview}>Close</Button>
              <Button variant="outline" iconLeft="save" isLoading={savingExpense} loadingText="Saving…" onClick={handleSaveOrderExpenses}>
                Save costs
              </Button>
              {canEditItems ? (
                <Button variant="primary" iconLeft="save" isLoading={savingItems} loadingText="Saving…" onClick={handleSaveEditedItems} disabled={editableItems.length === 0}>
                  Save items & stock
                </Button>
              ) : (
                <Button
                  variant="primary"
                  iconLeft="exchange"
                  onClick={() => {
                    const id = previewOrder.id;
                    handleClosePreview();
                    navigate(`/orders/${id}/exchange`);
                  }}
                >
                  Exchange order
                </Button>
              )}
            </>
          )
        }
      >
        {previewOrder && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            <div className="min-w-0 space-y-3 lg:col-span-8">
              {!canEditItems ? (
                <InlineAlert tone="warning" title="Edit locked — Only Exchange is allowed">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{editEligibility.reason} You can still record courier & packaging costs on the right.</span>
                  </div>
                </InlineAlert>
              ) : (
                <div className="rounded-xl border border-outline-variant p-2.5 sm:p-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="shrink-0 text-xs font-medium text-on-surface">Add product</span>
                    <div className="min-w-[220px] flex-1">
                      <SearchInput value={itemSearch} onChange={setItemSearch} placeholder="Search product name or SKU…" size="sm" />
                    </div>
                  </div>
                  <div className="custom-scrollbar mt-2 flex max-h-[60px] flex-wrap gap-1.5 overflow-y-auto">
                    {catalogProducts
                      .filter((p) => !itemSearch || p.name.toLowerCase().includes(itemSearch.toLowerCase()) || String(p.sku).toLowerCase().includes(itemSearch.toLowerCase()))
                      .slice(0, 8)
                      .map((prod) => {
                        const prodStock = Array.isArray(prod.variations) && prod.variations.length > 0
                          ? prod.variations.reduce((s: number, v: any) => s + (Number(v.qty) || 0), 0)
                          : Number(prod.current_stock) || 0;
                        const outOfStock = prodStock <= 0;
                        return (
                          <button
                            key={prod.id}
                            type="button"
                            disabled={outOfStock}
                            onClick={() => handleAddItemToOrder(prod)}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-outline-variant bg-surface py-0.5 pl-1 pr-2.5 text-[11.5px] font-medium text-on-surface transition-colors hover:border-primary/40 hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <ProductThumb src={prod.thumbnail_url} alt="" size="xs" className="rounded-full" />
                            <Icon name="add" size={12} className="text-primary" />
                            <span className="max-w-[210px] truncate">{prod.name}</span>
                            <span className="tabular-nums text-on-surface-variant">{formatBDT(prod.unit_price)}</span>
                            <span className={cx('tabular-nums text-[11px]', outOfStock ? 'text-error' : 'text-on-surface-muted')}>
                              ({prodStock})
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-outline-variant lg:overflow-visible">
                <table className="ui-table w-full">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Variation</th>
                      <th className="num">Unit price</th>
                      <th>Quantity</th>
                      <th className="num">Subtotal</th>
                      <th className="w-9 text-right"><span className="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingItems ? (
                      <TableSkeleton rows={3} cols={6} />
                    ) : editableItems.length === 0 ? (
                      <tr>
                        <td colSpan={6}>
                          <EmptyState compact icon="shopping_bag" title="No items in this order" description="Add a product from the catalog above." />
                        </td>
                      </tr>
                    ) : (
                      editableItems.map((item) => {
                        const varOpts = item.available_variation_stocks.length > 0
                          ? item.available_variation_stocks
                          : item.available_variations.map((v) => ({ variant: v, qty: 0 }));
                        const maxQty = getItemMaxQty(item);
                        return (
                        <tr key={item.id}>
                          <td className="max-w-[210px] font-medium">
                            <div className="flex items-center gap-2">
                              <ProductThumb src={item.thumbnail_url} alt={item.name} size="sm" />
                              <span className="line-clamp-2 min-w-0 text-[12.5px] leading-snug">{item.name}</span>
                            </div>
                          </td>
                          <td>
                            <VariationStockSelect
                              ariaLabel={`Variation for ${item.name}`}
                              value={item.variation}
                              originalValue={item.original_variation}
                              options={varOpts}
                              disabled={!canEditItems}
                              onChange={(nextVar) => {
                                const match = varOpts.find((s) => s.variant === nextVar);
                                if (!match || match.qty <= 0) return;
                                setEditableItems((prev) =>
                                  prev.map((x) =>
                                    x.id === item.id
                                      ? {
                                          ...x,
                                          variation: nextVar,
                                          quantity: Math.min(x.quantity, Math.max(1, match.qty)),
                                        }
                                      : x
                                  )
                                );
                              }}
                            />
                          </td>
                          <td className="num whitespace-nowrap">{formatBDT(item.price)}</td>
                          <td>
                            <QtyStepper value={item.quantity} onDec={() => handleItemQtyChange(item.id, -1)} onInc={() => handleItemQtyChange(item.id, 1)} label={item.name} max={maxQty} disabled={!canEditItems} />
                          </td>
                          <td className="num whitespace-nowrap font-semibold">{formatBDT(item.price * item.quantity)}</td>
                          <td className="w-9 text-right">
                            <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title={`Remove ${item.name}`} disabled={!canEditItems} onClick={() => handleRemoveItem(item.id)} className="hover:!text-error" />
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col gap-3 rounded-xl bg-surface-container-low px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-relaxed text-on-surface-variant">
                  {canEditItems
                    ? 'Saving updates the order lines, recalculates the order total (with shipping & discount) and adjusts product stock by the difference.'
                    : 'Items can no longer be modified for this order. Use Exchange order to swap products or adjust quantities.'}
                </p>
                <div className="shrink-0 space-y-0.5 sm:text-right">
                  <div className="flex items-center justify-between gap-4 text-xs text-on-surface-variant sm:justify-end">
                    <span>Items subtotal</span>
                    <span className="font-medium tabular-nums text-on-surface">{formatBDT(editedSubtotal)}</span>
                  </div>
                  {orderShippingTotal > 0 && (
                    <div className="flex items-center justify-between gap-4 text-xs text-on-surface-variant sm:justify-end">
                      <span>Delivery charge</span>
                      <span className="font-medium tabular-nums text-on-surface">+ {formatBDT(orderShippingTotal)}</span>
                    </div>
                  )}
                  {orderTaxTotal > 0 && (
                    <div className="flex items-center justify-between gap-4 text-xs text-on-surface-variant sm:justify-end">
                      <span>Tax</span>
                      <span className="font-medium tabular-nums text-on-surface">+ {formatBDT(orderTaxTotal)}</span>
                    </div>
                  )}
                  {orderDiscountTotal > 0 && (
                    <div className="flex items-center justify-between gap-4 text-xs text-on-surface-variant sm:justify-end">
                      <span>Discount</span>
                      <span className="font-medium tabular-nums text-error">− {formatBDT(orderDiscountTotal)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-4 border-t border-outline-variant/60 pt-1 sm:justify-end">
                    <span className="text-xs font-medium text-on-surface-variant">Order grand total</span>
                    <span className="text-lg font-bold tabular-nums text-on-surface">{formatBDT(liveOrderGrandTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-4">
              <section className="rounded-xl border border-outline-variant p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-on-surface">Courier & packaging costs</h3>
                    <p className="mt-0.5 text-[11px] text-on-surface-variant">Actual courier deduction & P&L cost (editable for old orders).</p>
                  </div>
                </div>
                <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-surface-container p-1">
                  {(['steadfast', 'pathao', 'manual'] as const).map((prov) => (
                    <button
                      key={prov}
                      type="button"
                      onClick={() => handleExpenseProviderSwitch(prov)}
                      className={cx(
                        'rounded-md px-2 py-1 text-[11px] font-medium capitalize transition-colors',
                        expenseProvider === prov
                          ? 'bg-surface text-on-surface shadow-2xs'
                          : 'text-on-surface-variant hover:text-on-surface'
                      )}
                    >
                      {prov}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <MoneyField
                    id="c-fee"
                    label="Courier delivery"
                    labelAction={
                      expenseProvider === 'steadfast' && deliveryFeeNum !== courierFeeDefaults.steadfast_delivery_fee ? (
                        <button
                          type="button"
                          onClick={() => handleCourierFeeInputChange(String(courierFeeDefaults.steadfast_delivery_fee))}
                          className="text-[10px] font-semibold text-primary hover:underline"
                        >
                          ৳{courierFeeDefaults.steadfast_delivery_fee}
                        </button>
                      ) : expenseProvider === 'pathao' &&
                        Number(previewOrder?.pathao_delivery_fee) > 0 &&
                        deliveryFeeNum !== Number(previewOrder?.pathao_delivery_fee) ? (
                        <button
                          type="button"
                          onClick={() => handleCourierFeeInputChange(String(Number(previewOrder.pathao_delivery_fee)))}
                          className="text-[10px] font-semibold text-primary hover:underline"
                        >
                          API ৳{Number(previewOrder.pathao_delivery_fee)}
                        </button>
                      ) : null
                    }
                    value={courierFeeInput}
                    onChange={handleCourierFeeInputChange}
                  />
                  <MoneyField id="c-ret" label="Return charge" value={returnFeeInput} onChange={setReturnFeeInput} />
                  <MoneyField
                    id="c-cod"
                    label={`COD 1% ${codCommissionManual ? '(manual)' : '(auto)'}`}
                    labelAction={
                      codCommissionManual ? (
                        <button
                          type="button"
                          onClick={() => setCodCommissionManual(false)}
                          className="text-[10px] font-semibold text-primary hover:underline"
                        >
                          Auto
                        </button>
                      ) : null
                    }
                    value={codCommissionManual ? codCommissionInput : String(autoCodCommission)}
                    onChange={(val) => {
                      setCodCommissionManual(true);
                      setCodCommissionInput(val);
                    }}
                  />
                  <MoneyField id="c-pack" label="Packaging" value={packagingCostInput} onChange={setPackagingCostInput} />
                  {isPreviewReturned ? (
                    <>
                      <MoneyField
                        id="c-cust-ret"
                        label="Customer paid fee"
                        value={customerPaidReturnFeeInput}
                        onChange={setCustomerPaidReturnFeeInput}
                      />
                      <MoneyField id="c-oth" label="Other cost" value={otherCostInput} onChange={setOtherCostInput} />
                    </>
                  ) : (
                    <div className="col-span-2">
                      <MoneyField id="c-oth" label="Other cost" value={otherCostInput} onChange={setOtherCostInput} />
                    </div>
                  )}
                </div>
              </section>

              <section className="flex flex-col gap-3 rounded-xl border border-outline-variant p-4">
                <h3 className="text-sm font-semibold text-on-surface">
                  {isPreviewReturned ? 'Return loss summary' : 'Courier payout & margin'}
                </h3>
                {isPreviewReturned ? (
                  <>
                    <div className="divide-y divide-outline-variant">
                      <KeyValue
                        label={
                          expenseProvider === 'steadfast'
                            ? `Courier charge (Steadfast ${formatBDT(deliveryFeeNum)})`
                            : expenseProvider === 'pathao'
                              ? `Courier charge (Pathao ${formatBDT(deliveryFeeNum)}${returnFeeNum > 0 ? ` + ${formatBDT(returnFeeNum)} ret` : ''})`
                              : 'Courier + return charge'
                        }
                      >
                        <span className="tabular-nums text-error">{formatBDT(deliveryFeeNum + returnFeeNum)}</span>
                      </KeyValue>
                      {effectiveCodCommission > 0 && (
                        <KeyValue label="COD 1% commission">
                          <span className="tabular-nums text-error">+ {formatBDT(effectiveCodCommission)}</span>
                        </KeyValue>
                      )}
                      <KeyValue label={`Customer paid fee${orderShippingTotal > 0 ? ` (Order ${formatBDT(orderShippingTotal)})` : ''}`}>
                        <span className="tabular-nums text-success">
                          {customerPaidReturnFeeNum > 0 ? `− ${formatBDT(customerPaidReturnFeeNum)}` : formatBDT(0)}
                        </span>
                      </KeyValue>
                      <KeyValue label="Courier net loss">
                        <span className={cx('font-semibold tabular-nums', liveCourierReturnNetLoss >= 0 ? 'text-error' : 'text-success')}>
                          {liveCourierReturnNetLoss >= 0 ? formatBDT(liveCourierReturnNetLoss) : `+${formatBDT(Math.abs(liveCourierReturnNetLoss))}`}
                        </span>
                      </KeyValue>
                      <KeyValue label="Packaging & other">
                        <span className="tabular-nums text-error">+ {formatBDT(packagingCostNum + otherCostNum)}</span>
                      </KeyValue>
                    </div>
                    <div className={cx('mt-auto flex items-baseline justify-between gap-3 rounded-lg px-4 py-3', liveTotalReturnLoss >= 0 ? 'bg-error/10' : 'bg-success/10')}>
                      <span className={cx('text-[13px] font-semibold', liveTotalReturnLoss >= 0 ? 'text-error' : 'text-success')}>
                        {liveTotalReturnLoss >= 0 ? 'Total actual loss' : 'Net surplus'}
                      </span>
                      <span className={cx('text-lg font-bold tabular-nums', liveTotalReturnLoss >= 0 ? 'text-error' : 'text-success')}>
                        {liveTotalReturnLoss >= 0 ? formatBDT(liveTotalReturnLoss) : `+${formatBDT(Math.abs(liveTotalReturnLoss))}`}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="divide-y divide-outline-variant">
                      <KeyValue label="Order COD (grand total)">
                        <span className="tabular-nums">{formatBDT(liveOrderGrandTotal)}</span>
                      </KeyValue>
                      <KeyValue label="Courier delivery">
                        <span className="tabular-nums text-error">− {formatBDT(deliveryFeeNum)}</span>
                      </KeyValue>
                      <KeyValue label={`COD 1% (${expenseProvider})`}>
                        <span className="tabular-nums text-error">− {formatBDT(effectiveCodCommission)}</span>
                      </KeyValue>
                      <KeyValue label="Net courier payout">
                        <span className="font-semibold tabular-nums text-success">{formatBDT(liveNetPayout)}</span>
                      </KeyValue>
                      <KeyValue label="Packaging & other">
                        <span className="tabular-nums text-error">− {formatBDT(packagingCostNum + otherCostNum)}</span>
                      </KeyValue>
                    </div>
                    <div className="mt-auto flex items-baseline justify-between gap-3 rounded-lg bg-primary-soft px-4 py-3">
                      <span className="text-[13px] font-semibold text-on-primary-soft">Net before product cost</span>
                      <span className="text-lg font-bold tabular-nums text-on-surface">
                        {formatBDT(liveOrderGrandTotal - totalOrderExpenses)}
                      </span>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        )}
      </Modal>

      {rowMenu &&
        createPortal(
          <div
            ref={rowMenuRef}
            role="menu"
            style={{ top: rowMenu.top, left: rowMenu.left }}
            className="fixed z-[200] w-[216px] overflow-hidden rounded-xl border border-outline-variant bg-surface-raised p-1.5 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePrintAction(rowMenu.order, 'invoice')}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface-container"
            >
              <Icon name="printer" size={15} className="text-on-surface-variant" />
              <span>Print</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleDownloadInvoiceAction(rowMenu.order)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface-container"
            >
              <Icon name="download" size={15} className="text-on-surface-variant" />
              <span>Download Invoice</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePrintAction(rowMenu.order, 'thermal')}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface-container"
            >
              <Icon name="download" size={15} className="text-on-surface-variant" />
              <span>Print Thermal Invoice</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePrintAction(rowMenu.order, 'shipping_label')}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface-container"
            >
              <Icon name="download" size={15} className="text-on-surface-variant" />
              <span>Print Shipping Label</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handlePaymentNotificationAction(rowMenu.order)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-on-surface transition-colors hover:bg-surface-container"
            >
              <Icon name="notifications" size={15} className="text-on-surface-variant" />
              <span>Payment Notification</span>
            </button>
            <div className="my-1 border-t border-outline-variant/60" />
            <button
              type="button"
              role="menuitem"
              onClick={() => handleDeleteOrderAction(rowMenu.order)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-error transition-colors hover:bg-error/[0.08]"
            >
              <Icon name="delete" size={15} className="text-error" />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}

