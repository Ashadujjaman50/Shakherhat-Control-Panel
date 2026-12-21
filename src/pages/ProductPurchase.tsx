import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, EmptyState, Field, InlineAlert, Modal, PageHeader, ProductThumb, SearchInput, Skeleton, Tabs, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';
import { calculatePurchaseCosts } from '../utils/purchaseCalculator.js';
import PurchaseDetailModal from '../components/PurchaseDetailModal.js';

interface CatalogVariation {
  stock_id: number;
  variant: string;
  raw_variant?: string;
  sku: string;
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

interface VariationQtyRow {
  stock_id: number | null;
  variant: string;
  sku: string;
  current_qty: number;
  qty: string;
  editable?: boolean;
}

interface PoProductDraft {
  product: CatalogProduct;
  orderCode: string;
  variationRows: VariationQtyRow[];
  ratePerPcs: string;
  discountAmount: string;
  discountPctHelper: string;
  cnCourierCost: string;
  weight: string;
  shippingRate: string;
  bdTransportTotal: string;
  packagingPerPc: string;
  platformChargePerPc: string;
  demurrageChargePerPc: string;
  finalPrice: string;
  supplierBillMode: 'full_logistics' | 'product_only';
  note: string;
}

interface SupplierOption {
  id: number;
  name: string;
  phone?: string;
  market?: string;
  address?: string;
}

interface PurchaseRecord {
  id: number;
  order_code: string;
  product_id: number;
  product_name: string;
  variation: string;
  items?: { stock_id: number | null; variation: string; sku?: string; qty: number }[];
  supplier: string;
  qty: number;
  rate_per_pcs: number;
  product_price_total: number;
  discount_amount?: number;
  supplier_bill_mode?: string;
  cn_courier_cost: number;
  weight: number;
  shipping_rate: number;
  shipping_cost_total: number;
  shipping_cost_per_product: number;
  bd_transport_per_pc: number;
  bd_transport_total: number;
  packaging_per_pc: number;
  packaging_total: number;
  platform_charge_per_pc: number;
  demurrage_charge_per_pc: number;
  marketing_cost_per_product: number;
  marketing_total: number;
  sub_total: number;
  final_per_product_cost: number;
  profit_margin_25: number;
  profit_margin_28: number;
  final_price: number;
  unit_cost: number;
  total_cost: number;
  purchase_date: string;
  synced_to_mysql: number;
  note: string;
  status?: string;
  ordered_qty?: number;
  qty_variance?: number;
  due_amount?: number;
  refund_due?: number;
  is_latest?: boolean;
  thumbnail_url?: string | null;
}

function zeroToEmpty(n: number | string | null | undefined): string {
  const num = Number(n);
  return Number.isFinite(num) && num > 0 ? String(num) : '';
}

function cleanNumberText(raw: string, allowDecimal = true): string {
  const cleaned = allowDecimal
    ? raw.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
    : raw.replace(/[^\d]/g, '');
  return cleaned.replace(/^0+(?=\d)/, '');
}

/**
 * Number entry field that renders zero as a placeholder instead of a sticky '0',
 * so clicking any empty/zero cell and typing a digit inserts it directly (e.g. '3' instead of '30' or '03').
 */
function NumericInput({
  value,
  onChangeValue,
  allowDecimal = true,
  className = 'ui-input tabular-nums',
  ...rest
}: {
  value: string;
  onChangeValue: (val: string) => void;
  allowDecimal?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      placeholder="0"
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => onChangeValue(cleanNumberText(e.target.value, allowDecimal))}
      onBlur={() => {
        const num = Number(value);
        if (!value || !Number.isFinite(num) || num <= 0) onChangeValue('');
      }}
      className={className}
      {...rest}
    />
  );
}

function buildVariationRows(
  prod?: CatalogProduct | null,
  presetItems?: { stock_id: number | null; variation: string; qty: number }[]
): VariationQtyRow[] {
  const vars = prod?.variations || [];
  if (vars.length > 0) {
    return vars.map((v) => {
      const matched = presetItems?.find(
        (p) =>
          (p.stock_id && Number(p.stock_id) === Number(v.stock_id)) ||
          p.variation.trim().toLowerCase() === v.variant.trim().toLowerCase()
      );
      return {
        stock_id: v.stock_id,
        variant: v.variant,
        sku: v.sku || '',
        current_qty: Number(v.qty) || 0,
        qty: presetItems ? zeroToEmpty(matched?.qty) : vars.length === 1 ? '1' : '',
      };
    });
  }
  const firstPreset = presetItems?.[0];
  return [
    {
      stock_id: null,
      variant: firstPreset?.variation || '',
      sku: '',
      current_qty: Number(prod?.current_stock) || 0,
      qty: presetItems ? zeroToEmpty(firstPreset?.qty) : '1',
      editable: true,
    },
  ];
}

