import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Avatar, Badge, Card, EmptyState, Field, Modal, PageHeader, SearchInput, StatCard, TableSkeleton, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';

interface SupplierRecord {
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  market: string;
  note: string;
  purchase_count: number;
  cancelled_count?: number;
  total_qty: number;
  total_spent: number;
  active_bill_total?: number;
  total_paid?: number;
  total_refunded?: number;
  net_paid?: number;
  balance_due?: number;
  last_purchase_date: string;
}

interface SupplierLedgerPurchase {
  id: number;
  po_id?: number | null;
  order_code?: string;
  purchase_date: string;
  product_name: string;
  variation?: string;
  qty: number;
  ordered_qty?: number;
  status: string;
  order_status?: string;
  supplier_bill: number;
  paid_total: number;
  refunded_total: number;
  due_amount: number;
  refund_due: number;
}

interface SupplierLedgerPayment {
  id: number;
  purchase_id?: number | null;
  order_code?: string;
  entry_type: string;
  amount: number;
  payment_method: string;
  payment_date: string;
  note?: string;
}

interface SupplierLedgerData {
  supplier: SupplierRecord;
  summary: {
    active_bill_total: number;
    active_landed_total: number;
    total_paid: number;
    total_refunded: number;
    net_paid: number;
    balance_due: number;
  };
  purchases: SupplierLedgerPurchase[];
  payments: SupplierLedgerPayment[];
}

