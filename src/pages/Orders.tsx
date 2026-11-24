import React, { useEffect, useState } from "react";
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Button from '../components/ui/Button.js';
import { formatBDT, getOrderCourierInfo, parseShippingAddress } from '../utils/orderHelpers.js';

interface EditableOrderItem {
  id: string;
  order_detail_id?: number;
  product_id: number;
  name: string;
  variation: string;
  price: number;
  quantity: number;
  available_variations: string[];
}

export default function Orders() {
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Unified Courier + Order Editing UI State
  const [selectedCourierProvider, setSelectedCourierProvider] = useState<'pathao' | 'steadfast'>('pathao');
  const [steadfastConsignmentInput, setSteadfastConsignmentInput] = useState('');
  const [syncingSteadfast, setSyncingSteadfast] = useState(false);
  const [manualOrderStatus, setManualOrderStatus] = useState('pending');
  const [savingStatus, setSavingStatus] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [restoreStockOnCancel, setRestoreStockOnCancel] = useState(true);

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

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  };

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
    setSyncError(null);
    setSelectedCourierProvider(courierInfo.provider === 'Steadfast' ? 'steadfast' : 'pathao');
    setSteadfastConsignmentInput(order.steadfast_consignment_id || order.steadfast_tracking_code || '');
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
      if (order.delivery_status?.toLowerCase() !== statusFilter.toLowerCase()) match = false;
    }

    if (courierStatusFilter !== 'All Courier Statuses') {
      const activeCourierStatus = (order.pathao_status || order.steadfast_status || '').toLowerCase();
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
        setLivePathaoData(data.data);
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

  const handleUpdatePathao = async () => {
    if (!previewOrder || !livePathaoData) return;
    setUpdatingPathao(true);
    setSyncError(null);
    try {
      const targetId = previewOrder.id || previewOrder.code;
      const res = await fetch(`/api/orders/${targetId}/pathao-status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pathao_data: livePathaoData })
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
      showToast(`Order #${previewOrder.code || previewOrder.id} status updated in database!`);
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

  const handleSyncSteadfast = async () => {
    if (!previewOrder) return;
    setSyncingSteadfast(true);
    setSyncError(null);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/sync-steadfast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consignment_id: steadfastConsignmentInput })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Steadfast sync failed');
      setPreviewOrder(data.order);
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      showToast(`Steadfast synced: ${data.order?.steadfast_status}`);
    } catch (e: any) {
      setSyncError(e.message);
    } finally {
      setSyncingSteadfast(false);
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

  const handleCancelOrderRestoreStock = async () => {
    if (!previewOrder) return;
    setCancellingOrder(true);
    try {
      const res = await fetch(`/api/orders/${previewOrder.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restore_stock: restoreStockOnCancel })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancel failed');
      setPreviewOrder(data.order);
      setManualOrderStatus('cancelled');
      setOrders(prev => prev.map(o => (o.id === previewOrder.id ? data.order : o)));
      if (data.stock_restored) {
        showToast(`Order #${previewOrder.code} cancelled and stock restored for ${data.restored_items?.length || 0} product(s)!`);
      } else if (data.already_restored) {
        showToast(`Order #${previewOrder.code} marked cancelled (stock was already restored earlier).`);
      } else {
        showToast(`Order #${previewOrder.code} cancelled without deleting order record.`);
      }
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setCancellingOrder(false);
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
      showToast(`Order #${previewOrder.code} courier & packaging expenses saved in SQLite!`);
    } catch (e: any) {
      showToast(`Error: ${e.message}`);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleClosePreview = () => {
    setPreviewOrder(null);
    setLivePathaoData(null);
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
    hiddenElement.download = `orders_${new Date().toISOString().split('T')[0]}.csv`;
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
      doc.save(`orders_${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (err) {
      console.error("Failed to generate PDF", err);
      alert("Failed to generate PDF. Please try again.");
    } finally {
      setIsExportingPDF(false);
    }
  };

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-lg">
      {/* Filter Toolbar */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md shadow-sm space-y-md">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-md">
          <div>
            <label className="block font-label-md text-xs text-on-surface-variant mb-1">Search Order / Phone / ID</label>
            <input
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
              placeholder="Code, name, phone, consignment..."
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
          <div>
            <label className="block font-label-md text-xs text-on-surface-variant mb-1">Courier Provider</label>
            <select
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
              value={courierFilter}
              onChange={e => setCourierFilter(e.target.value)}
            >
              <option>All Couriers</option>
              <option>Pathao</option>
              <option>Steadfast</option>
              <option>RedX</option>
              <option>Unassigned</option>
            </select>
          </div>
          <div>
            <label className="block font-label-md text-xs text-on-surface-variant mb-1">Order Status</label>
            <select
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
            >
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
            <label className="block font-label-md text-xs text-on-surface-variant mb-1">Courier Status</label>
            <select
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
              value={courierStatusFilter}
              onChange={e => setCourierStatusFilter(e.target.value)}
            >
              <option>All Courier Statuses</option>
              <option>Pending</option>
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
            <label className="block font-label-md text-xs text-on-surface-variant mb-1">Payment</label>
            <select
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
              value={paymentFilter}
              onChange={e => setPaymentFilter(e.target.value)}
            >
              <option>All Payment</option>
              <option>Paid</option>
              <option>Unpaid</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-sm pt-sm border-t border-outline-variant/50">
          <div className="text-xs text-on-surface-variant">
            Showing <span className="font-bold text-on-surface">{filteredOrders.length}</span> matching orders
            {selectedOrders.size > 0 && <span className="ml-2 text-primary font-bold">({selectedOrders.size} selected)</span>}
          </div>
          <div className="flex items-center gap-sm">
            <Button variant="danger" size="sm" iconLeft="picture_as_pdf" isLoading={isExportingPDF} loadingText="Exporting..." onClick={exportToPDF}>
              PDF
            </Button>
            <Button variant="primary" size="sm" iconLeft="download" onClick={exportToCSV}>
              Export CSV
            </Button>
          </div>
        </div>
      </section>

      {/* Orders Table */}
      <section className="bg-surface rounded-xl border border-outline-variant shadow-sm overflow-hidden">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse">
            <thead className="bg-theme-table-header border-b border-theme-table-border">
              <tr>
                <th className="p-md text-center">
                  <input
                    type="checkbox"
                    className="rounded border-outline-variant text-primary focus:ring-primary w-4 h-4 cursor-pointer"
                    onChange={toggleSelectAll}
                    checked={paginatedOrders.length > 0 && selectedOrders.size === paginatedOrders.length}
                  />
                </th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Order & Consignment</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Customer</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Total</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Order Status</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Courier</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider">Pay Status</th>
                <th className="p-md font-label-md text-theme-table-header-text font-bold uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr><td colSpan={8} className="p-xl text-center text-on-surface-variant">Loading orders...</td></tr>
              ) : paginatedOrders.map((order, i) => {
                const { name, phone } = parseShippingAddress(order);
                const courier = getOrderCourierInfo(order);
                return (
                  <tr key={order.id} className={`transition-colors group ${selectedOrders.has(i) ? 'bg-primary/5' : 'hover:bg-surface-container-high'}`}>
                    <td className="p-md text-center">
                      <input
                        type="checkbox"
                        className="rounded border-outline-variant text-primary focus:ring-primary w-4 h-4 cursor-pointer"
                        checked={selectedOrders.has(i)}
                        onChange={() => toggleSelectOrder(i)}
                      />
                    </td>
                    <td className="p-md">
                      <div className="font-data-mono text-primary font-bold">{order.code}</div>
                      {courier.consignmentId && (
                        <div className="text-[11px] mt-1">
                          <span className="font-medium text-on-surface-variant">{courier.provider}:</span>{' '}
                          <span className="font-data-mono text-primary">{courier.consignmentId}</span>
                        </div>
                      )}
                    </td>
                    <td className="p-md">
                      <div className="text-body-md font-bold">{name}</div>
                      <div className="text-[12px] text-on-surface-variant font-data-mono">{phone}</div>
                    </td>
                    <td className="p-md font-bold font-data-mono">{formatBDT(order.grand_total)}</td>
                    <td className="p-md">
                      <span className={`px-2 py-1 rounded-full text-[11px] font-bold uppercase tracking-tight border ${
                        order.delivery_status?.toLowerCase() === 'delivered'
                          ? 'bg-success/10 dark:bg-success/20 text-success border-success/20 dark:border-success/40'
                          : order.delivery_status?.toLowerCase() === 'on_the_way' || order.delivery_status?.toLowerCase() === 'on the way' || order.delivery_status?.toLowerCase() === 'in transit'
                          ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/40'
                          : order.delivery_status?.toLowerCase() === 'cancel' || order.delivery_status?.toLowerCase() === 'cancelled'
                          ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/40'
                          : order.delivery_status?.toLowerCase() === 'confirmed' || order.delivery_status?.toLowerCase() === 'picked up'
                          ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/40'
                          : 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800/40'
                      }`}>{order.delivery_status}</span>
                    </td>
                    <td className="p-md">
                      <div className="flex flex-col gap-1 items-start">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          courier.provider === 'Pathao'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : courier.provider === 'Steadfast'
                            ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}>
                          {courier.provider}
                        </span>
                        <span className="text-[11px] font-semibold text-on-surface-variant">{courier.status}</span>
                      </div>
                    </td>
                    <td className="p-md">
                      <span className={`px-2 py-1 rounded-full text-[11px] font-bold uppercase tracking-tight border ${
                        order.payment_status?.toLowerCase() === 'paid'
                          ? 'bg-success/10 dark:bg-success/20 text-success border-success/20 dark:border-success/40'
                          : order.payment_status?.toLowerCase() === 'unpaid'
                          ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/40'
                          : 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800/40'
                      }`}>{order.payment_status || 'N/A'}</span>
                    </td>
                    <td className="p-md text-right space-x-1 whitespace-nowrap">
                      <Button variant="ghost" size="xs" iconOnly title="Manage Order & Courier" iconLeft="visibility" onClick={() => openOrderModal(order, 'courier')} />
                      <Button variant="ghost" size="xs" iconOnly title="Edit Items (order_details)" iconLeft="edit_note" onClick={() => openOrderModal(order, 'items')} />
                      <Button variant="ghost" size="xs" iconOnly title="Sync Courier Status" iconLeft="sync" onClick={() => handleRowSync(order)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="p-md bg-surface-container-low border-t border-outline-variant flex flex-wrap gap-sm justify-between items-center">
          <span className="text-sm text-on-surface-variant">
            Showing <span className="font-bold text-on-surface">{filteredOrders.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0} - {Math.min(currentPage * itemsPerPage, filteredOrders.length)}</span> of <span className="font-bold text-on-surface">{filteredOrders.length}</span> (Total {orders.length})
          </span>
          <div className="flex gap-xs">
            <Button variant="outline" size="xs" iconOnly onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1}>&lt;</Button>
            {(() => {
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
              return pages.map((page, index) => (
                <Button
                  key={index}
                  variant={page === currentPage ? 'primary' : 'outline'}
                  size="xs"
                  onClick={() => typeof page === 'number' && setCurrentPage(page)}
                  disabled={page === '...'}
                >
                  {page}
                </Button>
              ));
            })()}
            <Button variant="outline" size="xs" iconOnly onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0}>&gt;</Button>
          </div>
        </div>
      </section>

      {/* Unified Order Management Modal */}
      {previewOrder && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={handleClosePreview}></div>
          <div className="relative w-full max-w-4xl bg-surface rounded-2xl shadow-2xl border border-outline-variant overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-lg border-b border-outline-variant flex flex-wrap justify-between items-center gap-sm bg-surface-container-low">
              <div>
                <h3 className="font-headline-md text-headline-md font-bold">
                  Order Management: <span className="font-data-mono text-primary">{previewOrder.code}</span>
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Total: <span className="font-bold text-on-surface">{formatBDT(previewOrder.grand_total)}</span> • Order Status: <span className="uppercase font-semibold">{previewOrder.delivery_status}</span>
                </p>
              </div>
              <Button variant="ghost" size="sm" iconOnly iconLeft="close" onClick={handleClosePreview} />
            </div>

            <div className="flex border-b border-outline-variant bg-surface-container-low px-lg gap-sm overflow-x-auto">
              {[
                { key: 'courier', label: 'Courier, Status & Cancel', icon: 'local_shipping' },
                { key: 'items', label: 'Edit Items (Order Details)', icon: 'edit_note' },
                { key: 'expenses', label: 'Courier Cost & Margin', icon: 'receipt_long' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setModalTab(tab.key as any)}
                  className={`flex items-center gap-2 px-md py-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    modalTab === tab.key
                      ? 'border-primary text-primary'
                      : 'border-transparent text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]">{tab.icon}</span>
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-lg overflow-y-auto custom-scrollbar flex-1">
              {modalTab === 'courier' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
                  <div className="space-y-lg">
                    <div className="space-y-sm">
                      <h4 className="font-label-md text-primary uppercase text-xs font-bold">Customer Information</h4>
                      <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-xs">
                        {(() => {
                          const { name, phone, address } = parseShippingAddress(previewOrder);
                          return (
                            <>
                              <p className="font-bold text-on-surface">{name}</p>
                              <p className="text-sm font-data-mono text-primary">{phone}</p>
                              <p className="text-sm text-on-surface-variant pt-xs">{address}</p>
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="space-y-sm">
                      <h4 className="font-label-md text-primary uppercase text-xs font-bold">Order Status & Safe Cancellation</h4>
                      <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-md">
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-on-surface-variant">Current Status</span>
                          <span className="px-3 py-1 rounded-full bg-success/10 text-success border border-success/30 text-xs font-bold uppercase">
                            {previewOrder.delivery_status}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                          <span className="text-on-surface-variant">Payment Status</span>
                          <span className="font-bold uppercase">{previewOrder.payment_status}</span>
                        </div>

                        <div className="pt-sm border-t border-outline-variant/60 space-y-sm">
                          <label className="block text-xs font-semibold text-on-surface-variant">Update Order Status</label>
                          <div className="flex gap-2">
                            <select
                              value={manualOrderStatus}
                              onChange={(e) => setManualOrderStatus(e.target.value)}
                              className="flex-1 bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm"
                            >
                              <option value="pending">Pending</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="picked_up">Picked Up</option>
                              <option value="on_the_way">On The Way</option>
                              <option value="delivered">Delivered</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                            <Button variant="secondary" size="sm" isLoading={savingStatus} onClick={handleApplyStatusUpdate}>
                              Apply
                            </Button>
                          </div>

                          <label className="flex items-center gap-2 text-xs text-on-surface-variant pt-1">
                            <input
                              type="checkbox"
                              checked={restoreStockOnCancel}
                              onChange={(e) => setRestoreStockOnCancel(e.target.checked)}
                              className="rounded border-outline-variant text-primary"
                            />
                            Restore product quantity to <code className="text-primary">products</code> on cancel (keep order for monthly report)
                          </label>

                          <Button
                            variant="danger"
                            size="sm"
                            fullWidth
                            iconLeft="restore"
                            isLoading={cancellingOrder}
                            loadingText="Cancelling..."
                            onClick={handleCancelOrderRestoreStock}
                          >
                            Cancel Order & Restore Stock
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-md">
                    <div className="flex items-center justify-between">
                      <h4 className="font-label-md text-primary uppercase text-xs font-bold">Courier Integration</h4>
                      <div className="inline-flex bg-surface-container-low border border-outline-variant rounded-lg p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setSelectedCourierProvider('pathao')}
                          className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                            selectedCourierProvider === 'pathao' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                          }`}
                        >
                          Pathao
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedCourierProvider('steadfast')}
                          className={`px-3 py-1 rounded-md font-semibold transition-colors ${
                            selectedCourierProvider === 'steadfast' ? 'bg-blue-600 text-white' : 'text-on-surface-variant'
                          }`}
                        >
                          Steadfast
                        </button>
                      </div>
                    </div>

                    {selectedCourierProvider === 'pathao' ? (
                      <div className="space-y-md">
                        {!previewOrder.pathao_consignment_id && (
                          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-sm">
                            <label className="block text-xs font-semibold text-on-surface-variant">
                              Attach Existing Pathao Consignment ID
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                className="flex-1 min-w-0 bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm font-data-mono"
                                placeholder="e.g. DA12345678"
                                value={manualConsignmentId}
                                onChange={e => setManualConsignmentId(e.target.value)}
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={handleManualConsignment}
                                isLoading={savingManualConsignment}
                                loadingText="Saving..."
                                disabled={!manualConsignmentId}
                              >
                                Submit
                              </Button>
                            </div>
                          </div>
                        )}

                        {previewOrder.pathao_consignment_id && (
                          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-sm text-sm">
                            <div className="flex justify-between items-center">
                              <span className="text-on-surface-variant">Consignment ID</span>
                              <span className="font-data-mono font-bold text-primary">{previewOrder.pathao_consignment_id}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-on-surface-variant">Pathao Status</span>
                              <span className="px-2 py-0.5 rounded-full bg-surface-container-highest text-xs font-bold uppercase">
                                {previewOrder.pathao_status || 'N/A'}
                              </span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-on-surface-variant">Delivery Fee</span>
                              <span className="font-bold font-data-mono">{formatBDT(previewOrder.pathao_delivery_fee || 0)}</span>
                            </div>
                          </div>
                        )}

                        {syncError && (
                          <div className="bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 p-sm rounded-lg text-xs border border-red-200 dark:border-red-800/50">
                            <span className="font-bold">Sync Error:</span> {syncError}
                          </div>
                        )}

                        {livePathaoData && (
                          <div className="bg-green-50 dark:bg-emerald-950/40 p-md rounded-xl space-y-sm border border-green-200 dark:border-emerald-800/50 text-sm">
                            <div className="flex justify-between items-center">
                              <span className="text-green-800 dark:text-emerald-300 font-medium">Live Status</span>
                              <span className="px-2 py-0.5 rounded-full bg-success/20 text-success text-xs font-bold uppercase">
                                {livePathaoData.order_status}
                              </span>
                            </div>
                            {livePathaoData.payment_status && (
                              <div className="flex justify-between items-center">
                                <span className="text-green-800 dark:text-emerald-300 font-medium">Payment</span>
                                <span className="font-bold uppercase">{livePathaoData.payment_status}</span>
                              </div>
                            )}
                            {livePathaoData.delivery_fee !== undefined && (
                              <div className="flex justify-between items-center">
                                <span className="text-green-800 dark:text-emerald-300 font-medium">Fee</span>
                                <span className="font-bold font-data-mono">{formatBDT(livePathaoData.delivery_fee)}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-md text-sm">
                        <div className="flex justify-between items-center">
                          <span className="text-on-surface-variant">Steadfast Status</span>
                          <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 text-xs font-bold uppercase">
                            {previewOrder.steadfast_status || 'Not Synced'}
                          </span>
                        </div>
                        {previewOrder.steadfast_tracking_code && (
                          <div className="flex justify-between items-center">
                            <span className="text-on-surface-variant">Tracking Code</span>
                            <span className="font-data-mono font-bold text-primary">{previewOrder.steadfast_tracking_code}</span>
                          </div>
                        )}
                        <div className="space-y-xs">
                          <label className="block text-xs font-semibold text-on-surface-variant">
                            Steadfast Consignment / Tracking Code
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={steadfastConsignmentInput}
                              onChange={(e) => setSteadfastConsignmentInput(e.target.value)}
                              placeholder="Enter Steadfast ID / Tracking"
                              className="flex-1 bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm font-data-mono"
                            />
                            <Button variant="info" size="sm" isLoading={syncingSteadfast} onClick={handleSyncSteadfast}>
                              Sync Steadfast
                            </Button>
                          </div>
                        </div>
                        {syncError && (
                          <div className="bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 p-sm rounded-lg text-xs border border-red-200 dark:border-red-800/50">
                            <span className="font-bold">Steadfast Error:</span> {syncError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {modalTab === 'items' && (
                <div className="space-y-md">
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-sm">
                    <label className="block text-xs font-semibold text-on-surface-variant">
                      Add Product to Order (Live Catalog)
                    </label>
                    <input
                      type="text"
                      value={itemSearch}
                      onChange={(e) => setItemSearch(e.target.value)}
                      placeholder="Search product name, SKU, or barcode..."
                      className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm"
                    />
                    <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto custom-scrollbar pt-1">
                      {catalogProducts
                        .filter((p) => !itemSearch || p.name.toLowerCase().includes(itemSearch.toLowerCase()) || String(p.sku).toLowerCase().includes(itemSearch.toLowerCase()))
                        .slice(0, 10)
                        .map((prod) => (
                          <Button key={prod.id} variant="outline" size="xs" iconLeft="add" onClick={() => handleAddItemToOrder(prod)}>
                            {prod.name} ({formatBDT(prod.unit_price)})
                          </Button>
                        ))}
                    </div>
                  </div>

                  <div className="border border-outline-variant rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-theme-table-header border-b border-outline-variant">
                        <tr>
                          <th className="p-3 font-bold">Product</th>
                          <th className="p-3 font-bold">Variation</th>
                          <th className="p-3 font-bold">Unit Price</th>
                          <th className="p-3 font-bold">Quantity</th>
                          <th className="p-3 font-bold">Subtotal</th>
                          <th className="p-3 text-right font-bold">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-outline-variant">
                        {loadingItems ? (
                          <tr><td colSpan={6} className="p-6 text-center text-on-surface-variant">Loading order items...</td></tr>
                        ) : editableItems.map((item) => (
                          <tr key={item.id}>
                            <td className="p-3 font-semibold">{item.name}</td>
                            <td className="p-3">
                              <select
                                value={item.variation}
                                onChange={(e) =>
                                  setEditableItems((prev) =>
                                    prev.map((x) => (x.id === item.id ? { ...x, variation: e.target.value } : x))
                                  )
                                }
                                className="bg-surface border border-outline-variant rounded px-2 py-1 text-xs"
                              >
                                {item.available_variations.map((v) => (
                                  <option key={v} value={v}>{v}</option>
                                ))}
                              </select>
                            </td>
                            <td className="p-3 font-data-mono">{formatBDT(item.price)}</td>
                            <td className="p-3">
                              <div className="inline-flex items-center border border-outline-variant rounded-lg overflow-hidden">
                                <button type="button" onClick={() => handleItemQtyChange(item.id, -1)} className="px-2.5 py-1 hover:bg-surface-container-high">-</button>
                                <span className="px-3 py-1 font-data-mono font-bold">{item.quantity}</span>
                                <button type="button" onClick={() => handleItemQtyChange(item.id, 1)} className="px-2.5 py-1 hover:bg-surface-container-high">+</button>
                              </div>
                            </td>
                            <td className="p-3 font-data-mono font-bold text-primary">
                              {formatBDT(item.price * item.quantity)}
                            </td>
                            <td className="p-3 text-right">
                              <Button variant="ghost" size="xs" iconOnly iconLeft="delete" onClick={() => handleRemoveItem(item.id)} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-md bg-surface-container-low p-md rounded-xl border border-outline-variant">
                    <div className="text-xs text-on-surface-variant">
                      Updates <code className="text-primary">order_details</code>, recalculates <code className="text-primary">orders.grand_total</code>, and adjusts <code className="text-primary">products.current_stock</code>.
                    </div>
                    <div className="flex items-center gap-md">
                      <div className="text-right">
                        <p className="text-xs text-on-surface-variant">New Items Subtotal</p>
                        <p className="text-lg font-bold font-data-mono text-primary">{formatBDT(editedSubtotal)}</p>
                      </div>
                      <Button variant="primary" size="sm" iconLeft="save" isLoading={savingItems} loadingText="Saving..." onClick={handleSaveEditedItems}>
                        Save Items & Stock
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {modalTab === 'expenses' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-lg">
                  <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-md">
                    <h4 className="font-bold text-sm text-primary uppercase">Order Courier & Packaging Expenses (SQLite)</h4>
                    <div className="grid grid-cols-2 gap-md text-sm">
                      <div>
                        <label className="block text-xs text-on-surface-variant mb-1">Courier Delivery Fee (৳)</label>
                        <input type="number" value={courierFeeInput} onChange={(e) => setCourierFeeInput(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                      </div>
                      <div>
                        <label className="block text-xs text-on-surface-variant mb-1">Packaging Cost (৳)</label>
                        <input type="number" value={packagingCostInput} onChange={(e) => setPackagingCostInput(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                      </div>
                      <div>
                        <label className="block text-xs text-on-surface-variant mb-1">Return / COD Penalty (৳)</label>
                        <input type="number" value={returnFeeInput} onChange={(e) => setReturnFeeInput(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                      </div>
                      <div>
                        <label className="block text-xs text-on-surface-variant mb-1">Other Cost (৳)</label>
                        <input type="number" value={otherCostInput} onChange={(e) => setOtherCostInput(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                      </div>
                    </div>
                    <Button variant="primary" size="sm" iconLeft="save" isLoading={savingExpense} loadingText="Saving..." onClick={handleSaveOrderExpenses}>
                      Save Expense to SQLite
                    </Button>
                  </div>

                  <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md space-y-md">
                    <h4 className="font-bold text-sm text-primary uppercase">Order Net Margin Summary</h4>
                    <div className="space-y-sm text-sm">
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Order Grand Total</span>
                        <span className="font-data-mono font-bold">{formatBDT(previewOrder.grand_total)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-on-surface-variant">Total Courier & Packaging Cost</span>
                        <span className="font-data-mono font-bold text-error">- {formatBDT(totalOrderExpenses)}</span>
                      </div>
                      <div className="pt-sm border-t border-outline-variant flex justify-between text-base">
                        <span className="font-bold">Net Before Product Cost</span>
                        <span className="font-data-mono font-bold text-primary">
                          {formatBDT((Number(previewOrder.grand_total) || 0) - totalOrderExpenses)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="p-md md:p-lg bg-surface-container-low border-t border-outline-variant flex flex-wrap justify-end gap-sm">
              <Button variant="secondary" size="md" onClick={handleClosePreview}>Close</Button>
              {modalTab === 'courier' && previewOrder.delivery_status === 'pending' && (
                (selectedCourierProvider === 'pathao' && !previewOrder.pathao_consignment_id) ||
                (selectedCourierProvider === 'steadfast' && !previewOrder.steadfast_consignment_id)
              ) && (
                <Button
                  variant="primary"
                  size="md"
                  iconLeft="local_shipping"
                  onClick={handleSendToCourier}
                  isLoading={sendingToCourier}
                  loadingText="Sending..."
                >
                  Send To {selectedCourierProvider === 'steadfast' ? 'Steadfast' : 'Pathao'}
                </Button>
              )}
              {modalTab === 'courier' && selectedCourierProvider === 'pathao' && (
                livePathaoData ? (
                  <Button variant="primary" size="md" iconLeft="check" onClick={handleUpdatePathao} isLoading={updatingPathao} loadingText="Updating...">
                    Update Pathao Status
                  </Button>
                ) : (
                  previewOrder.pathao_consignment_id && (
                    <Button variant="primary" size="md" iconLeft="sync" onClick={handleSyncPathao} isLoading={syncingPathao} loadingText="Syncing...">
                      Sync Pathao Status
                    </Button>
                  )
                )
              )}
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-[110] bg-surface border border-success/40 text-on-surface p-md rounded-xl shadow-lg flex items-center gap-md animate-in fade-in slide-in-from-bottom-5 duration-300 max-w-md">
          <div className="w-8 h-8 rounded-full bg-success/20 text-success flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[20px]">check_circle</span>
          </div>
          <div>
            <p className="font-headline-md text-sm font-bold text-on-surface">Action Complete</p>
            <p className="text-xs text-on-surface-variant">{toastMessage}</p>
          </div>
        </div>
      )}
    </div>
  );
}