function numFmt(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  return `৳${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ProductPurchase() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useFeedback();

  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);
  const [allPurchases, setAllPurchases] = useState<PurchaseRecord[]>([]);
  const [suppliersList, setSuppliersList] = useState<SupplierOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedProductId, setSelectedProductId] = useState<number>(0);
  const [editingBatchId, setEditingBatchId] = useState<number | null>(null);
  const [detailModalRecord, setDetailModalRecord] = useState<PurchaseRecord | null>(null);
  const [variationRows, setVariationRows] = useState<VariationQtyRow[]>([]);
  const [createMode, setCreateMode] = useState<'po' | 'single'>('po');

  // Supplier-wise Multi-Product Purchase Order state
  const [poProductSearch, setPoProductSearch] = useState('');
  const [poDrafts, setPoDrafts] = useState<PoProductDraft[]>([]);

  // Select2 Product dropdown state
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);
  const [productSearchQuery, setProductSearchQuery] = useState('');
  const [highlightedProductIdx, setHighlightedProductIdx] = useState(0);
  const productComboRef = useRef<HTMLDivElement>(null);
  const productSearchRef = useRef<HTMLInputElement>(null);

  // Select2 Supplier dropdown state
  const [supplier, setSupplier] = useState('');
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [supplierSearchQuery, setSupplierSearchQuery] = useState('');
  const [highlightedSupplierIdx, setHighlightedSupplierIdx] = useState(0);
  const supplierComboRef = useRef<HTMLDivElement>(null);
  const supplierSearchRef = useRef<HTMLInputElement>(null);

  // Quick Add Supplier Modal
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupMarket, setNewSupMarket] = useState('');
  const [newSupAddress, setNewSupAddress] = useState('');
  const [newSupNote, setNewSupNote] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Google Sheet Form Inputs (C, F, I, J, K, N, P, R, S, Z, AC)
  const [orderCode, setOrderCode] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(() => getLocalDateString());
  const [ratePerPcs, setRatePerPcs] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [discountPctHelper, setDiscountPctHelper] = useState('');
  const [supplierBillMode, setSupplierBillMode] = useState<'full_logistics' | 'product_only'>('full_logistics');
  const [cnCourierCost, setCnCourierCost] = useState('');
  const [weight, setWeight] = useState('');
  const [shippingRate, setShippingRate] = useState('');
  const [bdTransportTotal, setBdTransportTotal] = useState('');
  const [packagingPerPc, setPackagingPerPc] = useState('');
  const [platformChargePerPc, setPlatformChargePerPc] = useState('');
  const [demurrageChargePerPc, setDemurrageChargePerPc] = useState('');
  const [finalPrice, setFinalPrice] = useState('');
  const [syncMysqlStock, setSyncMysqlStock] = useState(false);
  const [note, setNote] = useState('');
  const [initPayMode, setInitPayMode] = useState<'unpaid' | 'full' | 'partial'>('unpaid');
  const [initPayAmt, setInitPayAmt] = useState('');
  const [initPayMethod, setInitPayMethod] = useState('cash');
  const [saving, setSaving] = useState(false);

  const [pricingConfig, setPricingConfig] = useState({
    marketing_cost_pct: 25,
    profit_margin_1_pct: 25,
    profit_margin_2_pct: 28,
  });

  const initializedFromUrlRef = useRef(false);

  const resetCostFieldsForNew = (prod?: CatalogProduct | null, historyForProd?: PurchaseRecord[]) => {
    const last = historyForProd?.[0];
    setEditingBatchId(null);
    setOrderCode('');
    setPurchaseDate(getLocalDateString());
    setRatePerPcs(zeroToEmpty(last ? last.rate_per_pcs || last.unit_cost : prod?.purchase_price));
    setDiscountAmount('');
    setDiscountPctHelper('');
    setSupplierBillMode(last?.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics');
    setCnCourierCost('');
    setWeight('');
    setShippingRate(zeroToEmpty(last?.shipping_rate));
    setBdTransportTotal(zeroToEmpty(last?.bd_transport_total));
    setPackagingPerPc(zeroToEmpty(last?.packaging_per_pc));
    setPlatformChargePerPc(zeroToEmpty(last?.platform_charge_per_pc));
    setDemurrageChargePerPc(zeroToEmpty(last?.demurrage_charge_per_pc));
    setFinalPrice(zeroToEmpty(last?.final_price));
    setSupplier(last?.supplier && last.supplier !== 'Direct Supplier' ? last.supplier : '');
    setNote('');
    setInitPayMode('unpaid');
    setInitPayAmt('');
    setInitPayMethod('cash');
    setSyncMysqlStock(false);
    setVariationRows(buildVariationRows(prod));
  };

  const populateFormFromRecord = (rec: PurchaseRecord, prod?: CatalogProduct | null) => {
    setCreateMode('single');
    setEditingBatchId(rec.id);
    setSelectedProductId(rec.product_id);
    setOrderCode(rec.order_code || '');
    setPurchaseDate(rec.purchase_date || getLocalDateString());
    setRatePerPcs(zeroToEmpty(rec.rate_per_pcs ?? rec.unit_cost));
    setDiscountAmount(zeroToEmpty(rec.discount_amount));
    setDiscountPctHelper('');
    setSupplierBillMode(rec.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics');
    setCnCourierCost(zeroToEmpty(rec.cn_courier_cost));
    setWeight(zeroToEmpty(rec.weight));
    setShippingRate(zeroToEmpty(rec.shipping_rate));
    setBdTransportTotal(zeroToEmpty(rec.bd_transport_total));
    setPackagingPerPc(zeroToEmpty(rec.packaging_per_pc));
    setPlatformChargePerPc(zeroToEmpty(rec.platform_charge_per_pc));
    setDemurrageChargePerPc(zeroToEmpty(rec.demurrage_charge_per_pc));
    setFinalPrice(zeroToEmpty(rec.final_price));
    setSupplier(rec.supplier && rec.supplier !== 'Direct Supplier' ? rec.supplier : '');
    setNote(rec.note || '');
    setSyncMysqlStock(Boolean(rec.synced_to_mysql));
    setVariationRows(buildVariationRows(prod, rec.items));
  };

  const loadData = async (preferredPid?: number) => {
    try {
      const [pRes, sRes] = await Promise.all([
        fetch('/api/purchases').then((r) => r.json()),
        fetch('/api/suppliers').then((r) => r.json()).catch(() => ({ suppliers: [] })),
      ]);
      const cats: CatalogProduct[] = pRes.catalog_products || [];
      const purList: PurchaseRecord[] = pRes.purchases || [];
      setCatalogProducts(cats);
      setAllPurchases(purList);
      if (Array.isArray(sRes?.suppliers)) {
        setSuppliersList(sRes.suppliers);
      }
      if (pRes?.pricing_config) {
        setPricingConfig({
          marketing_cost_pct: Number(pRes.pricing_config.marketing_cost_pct ?? 25),
          profit_margin_1_pct: Number(pRes.pricing_config.profit_margin_1_pct ?? 25),
          profit_margin_2_pct: Number(pRes.pricing_config.profit_margin_2_pct ?? 28),
        });
      }

      if (!initializedFromUrlRef.current) {
        initializedFromUrlRef.current = true;
        const editIdParam = Number(searchParams.get('edit') || 0);
        const pidParam = Number(searchParams.get('product_id') || 0);

        if (editIdParam) {
          const rec = purList.find((r) => Number(r.id) === editIdParam);
          if (rec && rec.is_latest) {
            const prod = cats.find((c) => Number(c.id) === Number(rec.product_id)) || null;
            populateFormFromRecord(rec, prod);
            return;
          }
        }

        if (pidParam) {
          setCreateMode('single');
        }
        const initialPid = pidParam || preferredPid || cats[0]?.id || 0;
        const initialProd = cats.find((c) => Number(c.id) === Number(initialPid)) || cats[0] || null;
        if (initialProd) {
          setSelectedProductId(initialProd.id);
          const hist = purList.filter((r) => Number(r.product_id) === Number(initialProd.id));
          resetCostFieldsForNew(initialProd, hist);
        }
      } else {
        const activePid = preferredPid || selectedProductId;
        const activeProd = cats.find((c) => Number(c.id) === Number(activePid)) || cats[0] || null;
        if (activeProd) {
          const hist = purList.filter((r) => Number(r.product_id) === Number(activeProd.id));
          resetCostFieldsForNew(activeProd, hist);
        }
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!productDropdownOpen) return;
    setProductSearchQuery('');
    setHighlightedProductIdx(0);
    requestAnimationFrame(() => productSearchRef.current?.focus());

    const onDown = (e: MouseEvent) => {
      if (productComboRef.current && !productComboRef.current.contains(e.target as Node)) {
        setProductDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProductDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [productDropdownOpen]);

  useEffect(() => {
    if (!supplierDropdownOpen) return;
    setSupplierSearchQuery('');
    setHighlightedSupplierIdx(0);
    requestAnimationFrame(() => supplierSearchRef.current?.focus());

    const onDown = (e: MouseEvent) => {
      if (supplierComboRef.current && !supplierComboRef.current.contains(e.target as Node)) {
        setSupplierDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSupplierDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [supplierDropdownOpen]);

  const selectedProduct = catalogProducts.find((c) => Number(c.id) === Number(selectedProductId)) || null;
  const productHistory = useMemo(
    () => allPurchases.filter((p) => Number(p.product_id) === Number(selectedProductId)),
    [allPurchases, selectedProductId]
  );

  const trimmedProductSearch = productSearchQuery.trim().toLowerCase();
  const filteredCatalogProducts = trimmedProductSearch
    ? catalogProducts.filter(
        (c) =>
          c.name.toLowerCase().includes(trimmedProductSearch) ||
          (c.variations || []).some(
            (v) => v.sku.toLowerCase().includes(trimmedProductSearch) || v.variant.toLowerCase().includes(trimmedProductSearch)
          )
      )
    : catalogProducts;

  const trimmedSupplierSearch = supplierSearchQuery.trim().toLowerCase();
  const filteredSuppliers = trimmedSupplierSearch
    ? suppliersList.filter(
        (s) =>
          String(s.name).toLowerCase().includes(trimmedSupplierSearch) ||
          String(s.phone || '').toLowerCase().includes(trimmedSupplierSearch) ||
          String(s.market || '').toLowerCase().includes(trimmedSupplierSearch)
      )
    : suppliersList;

  const totalBatchQty = variationRows.reduce((sum, r) => sum + Math.max(0, Math.floor(Number(r.qty) || 0)), 0);

  const calc = useMemo(
    () =>
      calculatePurchaseCosts({
        ratePerPcs: Number(ratePerPcs) || 0,
        qty: totalBatchQty,
        discountAmount: Number(discountAmount) || 0,
        cnCourierCost: Number(cnCourierCost) || 0,
        weight: Number(weight) || 0,
        shippingRate: Number(shippingRate) || 0,
        bdTransportTotal: Number(bdTransportTotal) || 0,
        bdTransportPerPc: 0,
        packagingPerPc: Number(packagingPerPc) || 0,
        platformChargePerPc: Number(platformChargePerPc) || 0,
        demurrageChargePerPc: Number(demurrageChargePerPc) || 0,
        finalPrice: Number(finalPrice) || 0,
        marketingPct: pricingConfig.marketing_cost_pct,
        profitMargin1Pct: pricingConfig.profit_margin_1_pct,
        profitMargin2Pct: pricingConfig.profit_margin_2_pct,
      }),
    [
      ratePerPcs,
      totalBatchQty,
      discountAmount,
      cnCourierCost,
      weight,
      shippingRate,
      bdTransportTotal,
      packagingPerPc,
      platformChargePerPc,
      demurrageChargePerPc,
      finalPrice,
      pricingConfig,
    ]
  );

  const handleProductPick = (pid: number) => {
    setSelectedProductId(pid);
    const prod = catalogProducts.find((c) => Number(c.id) === pid) || null;
    const hist = allPurchases.filter((r) => Number(r.product_id) === pid);
    resetCostFieldsForNew(prod, hist);
    setProductDropdownOpen(false);
    if (searchParams.get('edit')) setSearchParams({});
  };

  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) {
      toast('Supplier name is required.');
      return;
    }
    setSavingSupplier(true);
    try {
      const res = await fetch('/api/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newSupName.trim(),
          phone: newSupPhone.trim(),
          market: newSupMarket.trim(),
          address: newSupAddress.trim(),
          note: newSupNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add supplier');

      const created: SupplierOption = data.supplier;
      setSuppliersList((prev) =>
        [...prev, created].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
      );
      setSupplier(created.name);
      setShowAddSupplierModal(false);
      setNewSupName('');
      setNewSupPhone('');
      setNewSupMarket('');
      setNewSupAddress('');
      setNewSupNote('');
      toast(`Supplier "${created.name}" added.`);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      toast('Please select a product.');
      return;
    }

    const activeItems = variationRows
      .map((r) => ({
        stock_id: r.stock_id,
        variation: r.variant.trim(),
        sku: r.sku,
        qty: Math.max(0, Math.floor(Number(r.qty) || 0)),
      }))
      .filter((r) => r.qty > 0);

    if (activeItems.length === 0) {
      toast('Please enter quantity for at least one variation.');
      return;
    }

    setSaving(true);
    try {
      const isEdit = editingBatchId !== null;
      const url = isEdit ? `/api/purchases/${editingBatchId}` : '/api/purchases';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_code: orderCode.trim(),
          product_id: selectedProduct.id,
          product_name: selectedProduct.name,
          items: activeItems,
          supplier: supplier || 'Direct Supplier',
          purchase_date: purchaseDate,
          rate_per_pcs: calc.ratePerPcs,
          discount_amount: calc.discountAmount,
          supplier_bill_mode: supplierBillMode,
          cn_courier_cost: calc.cnCourierCost,
          weight: calc.weight,
          shipping_rate: calc.shippingRate,
          bd_transport_total: calc.bdTransportTotal,
          bd_transport_per_pc: calc.bdTransportPerPc,
          packaging_per_pc: calc.packagingPerPc,
          platform_charge_per_pc: calc.platformChargePerPc,
          demurrage_charge_per_pc: calc.demurrageChargePerPc,
          marketing_pct: pricingConfig.marketing_cost_pct,
          profit_margin_1_pct: pricingConfig.profit_margin_1_pct,
          profit_margin_2_pct: pricingConfig.profit_margin_2_pct,
          final_price: calc.finalPrice,
          save_as_ordered: !syncMysqlStock,
          receive_immediately: syncMysqlStock,
          sync_mysql_stock: syncMysqlStock,
          note: note.trim(),
          ...(!isEdit && initPayMode !== 'unpaid'
            ? {
                initial_payment_amount:
                  initPayMode === 'full'
                    ? supplierBillMode === 'product_only'
                      ? calc.supplierBillProductOnly
                      : calc.supplierBillFull
                    : Number(initPayAmt) || 0,
                initial_payment_method: initPayMethod,
                initial_payment_date: purchaseDate,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save purchase');

      toast(
        isEdit
          ? 'Purchase updated.'
          : syncMysqlStock
            ? 'Purchase saved and MySQL variation stock synced.'
            : 'Purchase saved as Ordered. Receive & Confirm Qty in Purchases & Orders to add stock.'
      );
      if (searchParams.get('edit')) setSearchParams({});
      await loadData(selectedProduct.id);
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // --- Supplier-wise Multi-Product Purchase Order Helpers ---
  const poFilteredCatalog = useMemo(() => {
    const q = poProductSearch.trim().toLowerCase();
    if (!q) return catalogProducts;
    return catalogProducts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.variations || []).some((v) => v.variant.toLowerCase().includes(q) || String(v.sku || '').toLowerCase().includes(q))
    );
  }, [catalogProducts, poProductSearch]);

  const togglePoProduct = (prod: CatalogProduct) => {
    setPoDrafts((prev) => {
      const exists = prev.some((d) => Number(d.product.id) === Number(prod.id));
      if (exists) {
        return prev.filter((d) => Number(d.product.id) !== Number(prod.id));
      }
      const last = allPurchases.find((r) => Number(r.product_id) === Number(prod.id));
      return [
        ...prev,
        {
          product: prod,
          orderCode: '',
          variationRows: buildVariationRows(prod),
          ratePerPcs: zeroToEmpty(last ? last.rate_per_pcs || last.unit_cost : prod.purchase_price),
          discountAmount: '',
          discountPctHelper: '',
          cnCourierCost: '',
          weight: '',
          shippingRate: zeroToEmpty(last?.shipping_rate),
          bdTransportTotal: zeroToEmpty(last?.bd_transport_total),
          packagingPerPc: zeroToEmpty(last?.packaging_per_pc),
          platformChargePerPc: zeroToEmpty(last?.platform_charge_per_pc),
          demurrageChargePerPc: zeroToEmpty(last?.demurrage_charge_per_pc),
          finalPrice: zeroToEmpty(last?.final_price),
          supplierBillMode: last?.supplier_bill_mode === 'product_only' ? 'product_only' : 'full_logistics',
          note: '',
        },
      ];
    });
  };

  const updatePoDraft = (productId: number, patch: Partial<PoProductDraft>) => {
    setPoDrafts((prev) => prev.map((d) => (Number(d.product.id) === productId ? { ...d, ...patch } : d)));
  };

  const updatePoVariationQty = (productId: number, varIdx: number, qtyVal: string) => {
    setPoDrafts((prev) =>
      prev.map((d) =>
        Number(d.product.id) === productId
          ? {
              ...d,
              variationRows: d.variationRows.map((vr, idx) => (idx === varIdx ? { ...vr, qty: qtyVal } : vr)),
            }
          : d
      )
    );
  };

  const poComputedLines = useMemo(() => {
    return poDrafts.map((d) => {
      const qtySum = d.variationRows.reduce((s, r) => s + Math.max(0, Math.floor(Number(r.qty) || 0)), 0);
      const c = calculatePurchaseCosts({
        ratePerPcs: Number(d.ratePerPcs) || 0,
        qty: qtySum,
        discountAmount: Number(d.discountAmount) || 0,
        cnCourierCost: Number(d.cnCourierCost) || 0,
        weight: Number(d.weight) || 0,
        shippingRate: Number(d.shippingRate) || 0,
        bdTransportTotal: Number(d.bdTransportTotal) || 0,
        bdTransportPerPc: 0,
        packagingPerPc: Number(d.packagingPerPc) || 0,
        platformChargePerPc: Number(d.platformChargePerPc) || 0,
        demurrageChargePerPc: Number(d.demurrageChargePerPc) || 0,
        finalPrice: Number(d.finalPrice) || 0,
        marketingPct: pricingConfig.marketing_cost_pct,
        profitMargin1Pct: pricingConfig.profit_margin_1_pct,
        profitMargin2Pct: pricingConfig.profit_margin_2_pct,
      });
      const bill = d.supplierBillMode === 'product_only' ? c.supplierBillProductOnly : c.supplierBillFull;
      return { draft: d, qtySum, calc: c, bill };
    });
  }, [poDrafts, pricingConfig]);

  const poTotals = useMemo(() => {
    let totalQty = 0;
    let totalBill = 0;
    let totalSubTotal = 0;
    for (const l of poComputedLines) {
      totalQty += l.qtySum;
      totalBill += l.bill;
      totalSubTotal += l.calc.subTotal;
    }
    return {
      totalQty,
      totalBill: Math.round(totalBill * 100) / 100,
      totalSubTotal: Math.round(totalSubTotal * 100) / 100,
    };
  }, [poComputedLines]);

  const handleSavePurchaseOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplier.trim()) {
      toast('Please select or add a supplier for this Purchase Order.');
      return;
    }
    if (poComputedLines.length === 0) {
      toast('Please check-mark at least one product.');
      return;
    }

    for (const line of poComputedLines) {
      if (line.qtySum <= 0) {
        toast(`Please enter variation quantity for "${line.draft.product.name}".`);
        return;
      }
    }

    // Allocate optional initial advance payment cleanly across checked products
    const totalAdvance =
      initPayMode === 'full'
        ? poTotals.totalBill
        : initPayMode === 'partial'
          ? Math.max(0, Number(initPayAmt) || 0)
          : 0;

    let remainingAdv = totalAdvance;
    const productPayloads = poComputedLines.map((line, idx) => {
      let lineInitPay = 0;
      if (initPayMode === 'full') {
        lineInitPay = line.bill;
      } else if (initPayMode === 'partial' && totalAdvance > 0) {
        if (idx === poComputedLines.length - 1) {
          lineInitPay = Math.max(0, Math.round(remainingAdv * 100) / 100);
        } else {
          const share = poTotals.totalBill > 0 ? Math.round(((totalAdvance * line.bill) / poTotals.totalBill) * 100) / 100 : 0;
          lineInitPay = Math.min(remainingAdv, share);
          remainingAdv = Math.round((remainingAdv - lineInitPay) * 100) / 100;
        }
      }

      return {
        product_id: line.draft.product.id,
        product_name: line.draft.product.name,
        order_code: line.draft.orderCode.trim(),
        items: line.draft.variationRows
          .map((r) => ({
            stock_id: r.stock_id,
            variation: r.variant.trim(),
            sku: r.sku,
            qty: Math.max(0, Math.floor(Number(r.qty) || 0)),
          }))
          .filter((r) => r.qty > 0),
        rate_per_pcs: line.calc.ratePerPcs,
        discount_amount: line.calc.discountAmount,
        supplier_bill_mode: line.draft.supplierBillMode,
        cn_courier_cost: line.calc.cnCourierCost,
        weight: line.calc.weight,
        shipping_rate: line.calc.shippingRate,
        bd_transport_total: line.calc.bdTransportTotal,
        bd_transport_per_pc: line.calc.bdTransportPerPc,
        packaging_per_pc: line.calc.packagingPerPc,
        platform_charge_per_pc: line.calc.platformChargePerPc,
        demurrage_charge_per_pc: line.calc.demurrageChargePerPc,
        marketing_pct: pricingConfig.marketing_cost_pct,
        profit_margin_1_pct: pricingConfig.profit_margin_1_pct,
        profit_margin_2_pct: pricingConfig.profit_margin_2_pct,
        final_price: line.calc.finalPrice,
        note: line.draft.note.trim(),
        initial_payment_amount: lineInitPay,
      };
    });

    setSaving(true);
    try {
      const res = await fetch('/api/purchases/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          po_code: orderCode.trim(),
          supplier: supplier.trim(),
          purchase_date: purchaseDate,
          note: note.trim(),
          products: productPayloads,
          initial_payment_method: initPayMethod,
          initial_payment_date: purchaseDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create Purchase Order');

      toast(`Purchase Order ${data.po?.po_code || ''} saved as Ordered (${productPayloads.length} products).`);
      setPoDrafts([]);
      setOrderCode('');
      setNote('');
      setInitPayMode('unpaid');
      setInitPayAmt('');
      await loadData();
      navigate('/purchases');
    } catch (err: any) {
      toast(`Error: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" iconLeft="chevron_left" onClick={() => navigate('/purchases')}>
          Back to Purchases & Orders
        </Button>
        <div className="flex items-center gap-2">
          {editingBatchId !== null && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => resetCostFieldsForNew(selectedProduct, productHistory)}
            >
              Switch to New Purchase
            </Button>
          )}
          <Button variant="outline" size="sm" iconLeft="receipt_long" onClick={() => navigate('/product-history')}>
            Product History
          </Button>
        </div>
      </div>

      <PageHeader
        title={
          editingBatchId !== null
            ? 'Edit last product purchase'
            : createMode === 'po'
              ? 'Create Purchase Order (Supplier-wise)'
              : 'Single product purchase'
        }
        description={
          createMode === 'po'
            ? 'Select a supplier, check-mark products, enter variation quantities & per-product costs (saved as Ordered; stock syncs on Receive).'
            : 'Calculate landed product cost, profit margins & selling price in SQLite.'
        }
        actions={
          editingBatchId === null && (
            <div className="rounded-xl border border-outline-variant bg-surface px-1">
              <Tabs
                value={createMode}
                onChange={setCreateMode}
                tabs={[
                  { key: 'po', label: 'Supplier Purchase Order', count: poDrafts.length || undefined },
                  { key: 'single', label: 'Single Product' },
                ] as const}
              />
            </div>
          )
        }
      />

      {editingBatchId !== null && (
        <InlineAlert tone="info" title={`Editing latest purchase${orderCode ? ` (${orderCode})` : ''}`}>
          Only the most recent purchase for a product can be edited. Older purchases remain locked in history; changing variation quantities here adjusts MySQL stock by the difference.
        </InlineAlert>
      )}

      {createMode === 'po' && editingBatchId === null ? (
        <form onSubmit={handleSavePurchaseOrder} className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
          {/* Left Column: Supplier Header + Product Checklist + Selected Product Details */}
          <div className="space-y-6 xl:col-span-8">
            <Card className="relative z-30">
              <CardHeader
                icon="store"
                title="1. Supplier & PO details"
                description="Choose supplier, PO code and order date"
              />
              <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-12">
                <Field label="Supplier *" htmlFor="po-sup" className="md:col-span-5">
                  <div className="flex items-center gap-2">
                    <div ref={supplierComboRef} className={cx('relative min-w-0 flex-1', supplierDropdownOpen && 'z-40')}>
                      <button
                        id="po-sup"
                        type="button"
                        aria-haspopup="listbox"
                        aria-expanded={supplierDropdownOpen}
                        onClick={() => setSupplierDropdownOpen((v) => !v)}
                        className="ui-input flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className={cx('truncate', supplier ? 'font-medium text-on-surface' : 'text-on-surface-muted')}>
                          {supplier || 'Select supplier *'}
                        </span>
                        <Icon
                          name="chevron_down"
                          size={16}
                          className={cx('shrink-0 text-on-surface-muted transition-transform duration-150', supplierDropdownOpen && 'rotate-180')}
                        />
                      </button>

                      {supplierDropdownOpen && (
                        <div
                          role="listbox"
                          aria-label="Select supplier"
                          className="animate-pop-in absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-outline-variant bg-surface-raised shadow-lg"
                        >
                          <div className="border-b border-outline-variant p-2">
                            <input
                              ref={supplierSearchRef}
                              type="text"
                              value={supplierSearchQuery}
                              onChange={(e) => {
                                setSupplierSearchQuery(e.target.value);
                                setHighlightedSupplierIdx(0);
                              }}
                              placeholder="Search supplier…"
                              className="ui-input ui-input-sm"
                            />
                          </div>
                          <div className="custom-scrollbar max-h-56 overflow-y-auto p-1">
                            {filteredSuppliers.length === 0 ? (
                              <div className="px-3 py-2.5 text-xs text-on-surface-muted">
                                No suppliers found. Click + to add one.
                              </div>
                            ) : (
                              filteredSuppliers.map((s) => {
                                const selected = supplier.trim().toLowerCase() === s.name.trim().toLowerCase();
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    onClick={() => {
                                      setSupplier(s.name);
                                      setSupplierDropdownOpen(false);
                                    }}
                                    className={cx(
                                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                                      selected ? 'bg-brand font-semibold text-on-brand' : 'text-on-surface hover:bg-surface-hover'
                                    )}
                                  >
                                    <span className="min-w-0 truncate">{s.name}</span>
                                    {s.phone && <span className="shrink-0 tabular-nums text-[11px] opacity-80">{s.phone}</span>}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      iconOnly
                      iconLeft="add"
                      title="Add new supplier"
                      onClick={() => setShowAddSupplierModal(true)}
                      className="h-10 w-10 shrink-0"
                    />
                  </div>
                </Field>

                <Field label="PO Batch Ref (Optional)" htmlFor="po-code" className="md:col-span-3">
                  <input
                    id="po-code"
                    type="text"
                    value={orderCode}
                    onChange={(e) => setOrderCode(e.target.value)}
                    placeholder="Auto e.g. PO-01"
                    className="ui-input ui-kbd-id"
                  />
                </Field>

                <Field label="Order date" htmlFor="po-date" className="md:col-span-4">
                  <input
                    id="po-date"
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="ui-input tabular-nums"
                  />
                </Field>

                <Field label="PO Remark / Note" htmlFor="po-note" className="md:col-span-12">
                  <input
                    id="po-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional supplier order note / tracking reference"
                    className="ui-input"
                  />
                </Field>
              </div>
            </Card>

            {/* Step 2: Check-mark Products */}
            <Card>
              <CardHeader
                icon="list_alt"
                title="2. Check-mark products to include in PO"
                description="Check one or more products below to configure variations, quantities, and per-product costs"
                actions={<Badge tone={poDrafts.length > 0 ? 'primary' : 'neutral'}>{poDrafts.length} checked</Badge>}
              />
              <div className="space-y-3 p-5">
                <SearchInput
                  value={poProductSearch}
                  onChange={setPoProductSearch}
                  placeholder="Search product by name, SKU, or variation…"
                  size="sm"
                />
                {loading ? (
                  <Skeleton className="h-32 w-full" />
                ) : (
                  <div className="custom-scrollbar grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                    {poFilteredCatalog.map((prod) => {
                      const checked = poDrafts.some((d) => Number(d.product.id) === Number(prod.id));
                      return (
                        <label
                          key={prod.id}
                          className={cx(
                            'flex cursor-pointer items-center gap-3 rounded-xl border p-2.5 text-xs transition-colors',
                            checked
                              ? 'border-primary bg-primary-soft/35'
                              : 'border-outline-variant bg-surface hover:bg-surface-hover'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePoProduct(prod)}
                            className="h-4 w-4 shrink-0 accent-primary"
                          />
                          <ProductThumb src={prod.thumbnail_url} alt={prod.name} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-on-surface">{prod.name}</p>
                            <p className="text-[11px] tabular-nums text-on-surface-muted">
                              Stock: {prod.current_stock} · {prod.variations?.length || 1} var
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            {/* Step 3: Per-Product Variation Qty & Costs (F–Z) */}
            {poComputedLines.map((line, lineIdx) => {
              const { draft, qtySum, calc: lc, bill } = line;
              const pid = Number(draft.product.id);
              return (
                <Card key={pid} className="overflow-hidden border-primary/30">
                  <CardHeader
                    icon="inventory_2"
                    title={`${lineIdx + 1}. ${draft.product.name}`}
                    description={`Stock: ${draft.product.current_stock} pcs · Ordered Qty: ${qtySum} pcs`}
                    actions={
                      <div className="flex items-center gap-2">
                        <Badge tone="primary">Cost/Pc: {numFmt(lc.finalPerProductCost)}</Badge>
                        <Badge tone="neutral">Bill: {formatBDT(bill)}</Badge>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          iconOnly
                          iconLeft="close"
                          title="Remove from PO"
                          onClick={() => togglePoProduct(draft.product)}
                          className="hover:!text-error"
                        />
                      </div>
                    }
                  />
                  <div className="space-y-5 p-5">
                    {/* Per-Product Order ID & Note */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <Field label="Product Order ID *" htmlFor={`po-order-id-${pid}`} className="sm:col-span-5">
                        <input
                          id={`po-order-id-${pid}`}
                          type="text"
                          value={draft.orderCode}
                          onChange={(e) => updatePoDraft(pid, { orderCode: e.target.value })}
                          placeholder="e.g. SKY468788"
                          className="ui-input ui-input-sm ui-kbd-id font-semibold"
                        />
                      </Field>
                      <Field label="Product Note / Remark" htmlFor={`po-item-note-${pid}`} className="sm:col-span-7">
                        <input
                          id={`po-item-note-${pid}`}
                          type="text"
                          value={draft.note}
                          onChange={(e) => updatePoDraft(pid, { note: e.target.value })}
                          placeholder="Optional note for this product"
                          className="ui-input ui-input-sm"
                        />
                      </Field>
                    </div>

                    {/* Variation Qty Table */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-on-surface-muted">
                        <span>Variation & Current Stock</span>
                        <span className="text-right">Order Qty (G) *</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {draft.variationRows.map((vr, vIdx) => (
                          <div
                            key={`${vr.stock_id ?? 'std'}-${vIdx}`}
                            className="grid grid-cols-[minmax(0,1fr)_90px] items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="block truncate font-medium text-on-surface">{vr.variant || 'Standard'}</span>
                              <span className="text-[10.5px] tabular-nums text-on-surface-muted">
                                {vr.sku ? `${vr.sku} · ` : ''}Stock: {vr.current_qty}
                              </span>
                            </div>
                            <NumericInput
                              allowDecimal={false}
                              value={vr.qty}
                              onChangeValue={(val) => updatePoVariationQty(pid, vIdx, val)}
                              aria-label={`Order quantity for ${vr.variant || 'Standard'}`}
                              className="ui-input ui-input-sm text-right tabular-nums"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Per-Product F–Z Cost Inputs */}
                    <div className="grid grid-cols-2 gap-3 border-t border-outline-variant pt-4 sm:grid-cols-4 lg:grid-cols-5">
                      <Field label="Rate / Pc (F)" htmlFor={`po-f-${pid}`}>
                        <NumericInput
                          id={`po-f-${pid}`}
                          value={draft.ratePerPcs}
                          onChangeValue={(v) => {
                            const patch: Partial<PoProductDraft> = { ratePerPcs: v };
                            const pctNum = Number(draft.discountPctHelper);
                            if (pctNum > 0) {
                              const nextH = (Number(v) || 0) * qtySum;
                              patch.discountAmount = zeroToEmpty(Math.round((nextH * pctNum) / 100));
                            }
                            updatePoDraft(pid, patch);
                          }}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Offer / Disc (৳)" htmlFor={`po-disc-${pid}`}>
                        <div className="flex items-center gap-1">
                          <NumericInput
                            id={`po-disc-${pid}`}
                            value={draft.discountAmount}
                            onChangeValue={(v) => updatePoDraft(pid, { discountAmount: v, discountPctHelper: '' })}
                            className="ui-input ui-input-sm tabular-nums"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="%"
                            title="Enter offer % (e.g. 7 for 7%) to calculate discount"
                            value={draft.discountPctHelper}
                            onChange={(e) => {
                              const pctStr = cleanNumberText(e.target.value, true);
                              const pctNum = Number(pctStr) || 0;
                              const grossH = (Number(draft.ratePerPcs) || 0) * qtySum;
                              updatePoDraft(pid, {
                                discountPctHelper: pctStr,
                                discountAmount: pctNum > 0 ? zeroToEmpty(Math.round((grossH * pctNum) / 100)) : '',
                              });
                            }}
                            className="ui-input ui-input-sm w-12 shrink-0 text-center tabular-nums"
                          />
                        </div>
                      </Field>
                      <Field label="CN Courier (I)" htmlFor={`po-i-${pid}`}>
                        <NumericInput
                          id={`po-i-${pid}`}
                          value={draft.cnCourierCost}
                          onChangeValue={(v) => updatePoDraft(pid, { cnCourierCost: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Weight kg (J)" htmlFor={`po-j-${pid}`}>
                        <NumericInput
                          id={`po-j-${pid}`}
                          value={draft.weight}
                          onChangeValue={(v) => updatePoDraft(pid, { weight: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Ship Rate (K)" htmlFor={`po-k-${pid}`}>
                        <NumericInput
                          id={`po-k-${pid}`}
                          value={draft.shippingRate}
                          onChangeValue={(v) => updatePoDraft(pid, { shippingRate: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="BD Courier/Trans (O)" htmlFor={`po-o-${pid}`}>
                        <NumericInput
                          id={`po-o-${pid}`}
                          value={draft.bdTransportTotal}
                          onChangeValue={(v) => updatePoDraft(pid, { bdTransportTotal: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Packaging/Pc (P)" htmlFor={`po-p-${pid}`}>
                        <NumericInput
                          id={`po-p-${pid}`}
                          value={draft.packagingPerPc}
                          onChangeValue={(v) => updatePoDraft(pid, { packagingPerPc: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Platform/Pc (R)" htmlFor={`po-r-${pid}`}>
                        <NumericInput
                          id={`po-r-${pid}`}
                          value={draft.platformChargePerPc}
                          onChangeValue={(v) => updatePoDraft(pid, { platformChargePerPc: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Demurrage/Pc (S)" htmlFor={`po-s-${pid}`}>
                        <NumericInput
                          id={`po-s-${pid}`}
                          value={draft.demurrageChargePerPc}
                          onChangeValue={(v) => updatePoDraft(pid, { demurrageChargePerPc: v })}
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      </Field>
                      <Field label="Final Price (Z)" htmlFor={`po-z-${pid}`}>
                        <NumericInput
                          id={`po-z-${pid}`}
                          value={draft.finalPrice}
                          onChangeValue={(v) => updatePoDraft(pid, { finalPrice: v })}
                          className="ui-input ui-input-sm font-bold tabular-nums"
                        />
                      </Field>
                      <Field label="Supplier Bill Formula" htmlFor={`po-bill-mode-${pid}`} className="col-span-2 sm:col-span-2 lg:col-span-3">
                        <select
                          id={`po-bill-mode-${pid}`}
                          value={draft.supplierBillMode}
                          onChange={(e) =>
                            updatePoDraft(pid, {
                              supplierBillMode: e.target.value === 'product_only' ? 'product_only' : 'full_logistics',
                            })
                          }
                          className="ui-input ui-input-sm"
                        >
                          <option value="full_logistics">Full Invoice: Net Product + CN + Ship + BD (SkyBuy)</option>
                          <option value="product_only">Product + CN Courier Only (Net H + I)</option>
                        </select>
                      </Field>
                    </div>

                    {/* Quick Margin & Subtotal Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>Net Prod: <strong>{numFmt(lc.netProductPrice)}</strong></span>
                        <span>Ship Tot (L): <strong>{numFmt(lc.shippingCostTotal)}</strong></span>
                        <span>Mkt/Pc {pricingConfig.marketing_cost_pct}%: <strong>{numFmt(lc.marketingCostPerProduct)}</strong></span>
                        <span>Sub-Total (V): <strong>{numFmt(lc.subTotal)}</strong></span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updatePoDraft(pid, { finalPrice: zeroToEmpty(Math.round(lc.profitMargin25)) })}
                          className="rounded border border-outline-variant bg-surface px-2 py-1 text-[11px] font-semibold hover:border-primary"
                        >
                          {pricingConfig.profit_margin_1_pct}%: {numFmt(lc.profitMargin25)}
                        </button>
                        <button
                          type="button"
                          onClick={() => updatePoDraft(pid, { finalPrice: zeroToEmpty(Math.round(lc.profitMargin28)) })}
                          className="rounded border border-outline-variant bg-surface px-2 py-1 text-[11px] font-semibold hover:border-primary"
                        >
                          {pricingConfig.profit_margin_2_pct}%: {numFmt(lc.profitMargin28)}
                        </button>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Right Column: Sticky PO Totals & Save */}
          <div className="xl:sticky xl:top-[84px] xl:col-span-4">
            <Card>
              <CardHeader
                icon="receipt_long"
                title="Purchase Order summary"
                description="Saved as Ordered — MySQL stock syncs on Receive"
              />
              <div className="space-y-4 p-5">
                <InlineAlert tone="info" title="Two-step stock control">
                  PO saves in SQLite as <strong>Ordered</strong>. MySQL variation stock increases only when you confirm received qty in <strong>Purchases & Orders</strong>.
                </InlineAlert>

                {poComputedLines.length === 0 ? (
                  <p className="text-xs text-on-surface-muted">Check-mark products on the left to build this PO.</p>
                ) : (
                  <div className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs">
                    {poComputedLines.map((l) => (
                      <div key={l.draft.product.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-medium text-on-surface">
                          {l.draft.orderCode.trim() && (
                            <span className="ui-kbd-id mr-1.5 text-[10.5px] font-semibold text-primary">
                              {l.draft.orderCode.trim()}
                            </span>
                          )}
                          {l.draft.product.name}
                        </span>
                        <span className="shrink-0 tabular-nums text-on-surface-variant">
                          {l.qtySum} pcs · {formatBDT(l.bill)}
                        </span>
                      </div>
                    ))}
                    <div className="border-t border-outline-variant pt-2 flex items-center justify-between font-semibold">
                      <span>Total Ordered Qty</span>
                      <span className="tabular-nums">{poTotals.totalQty} pcs</span>
                    </div>
                    <div className="flex items-center justify-between font-semibold text-primary">
                      <span>Supplier Bill (Invoice)</span>
                      <span className="tabular-nums">{formatBDT(poTotals.totalBill)}</span>
                    </div>
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <span>Combined Landed (V)</span>
                      <span className="tabular-nums">{formatBDT(poTotals.totalSubTotal)}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-on-surface">Initial Advance Payment</span>
                    <span className="tabular-nums font-bold text-primary">{formatBDT(poTotals.totalBill)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['unpaid', 'full', 'partial'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setInitPayMode(m)}
                        className={cx(
                          'rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                          initPayMode === m
                            ? 'border-primary bg-primary text-on-primary'
                            : 'border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface'
                        )}
                      >
                        {m === 'unpaid' ? 'Unpaid / Due' : m === 'full' ? 'Paid Full' : 'Partial'}
                      </button>
                    ))}
                  </div>
                  {initPayMode !== 'unpaid' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {initPayMode === 'partial' && (
                        <NumericInput
                          value={initPayAmt}
                          onChangeValue={setInitPayAmt}
                          placeholder="Advance amount"
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      )}
                      <select
                        value={initPayMethod}
                        onChange={(e) => setInitPayMethod(e.target.value)}
                        className={cx('ui-input ui-input-sm', initPayMode === 'full' && 'col-span-2')}
                      >
                        <option value="cash">Cash</option>
                        <option value="bkash">bKash</option>
                        <option value="nagad">Nagad</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="card">Card</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-outline-variant bg-surface-container-low px-5 py-4 sm:flex-row sm:justify-end">
                <Button variant="outline" onClick={() => navigate('/purchases')} disabled={saving}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  iconLeft="save"
                  isLoading={saving}
                  loadingText="Creating PO…"
                  disabled={loading || poDrafts.length === 0 || !supplier.trim()}
                >
                  Create Purchase Order
                </Button>
              </div>
            </Card>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSavePurchase} className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* Left: Product, Variations, and Cost Formula Inputs */}
        <div className="space-y-6 xl:col-span-8">
          <Card className="relative z-30">
            <CardHeader
              icon="inventory_2"
              title="Product & variations"
              description="Select product, Order ID & enter Qty (G) per variation"
              actions={<Badge tone={totalBatchQty > 0 ? 'primary' : 'neutral'}>Qty (G): {totalBatchQty} pcs</Badge>}
            />
            <div className="space-y-5 p-5">
              {loading ? (
                <div className="space-y-3">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                    <Field label="Order ID" htmlFor="pp-order-id" className="md:col-span-4">
                      <input
                        id="pp-order-id"
                        type="text"
                        value={orderCode}
                        onChange={(e) => setOrderCode(e.target.value)}
                        placeholder="e.g. SKY415910 / CS1612"
                        className="ui-input ui-kbd-id"
                      />
                    </Field>

                    <Field label="Product" htmlFor="pp-product" className="md:col-span-8">
                      <div ref={productComboRef} className={cx('relative', productDropdownOpen && 'z-40')}>
                        <button
                          id="pp-product"
                          type="button"
                          aria-haspopup="listbox"
                          aria-expanded={productDropdownOpen}
                          onClick={() => setProductDropdownOpen((v) => !v)}
                          className="ui-input flex w-full items-center justify-between gap-2.5 text-left"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <ProductThumb src={selectedProduct?.thumbnail_url} alt="" size="sm" />
                            <span className="truncate font-medium text-on-surface">
                              {selectedProduct
                                ? `${selectedProduct.name} (Stock: ${selectedProduct.current_stock})`
                                : 'Select a product'}
                            </span>
                          </span>
                          <Icon
                            name="chevron_down"
                            size={16}
                            className={cx('shrink-0 text-on-surface-muted transition-transform duration-150', productDropdownOpen && 'rotate-180')}
                          />
                        </button>

                        {productDropdownOpen && (
                          <div
                            role="listbox"
                            aria-label="Select product"
                            className="animate-pop-in absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-outline-variant bg-surface-raised shadow-lg"
                          >
                            <div className="border-b border-outline-variant p-2">
                              <input
                                ref={productSearchRef}
                                type="text"
                                value={productSearchQuery}
                                onChange={(e) => {
                                  setProductSearchQuery(e.target.value);
                                  setHighlightedProductIdx(0);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    if (filteredCatalogProducts.length > 0) {
                                      setHighlightedProductIdx((i) => Math.min(filteredCatalogProducts.length - 1, i + 1));
                                    }
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    if (filteredCatalogProducts.length > 0) {
                                      setHighlightedProductIdx((i) => Math.max(0, i - 1));
                                    }
                                  } else if (e.key === 'Enter' && filteredCatalogProducts.length > 0) {
                                    e.preventDefault();
                                    const pick = filteredCatalogProducts[highlightedProductIdx] || filteredCatalogProducts[0];
                                    if (pick) handleProductPick(Number(pick.id));
                                  }
                                }}
                                placeholder="Search product by name, variation, or SKU…"
                                aria-label="Search products"
                                className="ui-input ui-input-sm"
                              />
                            </div>
                            <div className="custom-scrollbar max-h-72 overflow-y-auto p-1">
                              {filteredCatalogProducts.length === 0 ? (
                                <p className="px-3 py-3 text-xs text-on-surface-muted">No matching products found</p>
                              ) : (
                                filteredCatalogProducts.map((c, idx) => {
                                  const selected = Number(c.id) === Number(selectedProductId);
                                  const highlighted = idx === highlightedProductIdx;
                                  const varCount = c.variations?.length || 0;
                                  return (
                                    <button
                                      key={c.id}
                                      type="button"
                                      role="option"
                                      aria-selected={selected}
                                      onMouseEnter={() => setHighlightedProductIdx(idx)}
                                      onClick={() => handleProductPick(Number(c.id))}
                                      className={cx(
                                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition-colors',
                                        selected
                                          ? 'bg-brand font-semibold text-on-brand'
                                          : highlighted
                                            ? 'bg-surface-container text-on-surface'
                                            : 'text-on-surface hover:bg-surface-hover'
                                      )}
                                    >
                                      <span className="flex min-w-0 items-center gap-2.5">
                                        <ProductThumb src={c.thumbnail_url} alt={c.name} size="sm" />
                                        <span className="min-w-0">
                                          <span className="block truncate">{c.name}</span>
                                          {varCount > 0 && (
                                            <span className={cx('text-[11px]', selected ? 'text-on-brand/80' : 'text-on-surface-muted')}>
                                              {varCount} {varCount === 1 ? 'variation' : 'variations'}
                                            </span>
                                          )}
                                        </span>
                                      </span>
                                      <span className={cx('shrink-0 tabular-nums text-[11px]', selected ? 'text-on-brand/90' : 'text-on-surface-variant')}>
                                        Stock: {c.current_stock}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </Field>
                  </div>

                  <div className="space-y-2.5 border-t border-outline-variant pt-4">
                    <div className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3">
                      <span className="ui-label !mb-0">Variation</span>
                      <span className="ui-label !mb-0 text-right">Qty (G) *</span>
                    </div>
                    <div className="space-y-2">
                      {variationRows.map((row, idx) => (
                        <div key={`${row.stock_id ?? 'std'}-${idx}`} className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3">
                          {row.editable ? (
                            <input
                              type="text"
                              value={row.variant}
                              onChange={(e) =>
                                setVariationRows((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, variant: e.target.value } : item))
                                )
                              }
                              placeholder="Standard (optional)"
                              aria-label="Variation"
                              className="ui-input"
                            />
                          ) : (
                            <div className="flex min-h-[40px] items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-2 text-sm">
                              <span className="min-w-0 truncate font-medium text-on-surface">
                                {row.variant || 'Standard'}
                                {row.sku && <span className="ml-2 font-mono text-xs font-normal text-on-surface-muted">({row.sku})</span>}
                              </span>
                              <span className="shrink-0 text-xs tabular-nums text-on-surface-variant">Stock: {row.current_qty}</span>
                            </div>
                          )}
                          <NumericInput
                            allowDecimal={false}
                            value={row.qty}
                            onChangeValue={(val) =>
                              setVariationRows((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, qty: val } : item))
                              )
                            }
                            aria-label={`Quantity for ${row.variant || 'Standard'}`}
                            className="ui-input text-right tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </Card>

          {/* Cost & Shipping Sheet Calculation Card */}
          <Card>
            <CardHeader
              icon="analytics"
              title="Cost & shipping calculation"
              description="Matches Google Sheet formulas (F to U) automatically in real time"
            />
            <div className="space-y-6 p-5">
              {/* Group 1: Product & China Shipping */}
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  Product & China Shipping
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <Field label="Product Rate Per Pcs (F)" htmlFor="pp-rate-f">
                    <NumericInput id="pp-rate-f" value={ratePerPcs} onChangeValue={setRatePerPcs} />
                  </Field>
                  <Field label="Offer / Discount (৳)" htmlFor="pp-disc-amt">
                    <div className="flex items-center gap-1">
                      <NumericInput
                        id="pp-disc-amt"
                        value={discountAmount}
                        onChangeValue={(v) => {
                          setDiscountAmount(v);
                          setDiscountPctHelper('');
                        }}
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="%"
                        title="Enter offer % (e.g. 7)"
                        value={discountPctHelper}
                        onChange={(e) => {
                          const pctStr = cleanNumberText(e.target.value, true);
                          const pctNum = Number(pctStr) || 0;
                          const grossH = (Number(ratePerPcs) || 0) * totalBatchQty;
                          setDiscountPctHelper(pctStr);
                          setDiscountAmount(pctNum > 0 ? zeroToEmpty(Math.round((grossH * pctNum) / 100)) : '');
                        }}
                        className="ui-input w-12 shrink-0 text-center tabular-nums"
                      />
                    </div>
                  </Field>
                  <Field label="CN Local Courier (I)" htmlFor="pp-cn-i">
                    <NumericInput id="pp-cn-i" value={cnCourierCost} onChangeValue={setCnCourierCost} />
                  </Field>
                  <Field label="Weight kg (J)" htmlFor="pp-wt-j">
                    <NumericInput id="pp-wt-j" value={weight} onChangeValue={setWeight} />
                  </Field>
                  <Field label="Shipping Rate (K)" htmlFor="pp-ship-k">
                    <NumericInput id="pp-ship-k" value={shippingRate} onChangeValue={setShippingRate} />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-surface-container-low p-3 text-xs sm:grid-cols-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Product Price (H = F×G)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.productPriceTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Net Product (H − Disc)</span>
                    <span className="font-semibold tabular-nums text-success">{numFmt(calc.netProductPrice)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Shipping Total (L = J×K)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.shippingCostTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Shipping / Pc (M)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.shippingCostPerProduct)}</span>
                  </div>
                </div>
              </div>

              {/* Group 2: BD Local, Packaging & Charges */}
              <div className="space-y-3 border-t border-outline-variant pt-5">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-on-surface-muted">
                  BD Local, Packaging, Charges & Marketing
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="BD Transport Total (O)" htmlFor="pp-bd-o">
                    <NumericInput id="pp-bd-o" value={bdTransportTotal} onChangeValue={setBdTransportTotal} />
                  </Field>
                  <Field label="Packaging / Pc (P)" htmlFor="pp-pkg-p">
                    <NumericInput id="pp-pkg-p" value={packagingPerPc} onChangeValue={setPackagingPerPc} />
                  </Field>
                  <Field label="Platform Charge / Pc (R)" htmlFor="pp-plat-r">
                    <NumericInput id="pp-plat-r" value={platformChargePerPc} onChangeValue={setPlatformChargePerPc} />
                  </Field>
                  <Field label="Demurrage / Pc (S)" htmlFor="pp-dem-s">
                    <NumericInput id="pp-dem-s" value={demurrageChargePerPc} onChangeValue={setDemurrageChargePerPc} />
                  </Field>
                </div>
                <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-surface-container-low p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">BD / Pc (N = O/G)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.bdTransportPerPc)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Pkg Total (Q = P×G)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.packagingTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Mkt / Pc {pricingConfig.marketing_cost_pct}% (T)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.marketingCostPerProduct)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-on-surface-variant">Mkt Total (U = T×G)</span>
                    <span className="font-semibold tabular-nums text-on-surface">{numFmt(calc.marketingTotal)}</span>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Right: Pricing Summary, Meta & Save */}
        <div className="xl:sticky xl:top-[84px] xl:col-span-4">
          <Card>
            <CardHeader icon="receipt_long" title="Summary & selling price" description="Final cost, margins (V–Z) & supplier" />
            <div className="space-y-4 p-5">
              {/* Highlighted Cost & Margin Breakdown */}
              <div className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-on-surface-variant">Sub-Total (V)</span>
                  <span className="font-bold tabular-nums text-on-surface">{numFmt(calc.subTotal)}</span>
                </div>
                <div className="flex items-center justify-between border-t border-outline-variant pt-2">
                  <span className="text-xs font-semibold text-primary">Final Per Product Cost (W = V/G)</span>
                  <span className="text-base font-bold tabular-nums text-primary">{numFmt(calc.finalPerProductCost)}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setFinalPrice(zeroToEmpty(Math.round(calc.profitMargin25)))}
                    title={`Click to use ${pricingConfig.profit_margin_1_pct}% margin as Final Price`}
                    className="rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/40"
                  >
                    <span className="block text-[10.5px] font-medium text-on-surface-variant">Margin {pricingConfig.profit_margin_1_pct}% (X)</span>
                    <span className="block text-sm font-bold tabular-nums text-on-surface">{numFmt(calc.profitMargin25)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFinalPrice(zeroToEmpty(Math.round(calc.profitMargin28)))}
                    title={`Click to use ${pricingConfig.profit_margin_2_pct}% margin as Final Price`}
                    className="rounded-lg border border-outline-variant bg-surface px-2.5 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/40"
                  >
                    <span className="block text-[10.5px] font-medium text-on-surface-variant">Margin {pricingConfig.profit_margin_2_pct}% (Y)</span>
                    <span className="block text-sm font-bold tabular-nums text-on-surface">{numFmt(calc.profitMargin28)}</span>
                  </button>
                </div>
              </div>

              <Field label="Final Price (Z) — Target Selling Price" htmlFor="pp-final-z">
                <NumericInput
                  id="pp-final-z"
                  value={finalPrice}
                  onChangeValue={setFinalPrice}
                  className="ui-input text-base font-bold tabular-nums"
                />
              </Field>

              <Field label="Purchase date" htmlFor="pp-date">
                <input id="pp-date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="ui-input tabular-nums" />
              </Field>

              <Field label="Supplier / market" htmlFor="pp-sup">
                <div className="flex items-center gap-2">
                  <div ref={supplierComboRef} className={cx('relative min-w-0 flex-1', supplierDropdownOpen && 'z-40')}>
                    <button
                      id="pp-sup"
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={supplierDropdownOpen}
                      onClick={() => setSupplierDropdownOpen((v) => !v)}
                      className="ui-input flex w-full items-center justify-between gap-2 text-left"
                    >
                      <span className={cx('truncate', supplier ? 'font-medium text-on-surface' : 'text-on-surface-muted')}>
                        {supplier || 'Select supplier (optional)'}
                      </span>
                      <Icon
                        name="chevron_down"
                        size={16}
                        className={cx('shrink-0 text-on-surface-muted transition-transform duration-150', supplierDropdownOpen && 'rotate-180')}
                      />
                    </button>

                    {supplierDropdownOpen && (
                      <div
                        role="listbox"
                        aria-label="Select supplier"
                        className="animate-pop-in absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-outline-variant bg-surface-raised shadow-lg"
                      >
                        <div className="border-b border-outline-variant p-2">
                          <input
                            ref={supplierSearchRef}
                            type="text"
                            value={supplierSearchQuery}
                            onChange={(e) => {
                              setSupplierSearchQuery(e.target.value);
                              setHighlightedSupplierIdx(0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                if (filteredSuppliers.length > 0) {
                                  setHighlightedSupplierIdx((i) => Math.min(filteredSuppliers.length - 1, i + 1));
                                }
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                if (filteredSuppliers.length > 0) {
                                  setHighlightedSupplierIdx((i) => Math.max(0, i - 1));
                                }
                              } else if (e.key === 'Enter' && filteredSuppliers.length > 0) {
                                e.preventDefault();
                                const pick = filteredSuppliers[highlightedSupplierIdx] || filteredSuppliers[0];
                                if (pick) {
                                  setSupplier(pick.name);
                                  setSupplierDropdownOpen(false);
                                }
                              }
                            }}
                            placeholder="Search supplier by name, phone, or market…"
                            aria-label="Search suppliers"
                            className="ui-input ui-input-sm"
                          />
                        </div>
                        <div className="custom-scrollbar max-h-56 overflow-y-auto p-1">
                          {supplier && (
                            <button
                              type="button"
                              onClick={() => {
                                setSupplier('');
                                setSupplierDropdownOpen(false);
                              }}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-on-surface-muted hover:bg-surface-hover"
                            >
                              <span>Clear (Direct Supplier)</span>
                            </button>
                          )}
                          {filteredSuppliers.length === 0 ? (
                            <div className="px-3 py-2.5 text-xs text-on-surface-muted">
                              No suppliers found. Click + to add one.
                            </div>
                          ) : (
                            filteredSuppliers.map((s, idx) => {
                              const selected = supplier.trim().toLowerCase() === s.name.trim().toLowerCase();
                              const highlighted = idx === highlightedSupplierIdx;
                              return (
                                <button
                                  key={s.id}
                                  type="button"
                                  role="option"
                                  aria-selected={selected}
                                  onMouseEnter={() => setHighlightedSupplierIdx(idx)}
                                  onClick={() => {
                                    setSupplier(s.name);
                                    setSupplierDropdownOpen(false);
                                  }}
                                  className={cx(
                                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                                    selected
                                      ? 'bg-brand font-semibold text-on-brand'
                                      : highlighted
                                        ? 'bg-surface-container text-on-surface'
                                        : 'text-on-surface hover:bg-surface-hover'
                                  )}
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate">{s.name}</span>
                                    {s.market && (
                                      <span className={cx('block truncate text-[10.5px]', selected ? 'text-on-brand/80' : 'text-on-surface-muted')}>
                                        {s.market}
                                      </span>
                                    )}
                                  </span>
                                  {s.phone && (
                                    <span className={cx('shrink-0 tabular-nums text-[11px]', selected ? 'text-on-brand/90' : 'text-on-surface-variant')}>
                                      {s.phone}
                                    </span>
                                  )}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    iconOnly
                    iconLeft="add"
                    title="Add new supplier"
                    aria-label="Add new supplier"
                    onClick={() => setShowAddSupplierModal(true)}
                    className="h-10 w-10 shrink-0"
                  />
                </div>
              </Field>

              <Field label="Remark / Note" htmlFor="pp-note">
                <input id="pp-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Shop / batch / remark" className="ui-input" />
              </Field>

              {editingBatchId === null && (
                <div className="space-y-2.5 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-xs">
                  <Field label="Supplier Bill Formula" htmlFor="pp-single-bill-mode">
                    <select
                      id="pp-single-bill-mode"
                      value={supplierBillMode}
                      onChange={(e) =>
                        setSupplierBillMode(e.target.value === 'product_only' ? 'product_only' : 'full_logistics')
                      }
                      className="ui-input ui-input-sm"
                    >
                      <option value="full_logistics">Full Invoice: Net + CN + Ship + BD (SkyBuy)</option>
                      <option value="product_only">Product + CN Courier Only (Net H + I)</option>
                    </select>
                  </Field>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-on-surface">Supplier Payment (Invoice)</span>
                    <span className="tabular-nums font-bold text-primary">
                      {numFmt(
                        supplierBillMode === 'product_only'
                          ? calc.supplierBillProductOnly
                          : calc.supplierBillFull
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['unpaid', 'full', 'partial'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setInitPayMode(m)}
                        className={cx(
                          'rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors',
                          initPayMode === m
                            ? 'border-primary bg-primary text-on-primary'
                            : 'border-outline-variant bg-surface text-on-surface-variant hover:text-on-surface'
                        )}
                      >
                        {m === 'unpaid' ? 'Unpaid / Due' : m === 'full' ? 'Paid Full' : 'Partial'}
                      </button>
                    ))}
                  </div>
                  {initPayMode !== 'unpaid' && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {initPayMode === 'partial' && (
                        <NumericInput
                          value={initPayAmt}
                          onChangeValue={setInitPayAmt}
                          placeholder="Paid amount"
                          className="ui-input ui-input-sm tabular-nums"
                        />
                      )}
                      <select
                        value={initPayMethod}
                        onChange={(e) => setInitPayMethod(e.target.value)}
                        className={cx('ui-input ui-input-sm', initPayMode === 'full' && 'col-span-2')}
                      >
                        <option value="cash">Cash</option>
                        <option value="bkash">bKash</option>
                        <option value="nagad">Nagad</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="card">Card</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              <label className="flex items-start gap-2.5 rounded-lg border border-outline-variant p-3 text-[12.5px] text-on-surface-variant">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={syncMysqlStock}
                  onChange={(e) => setSyncMysqlStock(e.target.checked)}
                  disabled={editingBatchId !== null}
                />
                <span>
                  Receive immediately & add variation quantities to MySQL stock (uncheck to save as Ordered first)
                </span>
              </label>
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-outline-variant bg-surface-container-low px-5 py-4 sm:flex-row sm:justify-end">
              {editingBatchId !== null ? (
                <Button variant="outline" onClick={() => resetCostFieldsForNew(selectedProduct, productHistory)} disabled={saving}>
                  Cancel edit
                </Button>
              ) : (
                <Button variant="outline" onClick={() => navigate('/purchases')} disabled={saving}>
                  Cancel
                </Button>
              )}
              <Button type="submit" variant="primary" iconLeft="save" isLoading={saving} loadingText="Saving…" disabled={loading || !selectedProduct}>
                {editingBatchId !== null ? 'Update last purchase' : 'Save purchase'}
              </Button>
            </div>
          </Card>
        </div>
      </form>
      )}

      {/* Selected Product Complete Purchase History (Read-Only View) */}
      {createMode === 'single' && selectedProduct && (
        <Card className="overflow-hidden">
          <CardHeader
            icon="receipt_long"
            title={`Purchase history — ${selectedProduct.name}`}
            description="Read-only history for this product. Manage orders & payments from Purchases & Orders or Suppliers."
            actions={
              <div className="flex items-center gap-2">
                <Badge tone="neutral">{productHistory.length} {productHistory.length === 1 ? 'record' : 'records'}</Badge>
                <Button type="button" variant="outline" size="xs" onClick={() => navigate(`/product-history/${selectedProduct.id}`)}>
                  Open History Page
                </Button>
              </div>
            }
          />
          <div className="custom-scrollbar overflow-x-auto">
            {productHistory.length === 0 ? (
              <EmptyState
                compact
                icon="inventory_2"
                title="No previous purchases for this product"
                description="Once saved, every restock Order ID and full cost sheet will appear here."
              />
            ) : (
              <table className="ui-table min-w-[1480px] text-xs">
                <thead>
                  <tr>
                    <th>Sl</th>
                    <th>Order ID</th>
                    <th>Date</th>
                    <th>Variations</th>
                    <th className="num">Rate (F)</th>
                    <th className="num">Qty (G)</th>
                    <th className="num">Total (H)</th>
                    <th className="num">CN (I)</th>
                    <th className="num">Wt (J)</th>
                    <th className="num">Ship Rate (K)</th>
                    <th className="num">Ship Tot (L)</th>
                    <th className="num">Ship/Pc (M)</th>
                    <th className="num">BD (N/O)</th>
                    <th className="num">Pkg (P/Q)</th>
                    <th className="num">Plat (R)</th>
                    <th className="num">Dem (S)</th>
                    <th className="num">Mkt/Pc (T)</th>
                    <th className="num">Sub-Total (V)</th>
                    <th className="num">Cost/Pc (W)</th>
                    <th className="num">{pricingConfig.profit_margin_1_pct}% (X)</th>
                    <th className="num">{pricingConfig.profit_margin_2_pct}% (Y)</th>
                    <th className="num">Final (Z)</th>
                    <th>Remark</th>
                  </tr>
                </thead>
                <tbody>
                  {productHistory.map((rec, idx) => {
                    const isEditingThis = editingBatchId === rec.id;
                    const isCancelled = String(rec.status || 'active').toLowerCase() === 'cancelled';
                    const qtyVar = Number(rec.qty_variance || 0);
                    return (
                      <tr
                        key={rec.id}
                        onClick={() => setDetailModalRecord(rec)}
                        title="Click row to view full order & cost details"
                        className={cx(
                          'cursor-pointer transition-colors hover:bg-surface-hover',
                          isEditingThis && 'bg-primary-soft/40',
                          isCancelled && 'opacity-65'
                        )}
                      >
                        <td className="tabular-nums text-on-surface-muted">{productHistory.length - idx}</td>
                        <td className="whitespace-nowrap">
                          <span className={cx('ui-kbd-id font-semibold text-primary', isCancelled && 'line-through text-on-surface-muted')}>
                            {rec.order_code || `#${rec.id}`}
                          </span>
                          {isCancelled && <Badge tone="error" className="ml-1.5">Cancelled</Badge>}
                          {!isCancelled && qtyVar !== 0 && (
                            <Badge tone={qtyVar < 0 ? 'warning' : 'info'} className="ml-1.5">
                              {qtyVar > 0 ? `+${qtyVar}` : qtyVar}
                            </Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap tabular-nums">{rec.purchase_date}</td>
                        <td className="max-w-[200px] truncate" title={rec.variation || 'Standard'}>
                          {rec.variation || 'Standard'}
                        </td>
                        <td className="num">{formatBDT(rec.rate_per_pcs || rec.unit_cost)}</td>
                        <td className="num font-semibold">{rec.qty}</td>
                        <td className="num">{formatBDT(rec.product_price_total)}</td>
                        <td className="num">{formatBDT(rec.cn_courier_cost)}</td>
                        <td className="num">{rec.weight}</td>
                        <td className="num">{formatBDT(rec.shipping_rate)}</td>
                        <td className="num">{formatBDT(rec.shipping_cost_total)}</td>
                        <td className="num">{Number(rec.shipping_cost_per_product || 0).toFixed(2)}</td>
                        <td className="num">{Number(rec.bd_transport_per_pc || 0).toFixed(0)} / {formatBDT(rec.bd_transport_total)}</td>
                        <td className="num">{Number(rec.packaging_per_pc || 0).toFixed(0)} / {formatBDT(rec.packaging_total)}</td>
                        <td className="num">{formatBDT(rec.platform_charge_per_pc)}</td>
                        <td className="num">{formatBDT(rec.demurrage_charge_per_pc)}</td>
                        <td className="num">{Number(rec.marketing_cost_per_product || 0).toFixed(2)}</td>
                        <td className="num font-semibold">{formatBDT(rec.sub_total || rec.total_cost)}</td>
                        <td className="num font-bold text-primary">{numFmt(rec.final_per_product_cost || rec.unit_cost)}</td>
                        <td className="num">{numFmt(rec.profit_margin_25)}</td>
                        <td className="num">{numFmt(rec.profit_margin_28)}</td>
                        <td className="num font-bold text-success">{formatBDT(rec.final_price)}</td>
                        <td className="max-w-[160px] truncate text-on-surface-variant" title={rec.note || ''}>
                          {rec.note || rec.supplier || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}

      {/* Quick Add Supplier Modal */}
      <Modal
        open={showAddSupplierModal}
        onClose={() => !savingSupplier && setShowAddSupplierModal(false)}
        as="form"
        onSubmit={handleQuickAddSupplier}
        size="md"
        title={
          <span className="inline-flex items-center gap-2">
            <Icon name="store" size={18} className="text-primary" />
            <span>Add supplier</span>
          </span>
        }
        description="Save a new supplier to use now and in future purchases."
        footer={
          <>
            <Button variant="outline" onClick={() => setShowAddSupplierModal(false)} disabled={savingSupplier}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" iconLeft="save" isLoading={savingSupplier} loadingText="Saving…">
              Save supplier
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Supplier name" htmlFor="q-sup-name" required>
            <input
              id="q-sup-name"
              type="text"
              required
              value={newSupName}
              onChange={(e) => setNewSupName(e.target.value)}
              placeholder="e.g. Islampur Wholesale"
              className="ui-input"
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Phone" htmlFor="q-sup-phone">
              <input
                id="q-sup-phone"
                type="tel"
                inputMode="tel"
                value={newSupPhone}
                onChange={(e) => setNewSupPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="ui-input tabular-nums"
              />
            </Field>
            <Field label="Market / Area" htmlFor="q-sup-market">
              <input
                id="q-sup-market"
                type="text"
                value={newSupMarket}
                onChange={(e) => setNewSupMarket(e.target.value)}
                placeholder="e.g. Chawkbazar"
                className="ui-input"
              />
            </Field>
          </div>
          <Field label="Address" htmlFor="q-sup-addr">
            <input
              id="q-sup-addr"
              type="text"
              value={newSupAddress}
              onChange={(e) => setNewSupAddress(e.target.value)}
              placeholder="Shop no, road, city"
              className="ui-input"
            />
          </Field>
          <Field label="Note" htmlFor="q-sup-note">
            <input
              id="q-sup-note"
              type="text"
              value={newSupNote}
              onChange={(e) => setNewSupNote(e.target.value)}
              placeholder="Products or payment notes"
              className="ui-input"
            />
          </Field>
        </div>
      </Modal>

      <PurchaseDetailModal
        purchase={detailModalRecord}
        defaultPricing={pricingConfig}
        onClose={() => setDetailModalRecord(null)}
      />
    </div>
  );
}
