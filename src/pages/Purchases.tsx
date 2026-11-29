import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import {
  Card, EmptyState, Field, Modal, PageHeader, ProductThumb, SearchInput, StatCard, TableSkeleton, Tabs,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField } from '../components/ui/inputs.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';

interface PurchaseEntry {
  id: number;
  purchase_date: string;
  product_id: number;
  product_name: string;
  variation: string;
  supplier: string;
  qty: number;
  unit_cost: number;
  total_cost: number;
  note: string;
  thumbnail_url?: string | null;
}

interface ProductSummaryRow {
  product_id: number;
  name: string;
  count: number;
  totalQty: number;
  totalCost: number;
  lastDate: string;
  lastCost: number;
  thumbnail_url?: string | null;
}

export default function Purchases() {
  const [purchases, setPurchases] = useState<PurchaseEntry[]>([]);
  const [summary, setSummary] = useState<ProductSummaryRow[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'history' | 'summary'>('history');
  const [showModal, setShowModal] = useState(false);
  const [search, setSearch] = useState('');

  // Form State
  const [selectedProductId, setSelectedProductId] = useState<number>(0);
  const [variation, setVariation] = useState('');
  const [supplier, setSupplier] = useState('');
  const [qty, setQty] = useState('10');
  const [unitCost, setUnitCost] = useState('0');
  const [purchaseDate, setPurchaseDate] = useState(() => getLocalDateString());
  const [syncMysqlStock, setSyncMysqlStock] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const { toast, confirm } = useFeedback();
  const showToast = (msg: string) => toast(msg);

  const loadPurchases = () => {
    fetch('/api/purchases')
      .then((r) => r.json())
      .then((d) => {
        setPurchases(d.purchases || []);
        setSummary(d.summary || []);
        const cats = d.catalog_products || [];
        setCatalogProducts(cats);
        if (cats.length > 0 && selectedProductId === 0) {
          setSelectedProductId(cats[0].id);
          setUnitCost(String(cats[0].purchase_price || 0));
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadPurchases();
  }, []);

  const totalSpend = purchases.reduce((sum, p) => sum + (Number(p.total_cost) || 0), 0);
  const totalUnitsBought = purchases.reduce((sum, p) => sum + (Number(p.qty) || 0), 0);

  const filteredPurchases = purchases.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.product_name.toLowerCase().includes(q) ||
      p.supplier.toLowerCase().includes(q) ||
      p.variation.toLowerCase().includes(q)
    );
  });

  const handleProductPick = (pid: number) => {
    setSelectedProductId(pid);
    const prod = catalogProducts.find((c) => Number(c.id) === pid);
    if (prod) setUnitCost(String(prod.purchase_price || 0));
  };

  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = catalogProducts.find((c) => Number(c.id) === Number(selectedProductId));
    if (!prod) {
      showToast('Please select a product.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_id: prod.id,
          product_name: prod.name,
          variation,
          supplier: supplier || 'Direct Supplier',
          qty: Number(qty) || 1,
          unit_cost: Number(unitCost) || 0,
          purchase_date: purchaseDate,
          sync_mysql_stock: syncMysqlStock,
          update_purchase_price: true,
          note,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save purchase');

      setShowModal(false);
      setSupplier('');
      setNote('');
      loadPurchases();
      showToast(`Purchase saved.${syncMysqlStock ? ' Product stock and purchase price updated.' : ''}`);
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePurchase = async (id: number) => {
    try {
      await fetch(`/api/purchases/${id}`, { method: 'DELETE' });
      loadPurchases();
      showToast('Purchase record deleted.');
    } catch {
      showToast('Failed to delete purchase.');
    }
  };

  const confirmDeletePurchase = async (p: PurchaseEntry) => {
    const ok = await confirm({
      title: 'Delete this purchase record?',
      description: `${p.product_name} · ${p.qty} pcs on ${p.purchase_date}. Only the log entry is removed — product stock is not changed.`,
      confirmLabel: 'Delete record',
      destructive: true,
    });
    if (ok) handleDeletePurchase(p.id);
  };

  const filteredSummary = summary.filter((s) => {
    const q = search.trim().toLowerCase();
    return !q || s.name.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases & stock"
        description={
          <>
            Log every restock batch with supplier and cost, and optionally add it to product stock.
          </>
        }
        actions={
          <Button variant="primary" size="sm" iconLeft="add_box" onClick={() => setShowModal(true)}>
            Record purchase
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total purchase spend" icon="payments" tone="primary" emphasis loading={loading} value={formatBDT(totalSpend)} />
        <StatCard label="Units purchased" icon="inventory_2" tone="accent" loading={loading} value={`${totalUnitsBought.toLocaleString()} pcs`} />
        <StatCard label="Purchase entries" icon="receipt_long" tone="neutral" loading={loading} value={purchases.length.toLocaleString()} />
        <StatCard label="Products restocked" icon="package_2" tone="success" loading={loading} value={summary.length.toLocaleString()} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-outline-variant px-4 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { key: 'history', label: 'Purchase log', count: purchases.length },
              { key: 'summary', label: 'Per-product summary', count: summary.length },
            ] as const}
          />
          <SearchInput value={search} onChange={setSearch} placeholder="Filter by product or supplier" size="sm" className="pb-3 sm:w-72 sm:pb-0" />
        </div>

        <div className="custom-scrollbar overflow-x-auto">
          {activeTab === 'history' ? (
            <table className="ui-table min-w-[880px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Product</th>
                  <th>Variation</th>
                  <th>Supplier</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit cost</th>
                  <th className="num">Total cost</th>
                  <th>Note</th>
                  <th className="text-right"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton rows={6} cols={9} />
                ) : (
                  filteredPurchases.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap tabular-nums text-on-surface-variant">{p.purchase_date}</td>
                      <td className="font-medium">
                        <div className="flex items-center gap-2.5">
                          <ProductThumb src={p.thumbnail_url} alt={p.product_name} size="sm" />
                          <span>{p.product_name}</span>
                        </div>
                      </td>
                      <td className="text-on-surface-variant">{p.variation || 'Standard'}</td>
                      <td>{p.supplier}</td>
                      <td className="num font-semibold">{p.qty}</td>
                      <td className="num">{formatBDT(p.unit_cost)}</td>
                      <td className="num font-semibold">{formatBDT(p.total_cost)}</td>
                      <td className="max-w-[200px] truncate text-xs text-on-surface-variant">{p.note || '—'}</td>
                      <td className="text-right">
                        <Button variant="ghost" size="sm" iconOnly iconLeft="delete" title="Delete purchase record" onClick={() => confirmDeletePurchase(p)} className="hover:!text-error" />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="ui-table min-w-[760px]">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Times purchased</th>
                  <th className="num">Total qty</th>
                  <th className="num">Avg unit cost</th>
                  <th className="num">Last price</th>
                  <th className="num">Total spent</th>
                  <th>Last bought</th>
                </tr>
              </thead>
              <tbody>
                {filteredSummary.map((s) => (
                  <tr key={`${s.product_id}-${s.name}`}>
                    <td className="font-medium">
                      <div className="flex items-center gap-2.5">
                        <ProductThumb src={s.thumbnail_url} alt={s.name} size="sm" />
                        <span>{s.name}</span>
                      </div>
                    </td>
                    <td className="num">{s.count}×</td>
                    <td className="num">{s.totalQty} pcs</td>
                    <td className="num">{formatBDT(s.totalQty > 0 ? s.totalCost / s.totalQty : 0)}</td>
                    <td className="num">{formatBDT(s.lastCost)}</td>
                    <td className="num font-semibold">{formatBDT(s.totalCost)}</td>
                    <td className="whitespace-nowrap tabular-nums text-on-surface-variant">{s.lastDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {!loading && activeTab === 'history' && filteredPurchases.length === 0 && (
          <EmptyState
            icon="inventory_2"
            title={purchases.length === 0 ? 'No purchases recorded yet' : 'No purchases match your filter'}
            description={purchases.length === 0 ? 'Log your first restock batch to start tracking cost and frequency.' : 'Try a different product or supplier name.'}
            action={
              purchases.length === 0 ? (
                <Button variant="primary" size="sm" iconLeft="add_box" onClick={() => setShowModal(true)}>
                  Record purchase
                </Button>
              ) : undefined
            }
          />
        )}
        {!loading && activeTab === 'summary' && filteredSummary.length === 0 && (
          <EmptyState icon="analytics" title="No purchase summaries yet" description="Summaries appear once purchases are recorded." />
        )}
      </Card>

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        as="form"
        onSubmit={handleAddPurchase}
        title="Record product purchase"
        description="Adds an entry to the purchase log."
        footer={
          <>
            <Button variant="outline" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={saving} loadingText="Saving…">
              Save purchase
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Product" htmlFor="pp-product">
            <div className="flex items-center gap-3">
              <ProductThumb
                src={catalogProducts.find((c) => Number(c.id) === Number(selectedProductId))?.thumbnail_url}
                alt=""
                size="md"
              />
              <select id="pp-product" value={selectedProductId} onChange={(e) => handleProductPick(Number(e.target.value))} className="ui-input flex-1">
                {catalogProducts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Stock: {c.current_stock})
                  </option>
                ))}
              </select>
            </div>
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Variation" hint="Optional" htmlFor="pp-var">
              <input id="pp-var" type="text" value={variation} onChange={(e) => setVariation(e.target.value)} placeholder="e.g. Black-110cm" className="ui-input" />
            </Field>
            <Field label="Purchase date" htmlFor="pp-date">
              <input id="pp-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="ui-input tabular-nums" />
            </Field>
            <Field label="Quantity" htmlFor="pp-qty" required>
              <input id="pp-qty" type="number" inputMode="numeric" min="1" required value={qty} onChange={(e) => setQty(e.target.value)} className="ui-input tabular-nums" />
            </Field>
            <MoneyField id="pp-cost" label="Unit purchase price" value={unitCost} onChange={setUnitCost} required min="0" />
          </div>
          <Field label="Supplier / market" htmlFor="pp-sup">
            <input id="pp-sup" type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="e.g. Islampur Wholesale" className="ui-input" />
          </Field>
          <Field label="Note" htmlFor="pp-note">
            <input id="pp-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Batch or invoice reference" className="ui-input" />
          </Field>
          <label className="flex items-start gap-2.5 rounded-lg border border-outline-variant p-3 text-[13px] text-on-surface-variant">
            <input type="checkbox" className="mt-0.5" checked={syncMysqlStock} onChange={(e) => setSyncMysqlStock(e.target.checked)} />
            <span>
              Add this quantity to product stock and set the product’s purchase price to this cost
            </span>
          </label>
          <div className="flex items-baseline justify-between rounded-lg bg-primary-soft px-4 py-3">
            <span className="text-[13px] font-semibold text-on-primary-soft">Total purchase cost</span>
            <span className="text-lg font-bold tabular-nums text-on-surface">{formatBDT((Number(qty) || 0) * (Number(unitCost) || 0))}</span>
          </div>
        </div>
      </Modal>
    </div>
  );
}
