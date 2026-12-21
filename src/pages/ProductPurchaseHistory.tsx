import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, EmptyState, PageHeader, ProductThumb, SearchInput, StatCard, TableSkeleton, cx,
} from '../components/ui/primitives.js';
import { formatBDT } from '../utils/orderHelpers.js';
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
  unit_price: number;
  purchase_price: number;
  current_stock: number;
  thumbnail_url?: string | null;
  variations?: CatalogVariation[];
}

interface ProductSummaryRow {
  product_id: number;
  name: string;
  count: number;
  orderedCount?: number;
  totalQty: number;
  totalCost: number;
  lastDate: string;
  lastCost: number;
  lastFinalPrice?: number;
  thumbnail_url?: string | null;
}

function money2(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  return `৳${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Dedicated Read-Only Per-Product Purchase History page.
 * Shows each product's isolated purchase history cleanly with zero action buttons.
 */
export default function ProductPurchaseHistory() {
  const { productId: routeProductId } = useParams<{ productId?: string }>();
  const navigate = useNavigate();

  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [summaries, setSummaries] = useState<ProductSummaryRow[]>([]);
  const [allPurchases, setAllPurchases] = useState<PurchaseDetailRecord[]>([]);
  const [pricingConfig, setPricingConfig] = useState({
    marketing_cost_pct: 25,
    profit_margin_1_pct: 25,
    profit_margin_2_pct: 28,
  });
  const [loading, setLoading] = useState(true);
  const [productSearch, setProductSearch] = useState('');
  const [selectedPid, setSelectedPid] = useState<number>(Number(routeProductId || 0));
  const [selectedRecord, setSelectedRecord] = useState<PurchaseDetailRecord | null>(null);

  useEffect(() => {
    fetch('/api/purchases')
      .then((r) => r.json())
      .then((d) => {
        const cats: CatalogProduct[] = d.catalog_products || [];
        const sums: ProductSummaryRow[] = d.summary || [];
        const list: PurchaseDetailRecord[] = d.purchases || [];
        setCatalogProducts(cats);
        setSummaries(sums);
        setAllPurchases(list);
        if (d.pricing_config) {
          setPricingConfig({
            marketing_cost_pct: Number(d.pricing_config.marketing_cost_pct ?? 25),
            profit_margin_1_pct: Number(d.pricing_config.profit_margin_1_pct ?? 25),
            profit_margin_2_pct: Number(d.pricing_config.profit_margin_2_pct ?? 28),
          });
        }
        const initialPid = Number(routeProductId || 0) || Number(sums[0]?.product_id || cats[0]?.id || 0);
        if (initialPid) setSelectedPid(initialPid);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    const pid = Number(routeProductId || 0);
    if (pid > 0) setSelectedPid(pid);
  }, [routeProductId]);

  const summaryByPid = useMemo(() => {
    const map = new Map<number, ProductSummaryRow>();
    for (const s of summaries) map.set(Number(s.product_id), s);
    return map;
  }, [summaries]);

  const productList = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    // Sort products with purchase history first, then alphabetically
    const sorted = [...catalogProducts].sort((a, b) => {
      const ca = summaryByPid.get(Number(a.id))?.count || 0;
      const cb = summaryByPid.get(Number(b.id))?.count || 0;
      if (ca !== cb) return cb - ca;
      return a.name.localeCompare(b.name);
    });
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.variations || []).some(
          (v) => v.variant.toLowerCase().includes(q) || String(v.sku || '').toLowerCase().includes(q)
        )
    );
  }, [catalogProducts, summaryByPid, productSearch]);

  const selectedProduct = useMemo(
    () => catalogProducts.find((c) => Number(c.id) === Number(selectedPid)) || null,
    [catalogProducts, selectedPid]
  );

  const productHistory = useMemo(
    () => allPurchases.filter((p) => Number(p.product_id) === Number(selectedPid)),
    [allPurchases, selectedPid]
  );

  const productStats = useMemo(() => {
    let orderedPendingCount = 0;
    let receivedCount = 0;
    let cancelledCount = 0;
    let totalReceivedUnits = 0;
    let totalOrderedUnits = 0;
    let totalLandedSpend = 0;
    let lastReceivedCost = 0;
    let lastFinalPrice = 0;

    for (const p of productHistory) {
      const st = String(p.order_status || (p.status === 'cancelled' ? 'cancelled' : 'received')).toLowerCase();
      if (st === 'cancelled' || String(p.status || 'active') === 'cancelled') {
        cancelledCount += 1;
        continue;
      }
      if (st === 'ordered') {
        orderedPendingCount += 1;
        totalOrderedUnits += Number(p.ordered_qty || p.qty) || 0;
      } else {
        receivedCount += 1;
        totalReceivedUnits += Number(p.qty) || 0;
        totalOrderedUnits += Number(p.ordered_qty || p.qty) || 0;
        totalLandedSpend += Number(p.sub_total || p.total_cost) || 0;
        if (lastReceivedCost === 0) {
          lastReceivedCost = Number(p.final_per_product_cost || p.unit_cost) || 0;
          lastFinalPrice = Number(p.final_price) || 0;
        }
      }
    }

    const avgCost = totalReceivedUnits > 0 ? totalLandedSpend / totalReceivedUnits : 0;
    return {
      orderedPendingCount,
      receivedCount,
      cancelledCount,
      totalReceivedUnits,
      totalOrderedUnits,
      totalLandedSpend,
      avgCost,
      lastReceivedCost,
      lastFinalPrice,
    };
  }, [productHistory]);

  const handleSelectProduct = (pid: number) => {
    setSelectedPid(pid);
    navigate(`/product-history/${pid}`, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product purchase history"
        description="View isolated per-product restock history, ordered vs received quantities, and landed cost history (read-only)."
      />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: Product Selector List */}
        <Card className="lg:col-span-4">
          <CardHeader
            icon="package_2"
            title="Products"
            description="Select any product to inspect its purchase batches"
            actions={<Badge tone="neutral">{productList.length}</Badge>}
          />
          <div className="border-b border-outline-variant p-3">
            <SearchInput
              value={productSearch}
              onChange={setProductSearch}
              placeholder="Search product, SKU, or variation"
              size="sm"
            />
          </div>
          <div className="custom-scrollbar max-h-[540px] divide-y divide-outline-variant overflow-y-auto">
            {loading ? (
              <div className="p-4 text-xs text-on-surface-muted">Loading products…</div>
            ) : productList.length === 0 ? (
              <div className="p-4 text-xs text-on-surface-muted">No matching products found.</div>
            ) : (
              productList.map((prod) => {
                const sum = summaryByPid.get(Number(prod.id));
                const active = Number(prod.id) === Number(selectedPid);
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleSelectProduct(Number(prod.id))}
                    className={cx(
                      'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors',
                      active ? 'bg-primary-soft/50' : 'hover:bg-surface-hover'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ProductThumb src={prod.thumbnail_url} alt={prod.name} size="sm" />
                      <div className="min-w-0">
                        <p className={cx('truncate text-xs font-semibold', active ? 'text-primary' : 'text-on-surface')}>
                          {prod.name}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-muted">
                          Stock: {prod.current_stock} pcs · {sum ? `${sum.count} batches` : 'No purchases'}
                        </p>
                      </div>
                    </div>
                    {sum && (
                      <Badge tone={active ? 'primary' : 'neutral'} className="shrink-0">
                        {money2(sum.lastCost)}
                      </Badge>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right: Isolated Read-Only Purchase History for Selected Product */}
        <div className="space-y-5 lg:col-span-8">
          {selectedProduct ? (
            <>
              <Card className="p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <ProductThumb src={selectedProduct.thumbnail_url} alt={selectedProduct.name} size="lg" />
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-bold text-on-surface">{selectedProduct.name}</h2>
                      <p className="mt-0.5 text-xs text-on-surface-variant">
                        Current MySQL stock:{' '}
                        <span className="font-semibold tabular-nums text-on-surface">{selectedProduct.current_stock} pcs</span>
                        {selectedProduct.variations && selectedProduct.variations.length > 0 && (
                          <span> · {selectedProduct.variations.length} variations</span>
                        )}
                      </p>
                    </div>
                  </div>
                  <Badge tone="neutral">
                    <Icon name="visibility" size={12} />
                    <span>Read-only view</span>
                  </Badge>
                </div>

                {selectedProduct.variations && selectedProduct.variations.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5 border-t border-outline-variant pt-3">
                    {selectedProduct.variations.map((v) => (
                      <span key={v.stock_id} className="inline-flex">
                        <Badge tone={v.qty > 0 ? 'neutral' : 'error'}>
                          {v.variant}: {v.qty}
                        </Badge>
                      </span>
                    ))}
                  </div>
                )}
              </Card>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  label="Received units"
                  icon="inventory_2"
                  tone="primary"
                  value={`${productStats.totalReceivedUnits.toLocaleString()} pcs`}
                  hint={`${productStats.receivedCount} received · ${productStats.orderedPendingCount} ordered`}
                />
                <StatCard
                  label="Avg cost / pc"
                  icon="analytics"
                  tone="accent"
                  value={money2(productStats.avgCost)}
                />
                <StatCard
                  label="Last cost / pc (W)"
                  icon="receipt_long"
                  tone="primary"
                  value={money2(productStats.lastReceivedCost)}
                />
                <StatCard
                  label="Total spend (V)"
                  icon="payments"
                  tone="success"
                  value={formatBDT(productStats.totalLandedSpend)}
                  hint={productStats.lastFinalPrice > 0 ? `Final (Z): ${formatBDT(productStats.lastFinalPrice)}` : undefined}
                />
              </div>

              <Card className="overflow-hidden">
                <CardHeader
                  icon="receipt_long"
                  title="Purchase batches for this product"
                  description="Click any row to inspect the full Google Sheet cost & payment breakdown. No edits or actions can be taken here."
                  actions={<Badge tone="neutral">{productHistory.length} batches</Badge>}
                />

                <div className="custom-scrollbar overflow-x-auto">
                  <table className="ui-table min-w-[1160px] text-xs">
                    <thead>
                      <tr>
                        <th>PO / Order ID</th>
                        <th>Date</th>
                        <th>Supplier</th>
                        <th>Status</th>
                        <th>Variations</th>
                        <th className="num">Ordered</th>
                        <th className="num">Received</th>
                        <th className="num">Rate (F)</th>
                        <th className="num">Ship Tot (L)</th>
                        <th className="num">Sub-Total (V)</th>
                        <th className="num">Cost/Pc (W)</th>
                        <th className="num">Final (Z)</th>
                        <th>Remark</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loading ? (
                        <TableSkeleton rows={5} cols={13} />
                      ) : (
                        productHistory.map((p) => {
                          const orderStatus = String(
                            p.order_status || (p.status === 'cancelled' ? 'cancelled' : 'received')
                          ).toLowerCase();
                          const isCancelled = orderStatus === 'cancelled' || String(p.status || 'active') === 'cancelled';
                          const isOrdered = !isCancelled && orderStatus === 'ordered';
                          const orderedQty = Number(p.ordered_qty) > 0 ? Number(p.ordered_qty) : Number(p.qty) || 0;
                          const qtyVar = Number(p.qty_variance ?? ((Number(p.qty) || 0) - orderedQty));

                          return (
                            <tr
                              key={p.id}
                              onClick={() => setSelectedRecord(p)}
                              title="Click row to inspect read-only batch breakdown"
                              className={cx(
                                'cursor-pointer transition-colors hover:bg-surface-hover',
                                isCancelled && 'opacity-65'
                              )}
                            >
                              <td className="ui-kbd-id whitespace-nowrap font-semibold text-primary">
                                {p.order_code || `#${p.id}`}
                              </td>
                              <td className="whitespace-nowrap tabular-nums text-on-surface-variant">{p.purchase_date}</td>
                              <td className="max-w-[150px] truncate">{p.supplier || 'Direct Supplier'}</td>
                              <td>
                                {isCancelled ? (
                                  <Badge tone="error">Cancelled</Badge>
                                ) : isOrdered ? (
                                  <Badge tone="warning">Ordered</Badge>
                                ) : (
                                  <Badge tone="success">Received</Badge>
                                )}
                              </td>
                              <td className="max-w-[180px] truncate text-on-surface-variant" title={p.variation || 'Standard'}>
                                {p.variation || 'Standard'}
                              </td>
                              <td className="num tabular-nums">{orderedQty}</td>
                              <td className="num whitespace-nowrap tabular-nums font-semibold">
                                {isOrdered ? (
                                  <span className="text-on-surface-muted">—</span>
                                ) : isCancelled ? (
                                  <span className="line-through text-on-surface-muted">{p.qty}</span>
                                ) : (
                                  <span>
                                    {p.qty}
                                    {qtyVar !== 0 && (
                                      <span className={cx('ml-1 text-[10.5px]', qtyVar < 0 ? 'text-warning' : 'text-info')}>
                                        ({qtyVar > 0 ? `+${qtyVar}` : qtyVar})
                                      </span>
                                    )}
                                  </span>
                                )}
                              </td>
                              <td className="num">{formatBDT(p.rate_per_pcs ?? p.unit_cost)}</td>
                              <td className="num">{formatBDT(p.shipping_cost_total || 0)}</td>
                              <td className={cx('num font-semibold', isCancelled && 'line-through text-on-surface-muted')}>
                                {formatBDT(p.sub_total || p.total_cost)}
                              </td>
                              <td className="num font-bold text-primary">
                                {money2(p.final_per_product_cost || p.unit_cost)}
                              </td>
                              <td className="num font-bold text-success">{formatBDT(p.final_price || 0)}</td>
                              <td className="max-w-[160px] truncate text-on-surface-variant" title={p.cancel_reason || p.qty_adjustment_note || p.note || ''}>
                                {p.cancel_reason || p.qty_adjustment_note || p.note || '—'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {!loading && productHistory.length === 0 && (
                  <EmptyState
                    compact
                    icon="inventory_2"
                    title="No purchase history for this product yet"
                    description="Create a Supplier Purchase Order to track this product's restock batches."
                  />
                )}
              </Card>
            </>
          ) : (
            <EmptyState
              icon="package_2"
              title="Select a product"
              description="Choose a product from the list to inspect its purchase history."
            />
          )}
        </div>
      </div>

      {/* Read-Only Purchase Detail Modal (zero actions) */}
      <PurchaseDetailModal
        purchase={selectedRecord}
        defaultPricing={pricingConfig}
        onClose={() => setSelectedRecord(null)}
      />
    </div>
  );
}