function money2(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  return `৳${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function Suppliers() {
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierRecord | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [market, setMarket] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  // Supplier Ledger & Payments Modal
  const [ledgerSupplier, setLedgerSupplier] = useState<SupplierRecord | null>(null);
  const [ledgerData, setLedgerData] = useState<SupplierLedgerData | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [supPayType, setSupPayType] = useState<'payment' | 'refund'>('payment');
  const [checkedBatchIds, setCheckedBatchIds] = useState<number[]>([]);
  const [batchAllocAmounts, setBatchAllocAmounts] = useState<Record<number, string>>({});
  const [supPayAmt, setSupPayAmt] = useState('');
  const [supPayMethod, setSupPayMethod] = useState('cash');
  const [supPayDate, setSupPayDate] = useState(() => getLocalDateString());
  const [supPayNote, setSupPayNote] = useState('');
  const [savingLedgerPay, setSavingLedgerPay] = useState(false);

  const { toast, confirm } = useFeedback();

  const initCheckedBatchesFromLedger = (data: SupplierLedgerData, mode: 'payment' | 'refund') => {
    const elig = (data.purchases || []).filter((p) =>
      mode === 'refund'
        ? Number(p.refund_due || 0) > 0
        : String(p.status || 'active') !== 'cancelled' && Number(p.due_amount || 0) > 0
    );
    const ids = elig.map((p) => p.id);
    const map: Record<number, string> = {};
    for (const p of elig) {
      map[p.id] = String(mode === 'refund' ? p.refund_due : p.due_amount);
    }
    setCheckedBatchIds(ids);
    setBatchAllocAmounts(map);
  };

  const fetchSupplierLedger = async (supId: number) => {
    setLoadingLedger(true);
    try {
      const res = await fetch(`/api/suppliers/${supId}/ledger`);
      const data = await res.json();
      if (res.ok && data?.success) {
        setLedgerData(data);
        const bal = Number(data?.summary?.balance_due || 0);
        const nextMode: 'payment' | 'refund' = bal < 0 ? 'refund' : 'payment';
        setSupPayType(nextMode);
        initCheckedBatchesFromLedger(data, nextMode);
      }
    } catch {
      toast('Failed to load supplier ledger.');
    } finally {
      setLoadingLedger(false);
    }
  };

  const openLedgerModal = (s: SupplierRecord) => {
    setLedgerSupplier(s);
    setLedgerData(null);
    setCheckedBatchIds([]);
    setBatchAllocAmounts({});
    setSupPayAmt(Number(s.balance_due || 0) > 0 ? String(s.balance_due) : Number(s.balance_due || 0) < 0 ? String(Math.abs(Number(s.balance_due || 0))) : '');
    setSupPayMethod('cash');
    setSupPayDate(getLocalDateString());
    setSupPayNote('');
    fetchSupplierLedger(s.id);
  };

  const toggleCheckedBatch = (p: SupplierLedgerPurchase) => {
    setCheckedBatchIds((prev) => {
      const exists = prev.includes(p.id);
      if (exists) return prev.filter((id) => id !== p.id);
      const def = supPayType === 'refund' ? Number(p.refund_due || 0) : Number(p.due_amount || 0);
      setBatchAllocAmounts((old) => ({
        ...old,
        [p.id]: old[p.id] ?? (def > 0 ? String(def) : ''),
      }));
      return [...prev, p.id];
    });
  };

  const checkedAllocTotal =
    Math.round(
      checkedBatchIds.reduce((s, id) => s + Math.max(0, Number(batchAllocAmounts[id]) || 0), 0) * 100
    ) / 100;

  const handleRecordSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerSupplier) return;

    const useBatch = checkedBatchIds.length > 0;
    const allocations = checkedBatchIds
      .map((id) => ({ purchase_id: id, amount: Math.round((Number(batchAllocAmounts[id]) || 0) * 100) / 100 }))
      .filter((a) => a.amount > 0);

    if (useBatch && allocations.length === 0) {
      toast('Enter an amount > 0 for the check-marked products.');
      return;
    }

    const generalAmt = Number(supPayAmt);
    if (!useBatch && (!Number.isFinite(generalAmt) || generalAmt <= 0)) {
      toast('Either check-mark products above or enter a general payment amount > 0.');
      return;
    }

    setSavingLedgerPay(true);
    try {
      const url = useBatch
        ? `/api/suppliers/${ledgerSupplier.id}/payments/batch`
        : `/api/suppliers/${ledgerSupplier.id}/payments`;
      const payload = useBatch
        ? {
            entry_type: supPayType,
            payment_method: supPayMethod,
            payment_date: supPayDate,
            note: supPayNote.trim(),
            allocations,
          }
        : {
            entry_type: supPayType,
            purchase_id: null,
            amount: generalAmt,
            payment_method: supPayMethod,
            payment_date: supPayDate,
            note: supPayNote.trim(),
          };

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save transaction');

      setSupPayAmt('');
      setSupPayNote('');
      await Promise.all([loadSuppliers(), fetchSupplierLedger(ledgerSupplier.id)]);
      toast(
        supPayType === 'refund'
          ? useBatch
            ? `Refund recorded for ${allocations.length} product(s).`
            : 'Supplier refund recorded.'
          : useBatch
            ? `Payment updated for ${allocations.length} product(s).`
            : 'Supplier payment recorded.'
      );
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingLedgerPay(false);
    }
  };

  const handleDeleteLedgerPayment = async (paymentId: number) => {
    if (!ledgerSupplier) return;
    const ok = await confirm({
      title: 'Delete this payment/refund entry?',
      description: 'Supplier balance will recalculate immediately.',
      confirmLabel: 'Delete entry',
      destructive: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/suppliers/payments/${paymentId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete entry');
      await Promise.all([loadSuppliers(), fetchSupplierLedger(ledgerSupplier.id)]);
      toast('Transaction deleted.');
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    }
  };

  const loadSuppliers = () => {
    fetch('/api/suppliers')
      .then((r) => r.json())
      .then((d) => {
        setSuppliers(d.suppliers || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadSuppliers();
  }, []);

  const openAddModal = () => {
    setEditingSupplier(null);
    setName('');
    setPhone('');
    setEmail('');
    setMarket('');
    setAddress('');
    setNote('');
    setShowModal(true);
  };

  const openEditModal = (s: SupplierRecord) => {
    setEditingSupplier(s);
    setName(s.name || '');
    setPhone(s.phone || '');
    setEmail(s.email || '');
    setMarket(s.market || '');
    setAddress(s.address || '');
    setNote(s.note || '');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast('Supplier name is required.');
      return;
    }

    setSaving(true);
    try {
      const url = editingSupplier ? `/api/suppliers/${editingSupplier.id}` : '/api/suppliers';
      const method = editingSupplier ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          market: market.trim(),
          address: address.trim(),
          note: note.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save supplier');

      setShowModal(false);
      loadSuppliers();
      toast(editingSupplier ? 'Supplier updated.' : 'Supplier added.');
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (s: SupplierRecord) => {
    const ok = await confirm({
      title: `Delete supplier "${s.name}"?`,
      description: 'The supplier profile will be removed. Existing purchase logs remain untouched.',
      confirmLabel: 'Delete supplier',
      destructive: true,
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/suppliers/${s.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete supplier');
      loadSuppliers();
      toast('Supplier deleted.');
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    }
  };

  const filtered = suppliers.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.name).toLowerCase().includes(q) ||
      String(s.phone).toLowerCase().includes(q) ||
      String(s.market).toLowerCase().includes(q) ||
      String(s.address).toLowerCase().includes(q)
    );
  });

  const totalBillAll = suppliers.reduce((sum, s) => sum + (Number(s.active_bill_total) || 0), 0);
  const totalNetPaidAll = suppliers.reduce((sum, s) => sum + (Number(s.net_paid) || 0), 0);
  const totalBalanceDue = suppliers.reduce((sum, s) => sum + Math.max(0, Number(s.balance_due) || 0), 0);
  const totalRefundDue = suppliers.reduce((sum, s) => sum + Math.max(0, -(Number(s.balance_due) || 0)), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Suppliers"
        description="Manage wholesale markets, supplier bills, partial payments, purchase refunds, and balances."
        actions={
          <Button variant="primary" size="sm" iconLeft="add" onClick={openAddModal}>
            Add supplier
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total suppliers" icon="store" tone="primary" emphasis loading={loading} value={suppliers.length.toLocaleString()} />
        <StatCard label="Active supplier bills" icon="receipt_long" tone="accent" loading={loading} value={formatBDT(totalBillAll)} />
        <StatCard label="Net paid to suppliers" icon="payments" tone="success" loading={loading} value={formatBDT(totalNetPaidAll)} />
        <StatCard
          label={totalRefundDue > 0 && totalBalanceDue <= 0 ? 'Refund due from suppliers' : 'Supplier due balance'}
          icon="account_balance_wallet"
          tone={totalRefundDue > 0 && totalBalanceDue <= 0 ? 'info' : totalBalanceDue > 0 ? 'warning' : 'success'}
          loading={loading}
          value={totalRefundDue > 0 && totalBalanceDue <= 0 ? formatBDT(totalRefundDue) : formatBDT(totalBalanceDue)}
          hint={totalRefundDue > 0 && totalBalanceDue > 0 ? `Refund due: ${formatBDT(totalRefundDue)}` : undefined}
        />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-outline-variant p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search supplier by name, phone, market, or address"
            ariaLabel="Search suppliers"
            size="sm"
            className="sm:w-80"
          />
          <p className="text-xs text-on-surface-variant tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'supplier' : 'suppliers'}
          </p>
        </div>

        {/* Desktop table */}
        <div className="custom-scrollbar hidden overflow-x-auto md:block">
          <table className="ui-table min-w-[980px]">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Phone</th>
                <th>Market / Address</th>
                <th className="num">Batches</th>
                <th className="num">Supplier Bill</th>
                <th className="num">Net Paid</th>
                <th className="num">Balance</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton rows={6} cols={8} />
              ) : (
                filtered.map((s) => {
                  const bill = Number(s.active_bill_total || 0);
                  const netPaid = Number(s.net_paid || 0);
                  const bal = Number(s.balance_due || 0);
                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Avatar name={s.name} size={32} />
                          <div className="min-w-0">
                            <p className="font-semibold text-on-surface">{s.name}</p>
                            {s.email && <p className="text-xs text-on-surface-muted">{s.email}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="tabular-nums">
                        {s.phone ? (
                          <a href={`tel:${s.phone}`} className="text-primary hover:underline">
                            {s.phone}
                          </a>
                        ) : (
                          <span className="text-on-surface-muted">—</span>
                        )}
                      </td>
                      <td className="max-w-[230px]">
                        {s.market && <Badge tone="neutral">{s.market}</Badge>}
                        {s.address ? (
                          <p className="mt-0.5 truncate text-xs text-on-surface-variant">{s.address}</p>
                        ) : !s.market ? (
                          <span className="text-on-surface-muted">—</span>
                        ) : null}
                      </td>
                      <td className="num whitespace-nowrap">
                        <span>{s.purchase_count}× ({s.total_qty} pcs)</span>
                        {Number(s.cancelled_count || 0) > 0 && (
                          <span className="block text-[10.5px] text-error">{s.cancelled_count} cancelled</span>
                        )}
                      </td>
                      <td className="num font-semibold">{formatBDT(bill)}</td>
                      <td className="num font-semibold text-success">{formatBDT(netPaid)}</td>
                      <td className="num whitespace-nowrap">
                        {bal > 0 ? (
                          <Badge tone="warning">Due {formatBDT(bal)}</Badge>
                        ) : bal < 0 ? (
                          <Badge tone="info">Refund Due {formatBDT(Math.abs(bal))}</Badge>
                        ) : bill > 0 || netPaid > 0 ? (
                          <Badge tone="success">Settled</Badge>
                        ) : (
                          <span className="text-on-surface-muted">—</span>
                        )}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button variant="outline" size="xs" iconLeft="payments" onClick={() => openLedgerModal(s)}>
                            Pay / Ledger
                          </Button>
                          <Button variant="ghost" size="sm" iconOnly iconLeft="edit_note" title="Edit supplier" onClick={() => openEditModal(s)} />
                          <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title="Delete supplier" onClick={() => handleDelete(s)} className="hover:!text-error" />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile list */}
        <ul className="divide-y divide-outline-variant md:hidden">
          {filtered.map((s) => (
            <li key={s.id} className="space-y-2 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={s.name} size={32} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-on-surface">{s.name}</p>
                    <p className="text-xs tabular-nums text-on-surface-variant">{s.phone || 'No phone'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="xs" iconLeft="payments" onClick={() => openLedgerModal(s)}>
                    Pay
                  </Button>
                  <Button variant="ghost" size="sm" iconOnly iconLeft="edit_note" title="Edit supplier" onClick={() => openEditModal(s)} />
                  <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title="Delete supplier" onClick={() => handleDelete(s)} className="hover:!text-error" />
                </div>
              </div>
              {(s.market || s.address) && (
                <p className="text-xs text-on-surface-variant">
                  {[s.market, s.address].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="flex items-center justify-between text-xs text-on-surface-variant tabular-nums">
                <span>{s.purchase_count} batches · Bill {formatBDT(s.active_bill_total || 0)}</span>
                <span
                  className={cx(
                    'font-semibold',
                    Number(s.balance_due || 0) > 0
                      ? 'text-warning'
                      : Number(s.balance_due || 0) < 0
                        ? 'text-info'
                        : 'text-success'
                  )}
                >
                  {Number(s.balance_due || 0) > 0
                    ? `Due ${formatBDT(s.balance_due || 0)}`
                    : Number(s.balance_due || 0) < 0
                      ? `Refund ${formatBDT(Math.abs(Number(s.balance_due || 0)))}`
                      : `Paid ${formatBDT(s.net_paid || 0)}`}
                </span>
              </div>
            </li>
          ))}
        </ul>

        {!loading && filtered.length === 0 && (
          <EmptyState
            icon="store"
            title={suppliers.length === 0 ? 'No suppliers added yet' : 'No suppliers match your search'}
            description={suppliers.length === 0 ? 'Add wholesale suppliers and markets to select them quickly during product purchases.' : 'Try a different name, phone, or market.'}
            action={
              suppliers.length === 0 ? (
                <Button variant="primary" size="sm" iconLeft="add" onClick={openAddModal}>
                  Add supplier
                </Button>
              ) : undefined
            }
          />
        )}
      </Card>

      <Modal
        open={showModal}
        onClose={() => !saving && setShowModal(false)}
        as="form"
        onSubmit={handleSave}
        size="md"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="store" size={18} className="text-primary" />
            <span>{editingSupplier ? 'Edit supplier' : 'Add supplier'}</span>
          </span>
        }
        description="Supplier details can be picked directly on the Product purchase page."
        footer={
          <>
            <Button variant="outline" onClick={() => setShowModal(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={saving} loadingText="Saving…">
              {editingSupplier ? 'Save changes' : 'Save supplier'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Supplier name" htmlFor="sup-name" required>
            <input
              id="sup-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Islampur Wholesale"
              className="ui-input"
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="sup-phone">
              <input
                id="sup-phone"
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="ui-input tabular-nums"
              />
            </Field>
            <Field label="Email" htmlFor="sup-email">
              <input
                id="sup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="supplier@example.com"
                className="ui-input"
              />
            </Field>
          </div>
          <Field label="Market / Area" htmlFor="sup-market">
            <input
              id="sup-market"
              type="text"
              value={market}
              onChange={(e) => setMarket(e.target.value)}
              placeholder="e.g. Chawkbazar / Islampur"
              className="ui-input"
            />
          </Field>
          <Field label="Address" htmlFor="sup-address">
            <input
              id="sup-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Shop no, road, city"
              className="ui-input"
            />
          </Field>
          <Field label="Note" htmlFor="sup-note">
            <input
              id="sup-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Payment terms or products supplied"
              className="ui-input"
            />
          </Field>
        </div>
      </Modal>

      {/* Supplier Payments & Purchase Ledger Modal */}
      <Modal
        open={Boolean(ledgerSupplier)}
        onClose={() => !savingLedgerPay && setLedgerSupplier(null)}
        size="xl"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="payments" size={18} className="text-primary" />
            <span>Supplier Payments & Ledger — {ledgerSupplier?.name}</span>
          </span>
        }
        description={
          ledgerSupplier
            ? [ledgerSupplier.market, ledgerSupplier.phone].filter(Boolean).join(' · ') || 'Supplier payment history, refunds & purchase bills'
            : undefined
        }
        footer={
          <Button variant="outline" onClick={() => setLedgerSupplier(null)} disabled={savingLedgerPay}>
            Close
          </Button>
        }
      >
        {loadingLedger && !ledgerData ? (
          <div className="py-8 text-center text-xs text-on-surface-muted">Loading supplier ledger…</div>
        ) : ledgerData ? (
          <div className="space-y-5">
            {/* Summary Strip */}
            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs sm:grid-cols-4">
              <div>
                <span className="block text-on-surface-muted">Active Bills</span>
                <span className="font-bold tabular-nums text-on-surface">{money2(ledgerData.summary.active_bill_total)}</span>
              </div>
              <div>
                <span className="block text-on-surface-muted">Total Paid</span>
                <span className="font-bold tabular-nums text-success">{money2(ledgerData.summary.total_paid)}</span>
              </div>
              <div>
                <span className="block text-on-surface-muted">Refunds Received</span>
                <span className="font-bold tabular-nums text-info">{money2(ledgerData.summary.total_refunded)}</span>
              </div>
              <div>
                <span className="block text-on-surface-muted">
                  {ledgerData.summary.balance_due < 0 ? 'Refund Due from Supplier' : 'Balance Due'}
                </span>
                <span
                  className={cx(
                    'font-bold tabular-nums',
                    ledgerData.summary.balance_due > 0
                      ? 'text-warning'
                      : ledgerData.summary.balance_due < 0
                        ? 'text-info'
                        : 'text-success'
                  )}
                >
                  {ledgerData.summary.balance_due < 0
                    ? money2(Math.abs(ledgerData.summary.balance_due))
                    : money2(ledgerData.summary.balance_due)}
                </span>
              </div>
            </div>

            {/* Record Supplier Payment / Refund Form (Product Check-mark Selection) */}
            <form onSubmit={handleRecordSupplierPayment} className="space-y-3 rounded-xl border border-outline-variant p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-outline-variant bg-surface-container-low p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setSupPayType('payment');
                      initCheckedBatchesFromLedger(ledgerData, 'payment');
                    }}
                    className={cx(
                      'rounded-md px-3 py-1.5 font-semibold transition-colors',
                      supPayType === 'payment' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
                    )}
                  >
                    Pay Supplier
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSupPayType('refund');
                      initCheckedBatchesFromLedger(ledgerData, 'refund');
                    }}
                    className={cx(
                      'rounded-md px-3 py-1.5 font-semibold transition-colors',
                      supPayType === 'refund' ? 'bg-info text-white' : 'text-on-surface-variant hover:text-on-surface'
                    )}
                  >
                    Receive Refund
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => initCheckedBatchesFromLedger(ledgerData, supPayType)}
                  >
                    {supPayType === 'refund' ? 'Check All Refundable' : 'Check All Due'}
                  </Button>
                  {checkedBatchIds.length > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setCheckedBatchIds([]);
                        setBatchAllocAmounts({});
                      }}
                    >
                      Clear (General Payment)
                    </Button>
                  )}
                  <Badge tone="primary">
                    {checkedBatchIds.length > 0
                      ? `${checkedBatchIds.length} checked · ${formatBDT(checkedAllocTotal)}`
                      : 'General / Advance Mode'}
                  </Badge>
                </div>
              </div>

              {ledgerData.purchases.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-outline-variant">
                  <table className="ui-table text-xs">
                    <thead>
                      <tr>
                        <th className="w-9">Pick</th>
                        <th>PO / ID</th>
                        <th>Product</th>
                        <th>Status</th>
                        <th className="num">Bill</th>
                        <th className="num">Paid</th>
                        <th className="num">{supPayType === 'refund' ? 'Refund Due' : 'Due'}</th>
                        <th className="num w-28">Amount (৳)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerData.purchases.map((p) => {
                        const checked = checkedBatchIds.includes(p.id);
                        const dueOrRefund = supPayType === 'refund' ? p.refund_due : p.due_amount;
                        return (
                          <tr key={p.id} className={cx(checked && 'bg-primary-soft/25')}>
                            <td>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleCheckedBatch(p)}
                                className="h-4 w-4 accent-primary"
                              />
                            </td>
                            <td className="ui-kbd-id font-semibold text-primary whitespace-nowrap">
                              {p.order_code || `#${p.id}`}
                            </td>
                            <td className="max-w-[180px] truncate font-medium" title={p.product_name}>
                              {p.product_name}
                            </td>
                            <td>
                              <Badge
                                tone={
                                  p.status === 'cancelled'
                                    ? 'error'
                                    : p.order_status === 'ordered'
                                      ? 'warning'
                                      : 'success'
                                }
                              >
                                {p.status === 'cancelled' ? 'Cancelled' : p.order_status || 'received'}
                              </Badge>
                            </td>
                            <td className="num">{p.status === 'cancelled' ? '৳0.00' : money2(p.supplier_bill)}</td>
                            <td className="num">{money2(p.paid_total)}</td>
                            <td className="num font-semibold">{money2(dueOrRefund)}</td>
                            <td className="num">
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                disabled={!checked}
                                value={checked ? batchAllocAmounts[p.id] ?? '' : ''}
                                onChange={(e) =>
                                  setBatchAllocAmounts((prev) => ({ ...prev, [p.id]: e.target.value }))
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
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {checkedBatchIds.length === 0 ? (
                  <Field label="General / Advance Amount (৳)" htmlFor="sup-pay-amt">
                    <input
                      id="sup-pay-amt"
                      type="number"
                      step="0.01"
                      min={0.01}
                      placeholder="0.00"
                      value={supPayAmt}
                      onChange={(e) => setSupPayAmt(e.target.value)}
                      className="ui-input ui-input-sm tabular-nums"
                    />
                  </Field>
                ) : (
                  <div className="flex flex-col justify-center rounded-lg border border-outline-variant bg-surface-container-low px-3 py-1.5 text-xs">
                    <span className="text-on-surface-muted">Checked Total</span>
                    <span className="font-bold tabular-nums text-primary">{money2(checkedAllocTotal)}</span>
                  </div>
                )}
                <Field label="Method" htmlFor="sup-pay-method">
                  <select
                    id="sup-pay-method"
                    value={supPayMethod}
                    onChange={(e) => setSupPayMethod(e.target.value)}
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
                <Field label="Date" htmlFor="sup-pay-date">
                  <input
                    id="sup-pay-date"
                    type="date"
                    value={supPayDate}
                    onChange={(e) => setSupPayDate(e.target.value)}
                    className="ui-input ui-input-sm tabular-nums"
                  />
                </Field>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <Field label="Note / Reference" htmlFor="sup-pay-note" className="flex-1">
                  <input
                    id="sup-pay-note"
                    type="text"
                    value={supPayNote}
                    onChange={(e) => setSupPayNote(e.target.value)}
                    placeholder="Payment / refund note"
                    className="ui-input ui-input-sm"
                  />
                </Field>
                <Button
                  type="submit"
                  size="sm"
                  variant={supPayType === 'refund' ? 'primary' : 'success'}
                  isLoading={savingLedgerPay}
                >
                  {supPayType === 'refund'
                    ? checkedBatchIds.length > 0
                      ? `Record Refund (${formatBDT(checkedAllocTotal)})`
                      : 'Record Refund'
                    : checkedBatchIds.length > 0
                      ? `Record Payment (${formatBDT(checkedAllocTotal)})`
                      : 'Record Payment'}
                </Button>
              </div>
            </form>

            {/* Transactions Table */}
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                Payments & refunds ledger ({ledgerData.payments.length})
              </p>
              {ledgerData.payments.length === 0 ? (
                <div className="rounded-xl border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-muted">
                  No payments or refunds recorded for this supplier yet.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-outline-variant">
                  <table className="ui-table text-xs">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Batch</th>
                        <th>Method</th>
                        <th>Note</th>
                        <th className="num">Amount</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerData.payments.map((pm) => {
                        const isRefund = String(pm.entry_type || 'payment').toLowerCase() === 'refund';
                        return (
                          <tr key={pm.id}>
                            <td className="tabular-nums text-on-surface-variant">{pm.payment_date}</td>
                            <td>
                              <Badge tone={isRefund ? 'info' : 'success'}>
                                {isRefund ? 'Refund' : 'Paid'}
                              </Badge>
                            </td>
                            <td className="ui-kbd-id text-primary">{pm.order_code || (pm.purchase_id ? `#${pm.purchase_id}` : 'General')}</td>
                            <td className="uppercase text-on-surface-variant">{pm.payment_method || 'cash'}</td>
                            <td className="text-on-surface-variant">{pm.note || '—'}</td>
                            <td className={cx('num font-semibold', isRefund ? 'text-info' : 'text-success')}>
                              {isRefund ? '+' : ''}{money2(pm.amount)}
                            </td>
                            <td className="text-right">
                              <Button
                                variant="ghost"
                                size="xs"
                                iconOnly
                                iconLeft="delete"
                                title="Delete entry"
                                onClick={() => handleDeleteLedgerPayment(pm.id)}
                                className="hover:!text-error"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Purchase Batches Summary for Supplier */}
            {ledgerData.purchases.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  Purchase batches ({ledgerData.purchases.length})
                </p>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-outline-variant">
                  <table className="ui-table text-xs">
                    <thead>
                      <tr>
                        <th>Order ID</th>
                        <th>Date</th>
                        <th>Product</th>
                        <th className="num">Qty</th>
                        <th className="num">Bill</th>
                        <th className="num">Paid</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerData.purchases.map((p) => (
                        <tr key={p.id}>
                          <td className="ui-kbd-id font-semibold text-primary">{p.order_code || `#${p.id}`}</td>
                          <td className="tabular-nums text-on-surface-variant">{p.purchase_date}</td>
                          <td className="max-w-[200px] truncate">{p.product_name}</td>
                          <td className="num">{p.qty} pcs</td>
                          <td className="num">{p.status === 'cancelled' ? '৳0.00' : money2(p.supplier_bill)}</td>
                          <td className="num">{money2(p.paid_total)}</td>
                          <td>
                            {p.refund_due > 0 ? (
                              <Badge tone="info">Refund Due {formatBDT(p.refund_due)}</Badge>
                            ) : p.status === 'cancelled' ? (
                              <Badge tone="error">Cancelled</Badge>
                            ) : p.due_amount > 0 ? (
                              <Badge tone="warning">Due {formatBDT(p.due_amount)}</Badge>
                            ) : (
                              <Badge tone="success">Settled</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
