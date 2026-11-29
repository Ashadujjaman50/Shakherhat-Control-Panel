import React, { useEffect, useRef, useState } from "react";
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, EmptyState, InlineAlert, KeyValue, Modal, PageHeader, ProductThumb, SearchInput, SegmentedControl,
  StatusBadge, TableSkeleton, Tabs, Skeleton, cx, prettyStatus,
} from '../components/ui/primitives.js';
import type { BadgeTone } from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField, QtyStepper } from '../components/ui/inputs.js';
import { formatBDT, formatLocalDateTime, getLocalDateString, getOrderCourierInfo, parseShippingAddress } from '../utils/orderHelpers.js';
import { downloadOrderInvoicePdf, printOrderDocument } from '../utils/orderPrint.js';

interface EditableOrderItem {
  id: string;
  order_detail_id?: number;
  product_id: number;
  name: string;
  variation: string;
  price: number;
  quantity: number;
  thumbnail_url?: string | null;
  available_variations: string[];
}

export default function Orders() {
  const navigate = useNavigate();
  const [orders, setOrders] = useState<any[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewOrder, setPreviewOrder] = useState<any | null>(null);
  const [modalTab, setModalTab] = useState<'courier' | 'items' | 'expenses'>('courier');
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

  // Order Items Editor UI State
  const [editableItems, setEditableItems] = useState<EditableOrderItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [savingItems, setSavingItems] = useState(false);
  const [itemSearch, setItemSearch] = useState('');

  // Courier & Packaging Cost UI State
  const [courierFeeInput, setCourierFeeInput] = useState<string>('0');
  const [packagingCostInput, setPackagingCostInput] = useState<string>('15');
  const [returnFeeInput, setReturnFeeInput] = useState<string>('0');
  const [otherCostInput, setOtherCostInput] = useState<string>('0');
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

  const openOrderModal = async (order: any, initialTab: 'courier' | 'items' | 'expenses' = 'courier') => {
    const courierInfo = getOrderCourierInfo(order);
    setPreviewOrder(order);
    setModalTab(initialTab);
    setLivePathaoData(null);
    setLiveSteadfastData(null);
    setRestoreStockOnSync(true);
    setSyncError(null);
    setSelectedCourierProvider(courierInfo.provider === 'Steadfast' ? 'steadfast' : 'pathao');
    setSteadfastConsignmentInput('');
    setManualOrderStatus(order.delivery_status || 'pending');
    setLoadingItems(true);

    try {
      const [itemsRes, expRes] = await Promise.all([
        fetch(`/api/orders/${order.id}/items`),
        fetch(`/api/orders/${order.id}/expenses`),
      ]);
      const itemsData = await itemsRes.json();
      const expData = await expRes.json();

      if (itemsData.success && Array.isArray(itemsData.items)) {
        setEditableItems(
          itemsData.items.map((it: any) => {
            const qty = Math.max(1, Number(it.quantity) || 1);
            const totalLine = Number(it.price) || 0;
            return {
              id: `od-${it.id}`,
              order_detail_id: Number(it.id),
              product_id: Number(it.product_id),
              name: it.product_name || `Product #${it.product_id}`,
              variation: it.variation || 'Standard',
              price: Number((totalLine / qty).toFixed(2)),
              quantity: qty,
              thumbnail_url: it.thumbnail_url || null,
              available_variations: it.available_variations || [it.variation || 'Standard'],
            };
          })
        );
      }

      if (expData.success && expData.expense) {
        setCourierFeeInput(String(expData.expense.delivery_fee ?? 0));
        setPackagingCostInput(String(expData.expense.packaging_cost ?? 15));
        setReturnFeeInput(String(expData.expense.return_fee ?? 0));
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
        setLivePathaoData({ ...data.data, _mapped_delivery_status: data.mapped_delivery_status });
        setRestoreStockOnSync(true);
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
    } catch (e: any) {
      setSyncError(e.message);
    } finally {
      setSyncingSteadfast(false);
    }
  };

  const handleUpdateSteadfast = async () => {
    if (!previewOrder || !liveSteadfastData) return;
    setUpdatingSteadfast(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/steadfast-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          steadfast_data: liveSteadfastData,
          restore_stock: isSteadfastCancelLive ? restoreStockOnSync : false,
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update Steadfast status');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      setLiveSteadfastData(null);
      if (data.stock_restored) {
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
    if (!previewOrder || editableItems.length === 0) return;
    setSavingItems(true);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/items`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
          courier_provider: selectedCourierProvider,
          delivery_fee: Number(courierFeeInput) || 0,
          packaging_cost: Number(packagingCostInput) || 0,
          return_fee: Number(returnFeeInput) || 0,
          other_cost: Number(otherCostInput) || 0,
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed saving order expenses');
      showToast(`Order #${previewOrder.code} courier & packaging costs saved.`);
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewOrder(null);
    setLivePathaoData(null);
    setLiveSteadfastData(null);
    setRestoreStockOnSync(true);
    setSyncError(null);
  };

  const handleAddItemToOrder = (product: any) => {
    const vars = Array.isArray(product.variations)
      ? product.variations.map((v: any) => v.variant || v)
      : ['Standard'];
    setEditableItems((prev) => [
      ...prev,
      {
        id: `new-${Date.now()}-${product.id}`,
        product_id: product.id,
        name: product.name,
        variation: vars[0] || 'Standard',
        price: Number(product.unit_price) || 0,
        quantity: 1,
        thumbnail_url: product.thumbnail_url || null,
        available_variations: vars,
      },
    ]);
  };

  const handleItemQtyChange = (id: string, delta: number) => {
    setEditableItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, quantity: Math.max(1, item.quantity + delta) } : item))
    );
  };

  const handleRemoveItem = (id: string) => {
    setEditableItems((prev) => prev.filter((item) => item.id !== id));
  };

  const editedSubtotal = editableItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const totalOrderExpenses =
    (Number(courierFeeInput) || 0) +
    (Number(packagingCostInput) || 0) +
    (Number(returnFeeInput) || 0) +
    (Number(otherCostInput) || 0);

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
    const isPos = String(order.order_from || '').trim().toLowerCase() === 'pos';
    const rawSource = String(order.order_source || '').trim().toLowerCase();
    const showSource = rawSource && rawSource !== 'null' && rawSource !== 'registered';
    if (!isPos && !showSource) return null;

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
      </span>
    );
  };

  const renderRowActions = (order: any) => (
    <div className="flex items-center justify-end gap-0.5">
      <Button variant="ghost" size="sm" iconOnly title="Order details" iconLeft="picture_as_pdf" onClick={() => navigate(`/orders/${order.id}`)} />
      <Button variant="ghost" size="sm" iconOnly title="Manage order & courier" iconLeft="visibility" onClick={() => openOrderModal(order, 'courier')} />
      <Button variant="ghost" size="sm" iconOnly title="Edit items" iconLeft="edit_note" onClick={() => openOrderModal(order, 'items')} />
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
              <option>In Review</option>
              <option>Delivered (Pending Approval)</option>
              <option>At Sorting</option>
              <option>Assigned for Delivery</option>
              <option>At Delivery Hub</option>
              <option>In Transit</option>
              <option>On Hold</option>
              <option>Delivered</option>
              <option>Partial Delivery</option>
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
                          <div className="mt-0.5 text-xs text-on-surface-variant">
                            {courier.provider} · <span className="ui-kbd-id">{courier.consignmentId}</span>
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
                          <Badge tone={providerTone(courier.provider)}>{courier.provider}</Badge>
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
                          <Badge tone={providerTone(courier.provider)}>{courier.provider}</Badge>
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

      {/* ---------- Order management dialog ---------- */}
      <Modal
        open={!!previewOrder}
        onClose={handleClosePreview}
        size="xl"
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
              value={modalTab}
              onChange={setModalTab}
              tabs={[
                { key: 'courier', label: 'Courier & status', icon: 'local_shipping' },
                { key: 'items', label: 'Edit items', icon: 'edit_note', count: editableItems.length },
                { key: 'expenses', label: 'Cost & margin', icon: 'receipt_long' },
              ] as const}
            />
          </div>
        }
        bodyClassName="pt-5"
        footer={
          previewOrder && (
            <>
              <Button variant="outline" onClick={handleClosePreview}>Close</Button>
              {modalTab === 'courier' &&
                previewOrder.delivery_status === 'pending' &&
                ((selectedCourierProvider === 'pathao' && !previewOrder.pathao_consignment_id) ||
                  (selectedCourierProvider === 'steadfast' && !previewOrder.steadfast_consignment_id)) && (
                  <Button variant="accent" iconLeft="local_shipping" onClick={handleSendToCourier} isLoading={sendingToCourier} loadingText="Sending…">
                    Send to {selectedCourierProvider === 'steadfast' ? 'Steadfast' : 'Pathao'}
                  </Button>
                )}
              {modalTab === 'courier' &&
                selectedCourierProvider === 'pathao' &&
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
              {modalTab === 'courier' &&
                selectedCourierProvider === 'steadfast' &&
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
              {modalTab === 'items' && (
                <Button variant="primary" iconLeft="save" isLoading={savingItems} loadingText="Saving…" onClick={handleSaveEditedItems} disabled={editableItems.length === 0}>
                  Save items & stock
                </Button>
              )}
              {modalTab === 'expenses' && (
                <Button variant="primary" iconLeft="save" isLoading={savingExpense} loadingText="Saving…" onClick={handleSaveOrderExpenses}>
                  Save costs
                </Button>
              )}
            </>
          )
        }
      >
        {previewOrder && modalTab === 'courier' && (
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
                  options={[{ key: 'pathao', label: 'Pathao' }, { key: 'steadfast', label: 'Steadfast' }] as const}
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
                      {isPathaoCancelLive && restoreStockSyncCheckbox}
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
                    <div className="divide-y divide-outline-variant rounded-xl border border-outline-variant px-4">
                      {previewOrder.steadfast_consignment_id && (
                        <KeyValue label="Consignment ID"><span className="ui-kbd-id text-primary">{previewOrder.steadfast_consignment_id}</span></KeyValue>
                      )}
                      <KeyValue label="Steadfast status"><StatusBadge status={previewOrder.steadfast_status || 'Not synced'} /></KeyValue>
                      {previewOrder.steadfast_tracking_code && (
                        <KeyValue label="Tracking code"><span className="ui-kbd-id text-primary">{previewOrder.steadfast_tracking_code}</span></KeyValue>
                      )}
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
                          <KeyValue label="Order status"><StatusBadge status={liveSteadfastData.mapped?.delivery_status} /></KeyValue>
                          <KeyValue label="Payment">
                            {liveSteadfastData.mapped?.payment_status === 'paid'
                              ? 'Paid'
                              : `No change (${prettyStatus(previewOrder.payment_status)})`}
                          </KeyValue>
                        </div>
                      </div>
                      {isSteadfastCancelLive && restoreStockSyncCheckbox}
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {previewOrder && modalTab === 'items' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-outline-variant p-4">
              <span className="ui-label">Add a product to this order</span>
              <SearchInput value={itemSearch} onChange={setItemSearch} placeholder="Search product name or SKU…" size="sm" />
              <div className="custom-scrollbar mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto">
                {catalogProducts
                  .filter((p) => !itemSearch || p.name.toLowerCase().includes(itemSearch.toLowerCase()) || String(p.sku).toLowerCase().includes(itemSearch.toLowerCase()))
                  .slice(0, 10)
                  .map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => handleAddItemToOrder(prod)}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-outline-variant bg-surface py-1 pl-1.5 pr-3 text-xs font-medium text-on-surface transition-colors hover:border-primary/40 hover:bg-primary-soft"
                    >
                      <ProductThumb src={prod.thumbnail_url} alt="" size="xs" className="rounded-full" />
                      <Icon name="add" size={13} className="text-primary" />
                      <span className="truncate">{prod.name}</span>
                      <span className="tabular-nums text-on-surface-variant">{formatBDT(prod.unit_price)}</span>
                    </button>
                  ))}
              </div>
            </div>

            <div className="custom-scrollbar overflow-x-auto rounded-xl border border-outline-variant">
              <table className="ui-table min-w-[620px]">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Variation</th>
                    <th className="num">Unit price</th>
                    <th>Quantity</th>
                    <th className="num">Subtotal</th>
                    <th className="text-right"><span className="sr-only">Remove</span></th>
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
                    editableItems.map((item) => (
                      <tr key={item.id}>
                        <td className="max-w-[240px] font-medium">
                          <div className="flex items-center gap-2.5">
                            <ProductThumb src={item.thumbnail_url} alt={item.name} size="sm" />
                            <span className="line-clamp-2 min-w-0">{item.name}</span>
                          </div>
                        </td>
                        <td>
                          <select
                            aria-label={`Variation for ${item.name}`}
                            value={item.variation}
                            onChange={(e) => setEditableItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, variation: e.target.value } : x)))}
                            className="ui-input ui-input-sm w-auto min-w-[120px]"
                          >
                            {item.available_variations.map((v) => (
                              <option key={v} value={v}>{v}</option>
                            ))}
                          </select>
                        </td>
                        <td className="num">{formatBDT(item.price)}</td>
                        <td>
                          <QtyStepper value={item.quantity} onDec={() => handleItemQtyChange(item.id, -1)} onInc={() => handleItemQtyChange(item.id, 1)} label={item.name} />
                        </td>
                        <td className="num font-semibold">{formatBDT(item.price * item.quantity)}</td>
                        <td className="text-right">
                          <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title={`Remove ${item.name}`} onClick={() => handleRemoveItem(item.id)} className="hover:!text-error" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-3 rounded-xl bg-surface-container-low p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-on-surface-variant">
                Saving updates the order lines, recalculates the order total and adjusts product stock by the difference.
              </p>
              <div className="shrink-0 sm:text-right">
                <p className="text-xs text-on-surface-variant">New items subtotal</p>
                <p className="text-lg font-bold tabular-nums text-on-surface">{formatBDT(editedSubtotal)}</p>
              </div>
            </div>
          </div>
        )}

        {previewOrder && modalTab === 'expenses' && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <section className="rounded-xl border border-outline-variant p-4">
              <h3 className="text-sm font-semibold text-on-surface">Courier & packaging costs</h3>
              <p className="mb-4 mt-0.5 text-xs text-on-surface-variant">Recorded for this order and used in the P&L report.</p>
              <div className="grid grid-cols-2 gap-3">
                <MoneyField id="c-fee" label="Delivery fee" value={courierFeeInput} onChange={setCourierFeeInput} />
                <MoneyField id="c-pack" label="Packaging" value={packagingCostInput} onChange={setPackagingCostInput} />
                <MoneyField id="c-ret" label="Return / COD penalty" value={returnFeeInput} onChange={setReturnFeeInput} />
                <MoneyField id="c-oth" label="Other cost" value={otherCostInput} onChange={setOtherCostInput} />
              </div>
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-outline-variant p-4">
              <h3 className="text-sm font-semibold text-on-surface">Order margin</h3>
              <div className="divide-y divide-outline-variant">
                <KeyValue label="Order grand total"><span className="tabular-nums">{formatBDT(previewOrder.grand_total)}</span></KeyValue>
                <KeyValue label="Courier & packaging"><span className="tabular-nums text-error">− {formatBDT(totalOrderExpenses)}</span></KeyValue>
              </div>
              <div className="mt-auto flex items-baseline justify-between gap-3 rounded-lg bg-primary-soft px-4 py-3">
                <span className="text-[13px] font-semibold text-on-primary-soft">Net before product cost</span>
                <span className="text-lg font-bold tabular-nums text-on-surface">
                  {formatBDT((Number(previewOrder.grand_total) || 0) - totalOrderExpenses)}
                </span>
              </div>
            </section>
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

