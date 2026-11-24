import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import { formatBDT } from '../utils/orderHelpers.js';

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
}

interface ProductSummaryRow {
  product_id: number;
  name: string;
  count: number;
  totalQty: number;
  totalCost: number;
  lastDate: string;
  lastCost: number;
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
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().slice(0, 10));
  const [syncMysqlStock, setSyncMysqlStock] = useState(true);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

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
      showToast(`Purchase saved! ${syncMysqlStock ? 'MySQL product stock & purchase_price updated.' : ''}`);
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
      showToast('Purchase record removed from SQLite.');
    } catch {
      showToast('Failed to delete purchase.');
    }
  };

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div>
          <h2 className="font-headline-lg text-headline-md md:text-headline-lg text-on-surface">
            Product Purchases & Restock History
          </h2>
          <p className="text-sm text-on-surface-variant">
            Track when products were bought, purchase frequency, supplier cost (SQLite), and stock sync to MySQL <code className="text-primary">products</code>
          </p>
        </div>
        <Button variant="primary" size="md" iconLeft="add_box" onClick={() => setShowModal(true)}>
          Record Product Purchase
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg card-shadow">
          <p className="text-xs text-on-surface-variant font-medium">Total Purchase Spend</p>
          <p className="text-headline-md font-bold font-data-mono text-primary mt-1">{formatBDT(totalSpend)}</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg card-shadow">
          <p className="text-xs text-on-surface-variant font-medium">Total Units Purchased</p>
          <p className="text-headline-md font-bold font-data-mono mt-1">{totalUnitsBought.toLocaleString()} pcs</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg card-shadow">
          <p className="text-xs text-on-surface-variant font-medium">Purchase Entries</p>
          <p className="text-headline-md font-bold font-data-mono mt-1">{purchases.length}</p>
        </div>
        <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg card-shadow">
          <p className="text-xs text-on-surface-variant font-medium">Distinct Products Restocked</p>
          <p className="text-headline-md font-bold font-data-mono mt-1">{summary.length}</p>
        </div>
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-xl overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-sm px-lg pt-sm border-b border-outline-variant bg-surface-container-low">
          <div className="flex gap-sm">
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`px-md py-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'history' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant'
              }`}
            >
              Purchase Log (Batch History)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`px-md py-3 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === 'summary' ? 'border-primary text-primary' : 'border-transparent text-on-surface-variant'
              }`}
            >
              Per-Product Summary (Count & Cost)
            </button>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by product or supplier..."
            className="bg-surface border border-outline-variant rounded-lg px-3 py-1.5 text-sm mb-2 sm:mb-0"
          />
        </div>

        <div className="overflow-x-auto custom-scrollbar">
          {activeTab === 'history' ? (
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-theme-table-header border-b border-theme-table-border">
                <tr>
                  <th className="p-md font-bold">Date</th>
                  <th className="p-md font-bold">Product</th>
                  <th className="p-md font-bold">Variation</th>
                  <th className="p-md font-bold">Supplier</th>
                  <th className="p-md font-bold">Qty</th>
                  <th className="p-md font-bold">Unit Cost</th>
                  <th className="p-md font-bold">Total Cost</th>
                  <th className="p-md font-bold">Note</th>
                  <th className="p-md text-right font-bold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {loading ? (
                  <tr><td colSpan={9} className="p-xl text-center text-on-surface-variant">Loading purchase ledger...</td></tr>
                ) : filteredPurchases.map((p) => (
                  <tr key={p.id} className="hover:bg-surface-container-high">
                    <td className="p-md font-data-mono text-xs">{p.purchase_date}</td>
                    <td className="p-md font-bold">{p.product_name}</td>
                    <td className="p-md text-on-surface-variant">{p.variation || 'Standard'}</td>
                    <td className="p-md">{p.supplier}</td>
                    <td className="p-md font-data-mono font-bold">{p.qty}</td>
                    <td className="p-md font-data-mono">{formatBDT(p.unit_cost)}</td>
                    <td className="p-md font-data-mono font-bold text-primary">{formatBDT(p.total_cost)}</td>
                    <td className="p-md text-xs text-on-surface-variant">{p.note || '—'}</td>
                    <td className="p-md text-right">
                      <Button variant="ghost" size="xs" iconOnly iconLeft="delete" onClick={() => handleDeletePurchase(p.id)} />
                    </td>
                  </tr>
                ))}
                {!loading && filteredPurchases.length === 0 && (
                  <tr><td colSpan={9} className="p-xl text-center text-on-surface-variant">No purchases recorded yet. Click "Record Product Purchase" to log your first restock batch.</td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-theme-table-header border-b border-theme-table-border">
                <tr>
                  <th className="p-md font-bold">Product</th>
                  <th className="p-md font-bold">Times Purchased</th>
                  <th className="p-md font-bold">Total Qty Bought</th>
                  <th className="p-md font-bold">Avg Unit Cost</th>
                  <th className="p-md font-bold">Last Purchase Price</th>
                  <th className="p-md font-bold">Total Spent</th>
                  <th className="p-md font-bold">Last Bought Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {summary.map((s) => (
                  <tr key={`${s.product_id}-${s.name}`} className="hover:bg-surface-container-high">
                    <td className="p-md font-bold">{s.name}</td>
                    <td className="p-md font-data-mono font-bold text-primary">{s.count}x</td>
                    <td className="p-md font-data-mono">{s.totalQty} pcs</td>
                    <td className="p-md font-data-mono">{formatBDT(s.totalQty > 0 ? s.totalCost / s.totalQty : 0)}</td>
                    <td className="p-md font-data-mono">{formatBDT(s.lastCost)}</td>
                    <td className="p-md font-data-mono font-bold text-primary">{formatBDT(s.totalCost)}</td>
                    <td className="p-md font-data-mono text-xs">{s.lastDate}</td>
                  </tr>
                ))}
                {summary.length === 0 && (
                  <tr><td colSpan={7} className="p-xl text-center text-on-surface-variant">No purchase summaries yet.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setShowModal(false)} />
          <form onSubmit={handleAddPurchase} className="relative w-full max-w-lg bg-surface rounded-2xl border border-outline-variant shadow-2xl overflow-hidden">
            <div className="p-lg border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h3 className="font-headline-md font-bold">Record Product Purchase</h3>
              <Button type="button" variant="ghost" size="sm" iconOnly iconLeft="close" onClick={() => setShowModal(false)} />
            </div>
            <div className="p-lg space-y-md text-sm">
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Select Product (MySQL Catalog)</label>
                <select
                  value={selectedProductId}
                  onChange={(e) => handleProductPick(Number(e.target.value))}
                  className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2"
                >
                  {catalogProducts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Stock: {c.current_stock})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-md">
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Variation (Optional)</label>
                  <input type="text" value={variation} onChange={(e) => setVariation(e.target.value)} placeholder="e.g. Black-110cm" className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2" />
                </div>
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Purchase Date</label>
                  <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-md">
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Quantity Bought</label>
                  <input type="number" min="1" required value={qty} onChange={(e) => setQty(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                </div>
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Unit Purchase Price (৳)</label>
                  <input type="number" min="0" required value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 font-data-mono" />
                </div>
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Supplier / Market Name</label>
                <input type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="e.g. Islampur Wholesale" className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2" />
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Note</label>
                <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Batch / invoice reference" className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2" />
              </div>
              <label className="flex items-center gap-2 text-xs text-on-surface-variant">
                <input type="checkbox" checked={syncMysqlStock} onChange={(e) => setSyncMysqlStock(e.target.checked)} className="rounded border-outline-variant text-primary" />
                Increment <code className="text-primary">products.current_stock</code> & update <code className="text-primary">products.purchase_price</code> in MySQL
              </label>
              <div className="bg-surface-container-low p-sm rounded-lg flex justify-between items-center font-bold">
                <span>Total Purchase Cost</span>
                <span className="font-data-mono text-primary">{formatBDT((Number(qty) || 0) * (Number(unitCost) || 0))}</span>
              </div>
            </div>
            <div className="p-md bg-surface-container-low border-t border-outline-variant flex justify-end gap-sm">
              <Button type="button" variant="secondary" size="sm" onClick={() => setShowModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary" size="sm" iconLeft="save" isLoading={saving} loadingText="Saving...">Save Purchase</Button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-surface border border-primary/40 text-on-surface px-md py-sm rounded-xl shadow-xl text-sm max-w-md">
          {toast}
        </div>
      )}
    </div>
  );
}
