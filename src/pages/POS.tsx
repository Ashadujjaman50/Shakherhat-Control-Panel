import React, { useEffect, useRef, useState } from 'react';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Avatar, Badge, Card, CardHeader, CourierLogo, EmptyState, Field, InlineAlert, KeyValue, Modal, PageHeader, ProductThumb, SearchInput, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { formatBDT } from '../utils/orderHelpers.js';
import { SteadfastRiskCheck } from '../components/SteadfastInsights.js';

interface CustomerRecord {
  key: string;
  user_id?: number | null;
  is_registered?: boolean;
  customer_source?: string;
  name: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  state?: string;
  orderCount: number;
  totalSpent: number;
}

interface CatalogVariant {
  key: string;
  product_id: number;
  stock_id: number | null;
  name: string;
  category: string;
  variant: string;
  sku: string;
  barcode: string;
  price: number;
  original_price: number | null;
  qty: number;
  thumbnail_url?: string | null;
}

interface CartItem {
  key: string;
  product_id: number;
  stock_id?: number | null;
  name: string;
  variation: string;
  price: number;
  quantity: number;
  max_qty: number;
  thumbnail_url?: string | null;
}

const VariantCatalogCard: React.FC<{
  item: CatalogVariant;
  inCartQty: number;
  onSelect: () => void;
}> = ({ item, inCartQty, onSelect }) => {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [item.thumbnail_url]);
  const inStock = item.qty > 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!inStock}
      title={`${item.name}${item.variant ? ` (${item.variant})` : ''} — ${inStock ? `In stock: ${item.qty}` : 'Out of Stock: 0'}`}
      className={cx(
        'group flex flex-col overflow-hidden rounded-xl border text-left transition-[border-color,box-shadow,transform] duration-150',
        inStock
          ? inCartQty > 0
            ? 'border-brand/60 bg-surface shadow-sm ring-1 ring-brand/25'
            : 'border-outline-variant bg-surface hover:border-primary/40 hover:shadow-sm'
          : 'cursor-not-allowed border-outline-variant bg-surface opacity-60'
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-container-low">
        {item.thumbnail_url && !imgFailed ? (
          <img
            src={item.thumbnail_url}
            alt={item.name}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className={cx('h-full w-full object-cover transition-transform duration-200', inStock && 'group-hover:scale-[1.03]')}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-on-surface-muted">
            <Icon name="inventory_2" size={28} />
          </div>
        )}

        <span
          className={cx(
            'absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold leading-tight shadow-xs tabular-nums',
            inStock ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
          )}
        >
          {inStock ? `In stock : ${item.qty}` : 'Out of Stock : 0'}
        </span>

        {inCartQty > 0 && (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold leading-tight text-on-brand shadow-xs tabular-nums">
            {inCartQty}×
          </span>
        )}

        {item.variant && (
          <span className="absolute inset-x-0 bottom-0 truncate bg-amber-400 px-1.5 py-0.5 text-center text-[11px] font-semibold text-slate-950">
            {item.variant}
          </span>
        )}

        {inStock && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/35 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/90 shadow-md">
              <Icon name="add" size={20} strokeWidth={2.5} />
            </span>
          </span>
        )}
      </div>

      <div className="space-y-1 p-2.5">
        <p className="truncate text-xs font-medium text-on-surface">{item.name}</p>
        <div className="flex items-baseline justify-between gap-1.5 text-xs tabular-nums">
          <div className="flex shrink-0 flex-wrap items-baseline gap-1.5">
            {item.original_price && (
              <span className="text-[11px] text-on-surface-muted line-through">{formatBDT(item.original_price)}</span>
            )}
            <span className="font-bold text-on-surface">{formatBDT(item.price)}</span>
          </div>
          {item.sku && (
            <span
              className="min-w-0 truncate text-right font-mono text-[10px] font-medium text-on-surface-muted"
              title={`SKU: ${item.sku}`}
            >
              {item.sku}
            </span>
          )}
        </div>
      </div>
    </button>
  );
};

const SearchableSelect: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: string[];
  allLabel: string;
  ariaLabel: string;
  className?: string;
}> = ({ value, onChange, options, allLabel, ariaLabel, className = '' }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      requestAnimationFrame(() => searchRef.current?.focus());
    }
  }, [open]);

  const trimmed = query.trim().toLowerCase();
  const filteredOptions = trimmed
    ? options.filter((o) => o.toLowerCase().includes(trimmed))
    : options;
  const items: { value: string; label: string }[] = [
    ...(!trimmed || allLabel.toLowerCase().includes(trimmed) ? [{ value: 'all', label: allLabel }] : []),
    ...filteredOptions.map((o) => ({ value: o, label: o })),
  ];

  const handlePick = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className={cx('relative', open && 'z-30', className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="ui-input ui-input-sm flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="truncate">{value === 'all' ? allLabel : value}</span>
        <Icon
          name="chevron_down"
          size={15}
          className={cx('shrink-0 text-on-surface-muted transition-transform duration-150', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="animate-pop-in absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-outline-variant bg-surface-raised shadow-lg"
        >
          <div className="border-b border-outline-variant p-1.5">
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (items.length > 0) setActiveIdx((i) => Math.min(items.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (items.length > 0) setActiveIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && items.length > 0) {
                  e.preventDefault();
                  const pick = items[activeIdx] || items[0];
                  if (pick) handlePick(pick.value);
                }
              }}
              placeholder="Search..."
              aria-label={`Search ${ariaLabel}`}
              className="ui-input ui-input-sm"
            />
          </div>
          <div className="custom-scrollbar max-h-56 overflow-y-auto p-1">
            {items.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-on-surface-muted">No matches found</p>
            ) : (
              items.map((item, idx) => {
                const selected = value === item.value;
                const highlighted = idx === activeIdx;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => handlePick(item.value)}
                    className={cx(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                      selected
                        ? 'bg-brand font-semibold text-on-brand'
                        : highlighted
                          ? 'bg-surface-container text-on-surface'
                          : 'text-on-surface hover:bg-surface-hover'
                    )}
                  >
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default function POS() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [variants, setVariants] = useState<CatalogVariant[]>([]);
  const [totalVariants, setTotalVariants] = useState(0);
  const [hasMoreVariants, setHasMoreVariants] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const catalogEpochRef = useRef(0);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [brands, setBrands] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [inStockOnly, setInStockOnly] = useState(false);

  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [registeredFilterOnly, setRegisteredFilterOnly] = useState(false);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [highlightedCustomerIdx, setHighlightedCustomerIdx] = useState(0);
  const customerComboRef = useRef<HTMLDivElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);
  const [orderSource, setOrderSource] = useState<'walkin' | 'facebook' | 'whatsapp'>('walkin');
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCity, setNewCustCity] = useState('');

  const [productQuery, setProductQuery] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState<string>('0');
  const [shippingCost, setShippingCost] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cod'>('cod');
  const [courierChoice, setCourierChoice] = useState<'none' | 'pathao' | 'steadfast'>('none');
  const [orderNote, setOrderNote] = useState('');
  const [cartDrawer, setCartDrawer] = useState<'none' | 'shipping' | 'discount' | 'note'>('none');
  const cartActionRef = useRef<HTMLDivElement>(null);
  const [showOrderSummary, setShowOrderSummary] = useState(false);

  useEffect(() => {
    if (cartDrawer === 'none') return;
    const onDown = (e: MouseEvent) => {
      if (cartActionRef.current && !cartActionRef.current.contains(e.target as Node)) {
        setCartDrawer('none');
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCartDrawer('none');
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [cartDrawer]);
  const [submitting, setSubmitting] = useState(false);
  const [submittingMethod, setSubmittingMethod] = useState<'cod' | 'cash' | null>(null);
  const { toast } = useFeedback();
  const showToast = (msg: string) => toast(msg);

  useEffect(() => {
    if (!customerDropdownOpen) return;
    const onDown = (e: MouseEvent) => {
      if (customerComboRef.current && !customerComboRef.current.contains(e.target as Node)) {
        setCustomerDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCustomerDropdownOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [customerDropdownOpen]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: customerQuery });
      if (registeredFilterOnly) params.set('registered', '1');
      fetch(`/api/pos/customers?${params.toString()}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.customers) {
            setCustomers(d.customers);
            setHighlightedCustomerIdx(0);
          }
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [customerQuery, registeredFilterOnly]);

  const buildVariantUrl = (offset: number, limit = 25) => {
    const params = new URLSearchParams({
      view: 'variants',
      limit: String(limit),
      offset: String(offset),
    });
    if (productQuery.trim()) params.set('q', productQuery.trim());
    if (selectedCategory !== 'all') params.set('category', selectedCategory);
    if (selectedBrand !== 'all') params.set('brand', selectedBrand);
    if (inStockOnly) params.set('in_stock', '1');
    return `/api/pos/products?${params.toString()}`;
  };

  useEffect(() => {
    const epoch = ++catalogEpochRef.current;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    const timer = setTimeout(() => {
      fetch(buildVariantUrl(0))
        .then((r) => r.json())
        .then((d) => {
          if (catalogEpochRef.current !== epoch) return;
          if (d.variants) {
            setVariants(d.variants);
            setTotalVariants(Number(d.total) || 0);
            setHasMoreVariants(Boolean(d.has_more));
            if (Array.isArray(d.categories)) setCategories(d.categories);
            if (Array.isArray(d.brands)) setBrands(d.brands);
          }
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [productQuery, selectedCategory, selectedBrand, inStockOnly]);

  const handleLoadMoreVariants = async () => {
    if (loadingMoreRef.current || !hasMoreVariants) return;
    const epoch = catalogEpochRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await fetch(buildVariantUrl(variants.length));
      const d = await res.json();
      if (catalogEpochRef.current !== epoch) return;
      if (d.variants) {
        setVariants((prev) => {
          const seen = new Set(prev.map((v) => v.key));
          return [...prev, ...d.variants.filter((v: CatalogVariant) => !seen.has(v.key))];
        });
        setTotalVariants(Number(d.total) || 0);
        setHasMoreVariants(Boolean(d.has_more));
      }
    } catch {
      // ignore
    } finally {
      if (catalogEpochRef.current === epoch) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || !hasMoreVariants || loadingMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          handleLoadMoreVariants();
        }
      },
      { root: null, rootMargin: '250px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreVariants, loadingMore, variants.length, productQuery, selectedCategory, selectedBrand, inStockOnly]);

  const addVariantToCart = (item: CatalogVariant) => {
    if (item.qty <= 0) {
      showToast('Out of stock product cannot be added to cart.');
      return;
    }
    const varLabel = item.variant || 'Standard';
    const cartKey = `${item.product_id}-${varLabel}`;
    const existing = cart.find((c) => c.key === cartKey);
    if (existing && existing.quantity >= item.qty) {
      showToast(`Only ${item.qty} pcs available in stock for ${item.name} (${varLabel}).`);
      return;
    }

    setCart((prev) => {
      const current = prev.find((c) => c.key === cartKey);
      if (current) {
        if (current.quantity >= item.qty) return prev;
        return prev.map((c) => (c.key === cartKey ? { ...c, quantity: c.quantity + 1, max_qty: item.qty } : c));
      }
      return [
        ...prev,
        {
          key: cartKey,
          product_id: item.product_id,
          stock_id: item.stock_id ?? null,
          name: item.name,
          variation: varLabel,
          price: item.price,
          quantity: 1,
          max_qty: item.qty,
          thumbnail_url: item.thumbnail_url || null,
        },
      ];
    });
  };

  const updateCartQty = (key: string, delta: number) => {
    const target = cart.find((i) => i.key === key);
    if (target && delta > 0 && target.quantity >= target.max_qty) {
      showToast(`Only ${target.max_qty} pcs available in stock.`);
      return;
    }
    setCart((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, quantity: Math.min(item.max_qty, item.quantity + delta) } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const removeCartItem = (key: string) => {
    setCart((prev) => prev.filter((item) => item.key !== key));
  };

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const grandTotal = Math.max(0, subtotal - (Number(discount) || 0) + (Number(shippingCost) || 0));

  const getCustomerSourceInfo = (c: CustomerRecord | null) => {
    if (!c) return { key: orderSource, label: orderSource === 'walkin' ? 'Walk-in' : orderSource === 'facebook' ? 'Facebook' : 'WhatsApp' };
    if (c.is_registered || c.customer_source === 'registered') return { key: 'registered', label: 'Registered' };
    const s = String(c.customer_source || '').toLowerCase();
    if (s === 'facebook') return { key: 'facebook', label: 'Facebook' };
    if (s === 'whatsapp') return { key: 'whatsapp', label: 'WhatsApp' };
    if (s === 'web') return { key: 'web', label: 'Website' };
    return { key: 'walkin', label: 'Walk-in' };
  };

  const activeCustomerSource = getCustomerSourceInfo(selectedCustomer);

  const handleSelectRegisteredMode = () => {
    // Source cannot be changed while a customer is already attached
    if (selectedCustomer) return;
    setShowNewCustomerForm(false);
    setRegisteredFilterOnly((prev) => {
      const next = !prev;
      setCustomerDropdownOpen(next);
      return next;
    });
    setTimeout(() => customerInputRef.current?.focus(), 0);
  };

  const selectCustomerFromList = (c: CustomerRecord) => {
    setSelectedCustomer(c);
    setCustomerQuery('');
    setRegisteredFilterOnly(false);
    setCustomerDropdownOpen(false);
    setHighlightedCustomerIdx(0);
  };

  const handleSelectChannel = (channel: 'walkin' | 'facebook' | 'whatsapp') => {
    // Source cannot be changed while a customer is already attached
    if (selectedCustomer) return;
    setRegisteredFilterOnly(false);
    setCustomerDropdownOpen(false);
    if (showNewCustomerForm && orderSource === channel) {
      setShowNewCustomerForm(false);
      return;
    }
    setOrderSource(channel);
    const q = customerQuery.trim();
    if (q) {
      if (/^[+\d\s-]+$/.test(q) && !newCustPhone) setNewCustPhone(q);
      else if (!newCustName) setNewCustName(q);
    }
    setShowNewCustomerForm(true);
  };

  const handleSaveQuickCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim() || !newCustPhone.trim()) return;
    setSelectedCustomer({
      key: newCustPhone,
      is_registered: false,
      customer_source: orderSource,
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: newCustAddress.trim() || 'POS Counter / Walk-in',
      city: newCustCity.trim(),
      orderCount: 0,
      totalSpent: 0,
    });
    setShowNewCustomerForm(false);
    setRegisteredFilterOnly(false);
    setCustomerQuery('');
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    setNewCustCity('');
    showToast('Customer attached to POS order!');
  };

  const handleOpenOrderSummary = () => {
    if (!selectedCustomer) {
      showToast('Please select or add a customer first (search by mobile number or name).');
      return;
    }
    if (cart.length === 0) {
      showToast('Please add at least one product to the POS cart.');
      return;
    }
    setShowOrderSummary(true);
  };

  const handleCompletePosOrder = async (methodOverride?: 'cod' | 'cash') => {
    if (!selectedCustomer) {
      showToast('Please select or add a customer first (search by mobile number or name).');
      return;
    }
    if (cart.length === 0) {
      showToast('Please add at least one product to the POS cart.');
      return;
    }

    const chosenMethod = methodOverride || paymentMethod;
    setPaymentMethod(chosenMethod);
    setSubmitting(true);
    setSubmittingMethod(chosenMethod);
    try {
      const effectiveSource = activeCustomerSource.key;
      const res = await fetch('/api/pos/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: selectedCustomer,
          items: cart,
          discount: Number(discount) || 0,
          shipping_cost: Number(shippingCost) || 0,
          payment_method: chosenMethod,
          order_source: effectiveSource,
          order_note: orderNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed creating POS order');

      let courierMsg = '';
      if (courierChoice === 'pathao') {
        const pRes = await fetch(`/api/orders/${data.order.id}/send-pathao`, { method: 'POST' });
        const pData = await pRes.json();
        courierMsg = pRes.ok ? ` & booked Pathao (${pData.consignment_id})` : ` (Pathao error: ${pData.error})`;
      } else if (courierChoice === 'steadfast') {
        const sRes = await fetch(`/api/orders/${data.order.id}/send-steadfast`, { method: 'POST' });
        const sData = await sRes.json();
        courierMsg = sRes.ok ? ` & booked Steadfast (${sData.consignment?.consignment_id})` : ` (Steadfast error: ${sData.error})`;
      }

      setCart([]);
      setDiscount('0');
      setShippingCost('0');
      setOrderNote('');
      setShowOrderSummary(false);
      try {
        const refreshRes = await fetch(buildVariantUrl(0, Math.max(25, variants.length)));
        const vd = await refreshRes.json();
        if (vd.variants) {
          setVariants(vd.variants);
          setTotalVariants(Number(vd.total) || 0);
          setHasMoreVariants(Boolean(vd.has_more));
        }
      } catch {
        // Non-blocking catalog refresh
      }
      showToast(`Order #${data.order.code} created (${chosenMethod === 'cash' ? 'Cash' : 'COD'})${courierMsg}.`);
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSubmitting(false);
      setSubmittingMethod(null);
    }
  };
  const itemCount = cart.reduce((s, i) => s + i.quantity, 0);
  const isTypingCustomer = customerQuery.trim().length > 0;
  const visibleCustomers = isTypingCustomer ? customers.slice(0, 5) : customers;

  return (
    <div className="space-y-4">
      <div className="min-w-0 space-y-4 md:pr-[340px] lg:pr-[360px] xl:pr-[400px] 2xl:pr-[430px]">
        <PageHeader title="POS & quick order" />

        {/* ---------------- Left: customer + catalog ---------------- */}
        <div className="min-w-0 space-y-5">
          <Card className="relative z-30">
            <CardHeader
              icon="person_search"
              title="Customer"
              description="Search registered or previous customers, or add Walk-in / Facebook / WhatsApp"
              actions={
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { key: 'registered', label: 'Registered' },
                    { key: 'walkin', label: 'Walk-in' },
                    { key: 'facebook', label: 'Facebook' },
                    { key: 'whatsapp', label: 'WhatsApp' },
                  ] as const).map((ch) => {
                    const isLocked = Boolean(selectedCustomer);
                    const active = isLocked
                      ? activeCustomerSource.key === ch.key
                      : ch.key === 'registered'
                        ? registeredFilterOnly && !showNewCustomerForm
                        : showNewCustomerForm && orderSource === ch.key;
                    return (
                      <button
                        key={ch.key}
                        type="button"
                        disabled={isLocked}
                        onClick={() => ch.key === 'registered' ? handleSelectRegisteredMode() : handleSelectChannel(ch.key)}
                        aria-pressed={active}
                        title={isLocked ? 'Customer source is locked to existing record' : undefined}
                        className={cx(
                          'rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors',
                          active
                            ? 'border-brand bg-brand text-on-brand shadow-xs'
                            : 'border-outline-variant bg-surface text-on-surface-variant',
                          !isLocked && !active && 'hover:border-primary/40 hover:text-on-surface',
                          isLocked && !active && 'opacity-50'
                        )}
                      >
                        {ch.label}
                      </button>
                    );
                  })}
                </div>
              }
            />
            <div className="space-y-3 p-4">
              {showNewCustomerForm ? (
                <form onSubmit={handleSaveQuickCustomer} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Field label="Customer name" htmlFor="nc-name" required>
                    <input id="nc-name" type="text" required value={newCustName} onChange={(e) => setNewCustName(e.target.value)} className="ui-input ui-input-sm" placeholder="Full name" />
                  </Field>
                  <Field label="Mobile number" htmlFor="nc-phone" required>
                    <input id="nc-phone" type="tel" inputMode="tel" required value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} className="ui-input ui-input-sm tabular-nums" placeholder="01XXXXXXXXX" />
                  </Field>
                  <Field label="Address" htmlFor="nc-addr">
                    <input id="nc-addr" type="text" value={newCustAddress} onChange={(e) => setNewCustAddress(e.target.value)} className="ui-input ui-input-sm" placeholder="House, road, area" />
                  </Field>
                  <Field label="City" htmlFor="nc-city">
                    <div className="flex gap-2">
                      <input id="nc-city" type="text" value={newCustCity} onChange={(e) => setNewCustCity(e.target.value)} className="ui-input ui-input-sm flex-1" placeholder="City" />
                      <Button type="submit" variant="primary" size="sm" iconLeft="check">
                        Save
                      </Button>
                    </div>
                  </Field>
                </form>
              ) : (
                <>
                  <div ref={customerComboRef} className="relative">
                    <div className="relative flex items-center">
                      <Icon
                        name="search"
                        size={16}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-muted"
                      />
                      <input
                        ref={customerInputRef}
                        type="text"
                        role="combobox"
                        aria-expanded={customerDropdownOpen}
                        aria-autocomplete="list"
                        aria-label="Search customers"
                        value={customerQuery}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomerQuery(val);
                          setCustomerDropdownOpen(true);
                          setHighlightedCustomerIdx(0);
                        }}
                        onFocus={() => {
                          if (customerQuery.trim().length > 0) setCustomerDropdownOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (!customerDropdownOpen) {
                              setCustomerDropdownOpen(true);
                              setHighlightedCustomerIdx(0);
                            } else if (visibleCustomers.length > 0) {
                              setHighlightedCustomerIdx((i) => Math.min(visibleCustomers.length - 1, i + 1));
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (visibleCustomers.length > 0) {
                              setHighlightedCustomerIdx((i) => Math.max(0, i - 1));
                            }
                          } else if (e.key === 'Enter' && customerDropdownOpen && visibleCustomers.length > 0) {
                            e.preventDefault();
                            const pick = visibleCustomers[highlightedCustomerIdx] || visibleCustomers[0];
                            if (pick) selectCustomerFromList(pick);
                          } else if (e.key === 'Escape') {
                            setCustomerDropdownOpen(false);
                          }
                        }}
                        placeholder={registeredFilterOnly ? 'Search registered customer by mobile or name' : 'Mobile number (e.g. 017…) or customer name'}
                        className={cx('ui-input ui-input-sm pl-9', customerQuery ? 'pr-16' : 'pr-11')}
                      />
                      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">
                        {customerQuery && (
                          <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                              setCustomerQuery('');
                              setHighlightedCustomerIdx(0);
                              customerInputRef.current?.focus();
                            }}
                            className="flex h-6 w-6 items-center justify-center rounded text-on-surface-muted transition-colors hover:bg-surface-container hover:text-on-surface"
                          >
                            <Icon name="close" size={14} />
                          </button>
                        )}
                        <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-outline-variant" />
                        <button
                          type="button"
                          aria-label={customerDropdownOpen ? 'Close customer dropdown' : 'Open customer dropdown'}
                          aria-expanded={customerDropdownOpen}
                          onClick={() => {
                            setCustomerDropdownOpen((prev) => {
                              const next = !prev;
                              if (next) {
                                setHighlightedCustomerIdx(0);
                                customerInputRef.current?.focus();
                              }
                              return next;
                            });
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                        >
                          <Icon
                            name="chevron_down"
                            size={16}
                            className={cx('transition-transform duration-150', customerDropdownOpen && 'rotate-180')}
                          />
                        </button>
                      </div>
                    </div>

                    {customerDropdownOpen && (
                      <div
                        role="listbox"
                        className="animate-pop-in custom-scrollbar absolute left-0 right-0 top-full z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-outline-variant bg-surface-raised p-1.5 shadow-lg"
                      >
                        {visibleCustomers.length === 0 ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs text-on-surface-variant">
                            <span>No customer found{customerQuery.trim() ? ` for “${customerQuery.trim()}”` : ''}.</span>
                            <Button
                              variant="outline"
                              size="sm"
                              iconLeft="person_add"
                              onClick={() => handleSelectChannel(orderSource)}
                            >
                              Add as new ({orderSource === 'walkin' ? 'Walk-in' : orderSource === 'facebook' ? 'Facebook' : 'WhatsApp'})
                            </Button>
                          </div>
                        ) : (
                          <div className="divide-y divide-outline-variant/60">
                            {visibleCustomers.map((c, idx) => {
                              const active = selectedCustomer?.key === c.key;
                              const highlighted = idx === highlightedCustomerIdx;
                              const srcInfo = getCustomerSourceInfo(c);
                              return (
                                <button
                                  key={c.key}
                                  type="button"
                                  role="option"
                                  aria-selected={active}
                                  onMouseEnter={() => setHighlightedCustomerIdx(idx)}
                                  onClick={() => selectCustomerFromList(c)}
                                  className={cx(
                                    'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                                    active
                                      ? 'bg-primary-soft/80 text-on-surface'
                                      : highlighted
                                        ? 'bg-surface-container text-on-surface'
                                        : 'hover:bg-surface-hover'
                                  )}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="truncate text-xs font-semibold text-on-surface">{c.name}</span>
                                      <span className="shrink-0 text-[11px] tabular-nums text-on-surface-variant">{c.phone}</span>
                                    </div>
                                    {c.address && (
                                      <p className="truncate text-[11px] text-on-surface-muted">{c.address}</p>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-2 text-right">
                                    <span className="text-[11px] font-medium text-primary">{srcInfo.label}</span>
                                    <span className="text-[11px] tabular-nums text-on-surface-muted">{c.orderCount} orders</span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {selectedCustomer && (
                    <div className="rounded-xl border border-primary/30 bg-primary-soft/60 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar name={selectedCustomer.name} size={32} />
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-on-surface">
                              {selectedCustomer.name}
                              <Badge tone="primary">{selectedCustomer.phone}</Badge>
                              <Badge tone={activeCustomerSource.key === 'registered' ? 'success' : 'neutral'}>{activeCustomerSource.label}</Badge>
                            </p>
                            <p className="truncate text-xs text-on-surface-variant">
                              {selectedCustomer.address} · {selectedCustomer.orderCount} previous orders
                            </p>
                          </div>
                        </div>
                        <Button variant="ghost" size="sm" iconLeft="close" onClick={() => setSelectedCustomer(null)}>
                          Clear
                        </Button>
                      </div>
                      <SteadfastRiskCheck phone={selectedCustomer.phone} compact />
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              icon="inventory"
              title="Product catalog"
              description={`${totalVariants} product variants`}
              actions={
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-on-surface-variant">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="rounded border-outline-variant text-primary focus:ring-primary"
                  />
                  <span>In stock only</span>
                </label>
              }
            />
            <div className="space-y-4 p-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <SearchInput
                  value={productQuery}
                  onChange={setProductQuery}
                  placeholder="Scan barcode or search name / variant / SKU"
                  ariaLabel="Search products"
                  size="sm"
                  className="sm:col-span-6"
                />
                <SearchableSelect
                  ariaLabel="Filter by category"
                  value={selectedCategory}
                  onChange={setSelectedCategory}
                  options={categories}
                  allLabel="All categories"
                  className="sm:col-span-3"
                />
                <SearchableSelect
                  ariaLabel="Filter by brand"
                  value={selectedBrand}
                  onChange={setSelectedBrand}
                  options={brands}
                  allLabel="All brands"
                  className="sm:col-span-3"
                />
              </div>

              {variants.length === 0 ? (
                <EmptyState compact icon="inventory" title="No products found" description="Try another name, variation, SKU, category or brand." />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                    {variants.map((item) => {
                      const cartKey = `${item.product_id}-${item.variant || 'Standard'}`;
                      const inCartQty = cart.find((c) => c.key === cartKey)?.quantity || 0;
                      return (
                        <VariantCatalogCard
                          key={item.key}
                          item={item}
                          inCartQty={inCartQty}
                          onSelect={() => addVariantToCart(item)}
                        />
                      );
                    })}
                  </div>

                  {hasMoreVariants && (
                    <div
                      ref={loadMoreSentinelRef}
                      className="flex min-h-[38px] items-center justify-center gap-2 pt-2 text-xs text-on-surface-muted"
                    >
                      {loadingMore ? (
                        <>
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
                          <span>Loading more products…</span>
                        </>
                      ) : (
                        <span>Scroll for more ({totalVariants - variants.length} remaining)</span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* ---------------- Right: cart & checkout (viewport-fixed on md+) ---------------- */}
      <div
        id="pos-cart"
        className="min-w-0 scroll-mt-20 md:fixed md:bottom-[76px] md:right-5 md:top-[80px] md:z-20 md:w-[320px] lg:bottom-5 lg:right-6 lg:w-[340px] xl:w-[380px] 2xl:w-[410px]"
      >
        <Card className="flex flex-col md:h-full">
          <CardHeader
            icon="shopping_bag"
            title="Order cart"
            className="shrink-0"
            actions={<Badge tone={itemCount > 0 ? 'primary' : 'neutral'}>{itemCount} {itemCount === 1 ? 'item' : 'items'}</Badge>}
          />
          <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
              <div className="flex items-center gap-2">
                <select
                  id="pos-courier"
                  aria-label="Book courier"
                  value={courierChoice}
                  onChange={(e) => setCourierChoice(e.target.value as any)}
                  className="ui-input ui-input-sm flex-1"
                >
                  <option value="none">No courier (manual)</option>
                  <option value="pathao">Send to Pathao</option>
                  <option value="steadfast">Send to Steadfast</option>
                </select>
                <span
                  className={cx(
                    'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg text-on-surface-variant',
                    courierChoice === 'pathao' || courierChoice === 'steadfast'
                      ? 'bg-transparent'
                      : 'border border-outline-variant bg-surface-container-low'
                  )}
                  title="Courier booking"
                >
                  {courierChoice === 'pathao' || courierChoice === 'steadfast' ? (
                    <CourierLogo provider={courierChoice} size={22} />
                  ) : (
                    <Icon name="local_shipping" size={16} />
                  )}
                </span>
              </div>

              {!selectedCustomer && (
                <InlineAlert tone="warning">Select or add a customer before placing order.</InlineAlert>
              )}

              <div className="min-h-0 flex-1">
                {cart.length === 0 ? (
                  <div className="flex h-full min-h-[180px] items-center justify-center rounded-xl border border-dashed border-outline">
                    <EmptyState compact icon="shopping_bag" title="Cart is empty" description="Click any product tile to add it to the order." />
                  </div>
                ) : (
                  <ul className="custom-scrollbar -mx-1 max-h-[340px] divide-y divide-outline-variant overflow-y-auto px-1 md:h-full md:max-h-full">
                    {cart.map((item) => (
                      <li key={item.key} className="flex items-center gap-2.5 py-2.5">
                        <div className="flex flex-col items-center justify-center gap-0.5">
                          <button
                            type="button"
                            disabled={item.quantity >= item.max_qty}
                            onClick={() => updateCartQty(item.key, 1)}
                            aria-label={`Increase quantity of ${item.name}`}
                            className="flex h-5 w-6 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface disabled:opacity-35"
                          >
                            <Icon name="add" size={13} />
                          </button>
                          <span className="text-xs font-semibold tabular-nums text-on-surface">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.key, -1)}
                            aria-label={`Decrease quantity of ${item.name}`}
                            className="flex h-5 w-6 items-center justify-center rounded text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                          >
                            <Icon name="minus" size={13} />
                          </button>
                        </div>

                        <ProductThumb src={item.thumbnail_url} alt={item.name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-medium leading-snug text-on-surface">{item.name}</p>
                          {item.variation && item.variation !== 'Standard' && (
                            <p className="mt-0.5 truncate text-[11px] text-on-surface-variant">{item.variation}</p>
                          )}
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <p className="text-[11px] text-on-surface-variant">
                            {formatBDT(item.price)} x {item.quantity}
                          </p>
                          <p className="text-xs font-bold text-on-surface">{formatBDT(item.price * item.quantity)}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeCartItem(item.key)}
                          aria-label={`Remove ${item.name}`}
                          title="Remove item"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-error/10 text-error transition-colors hover:bg-error/20"
                        >
                          <Icon name="delete" size={13} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-auto space-y-2 border-t border-outline-variant pt-3 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Sub Total</span>
                  <span className="tabular-nums text-on-surface">{formatBDT(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Shipping</span>
                  <span className="tabular-nums text-on-surface">{formatBDT(shippingCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Discount</span>
                  <span className={cx('tabular-nums', Number(discount) > 0 ? 'text-error' : 'text-on-surface')}>
                    {formatBDT(discount)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-outline-variant pt-2.5">
                  <span className="text-base font-semibold text-on-surface">Total</span>
                  <span className="text-xl font-bold tabular-nums tracking-[-0.01em] text-on-surface">{formatBDT(grandTotal)}</span>
                </div>
              </div>

              <div ref={cartActionRef} className="relative pt-1">
                {cartDrawer !== 'none' && (
                  <div className="animate-pop-in absolute bottom-full left-0 right-0 z-30 mb-2 rounded-xl border border-outline-variant bg-surface-raised p-3.5 shadow-lg">
                    {cartDrawer === 'note' ? (
                      <Field label="Order note" htmlFor="pos-note">
                        <input
                          id="pos-note"
                          type="text"
                          autoFocus
                          value={orderNote}
                          onChange={(e) => setOrderNote(e.target.value)}
                          placeholder="Delivery instruction or note (optional)"
                          className="ui-input ui-input-sm"
                        />
                      </Field>
                    ) : (
                      <div>
                        <label className="ui-label" htmlFor={cartDrawer === 'shipping' ? 'pos-shipping' : 'pos-discount'}>
                          {cartDrawer === 'shipping' ? 'Shipping charge' : 'Discount'}
                        </label>
                        <div className="flex h-9 overflow-hidden rounded-lg border border-outline bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
                          <span className="flex items-center pl-3 text-sm text-on-surface-muted">৳</span>
                          <input
                            id={cartDrawer === 'shipping' ? 'pos-shipping' : 'pos-discount'}
                            type="number"
                            inputMode="decimal"
                            min="0"
                            autoFocus
                            value={cartDrawer === 'shipping' ? shippingCost : discount}
                            onChange={(e) =>
                              cartDrawer === 'shipping' ? setShippingCost(e.target.value) : setDiscount(e.target.value)
                            }
                            className="min-w-0 flex-1 bg-transparent px-2 text-sm tabular-nums text-on-surface outline-none"
                          />
                          <span className="flex items-center border-l border-outline-variant bg-surface-container-low px-3 text-xs font-medium text-on-surface-variant">
                            Flat
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCartDrawer((prev) => (prev === 'shipping' ? 'none' : 'shipping'))}
                    aria-expanded={cartDrawer === 'shipping'}
                    className={cx(
                      'inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors',
                      cartDrawer === 'shipping'
                        ? 'border-inverse-surface bg-inverse-surface text-inverse-on-surface'
                        : 'border-outline-variant bg-surface text-on-surface hover:border-outline'
                    )}
                  >
                    <span>Shipping</span>
                    <Icon
                      name="chevron_down"
                      size={14}
                      className={cx('transition-transform duration-150', cartDrawer !== 'shipping' && 'rotate-180')}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartDrawer((prev) => (prev === 'discount' ? 'none' : 'discount'))}
                    aria-expanded={cartDrawer === 'discount'}
                    className={cx(
                      'inline-flex h-10 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors',
                      cartDrawer === 'discount'
                        ? 'border-inverse-surface bg-inverse-surface text-inverse-on-surface'
                        : 'border-outline-variant bg-surface text-on-surface hover:border-outline'
                    )}
                  >
                    <span>Discount</span>
                    <Icon
                      name="chevron_down"
                      size={14}
                      className={cx('transition-transform duration-150', cartDrawer !== 'discount' && 'rotate-180')}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCartDrawer((prev) => (prev === 'note' ? 'none' : 'note'))}
                    aria-expanded={cartDrawer === 'note'}
                    aria-label="Order note"
                    title={orderNote.trim() ? `Order note: ${orderNote}` : 'Order note'}
                    className={cx(
                      'relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors',
                      cartDrawer === 'note'
                        ? 'border-inverse-surface bg-inverse-surface text-inverse-on-surface'
                        : orderNote.trim()
                          ? 'border-primary/40 bg-primary-soft text-primary'
                          : 'border-outline-variant bg-surface text-on-surface-variant hover:border-outline hover:text-on-surface'
                    )}
                  >
                    <Icon name="edit_note" size={17} />
                    {orderNote.trim() && cartDrawer !== 'note' && (
                      <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-brand" />
                    )}
                  </button>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleOpenOrderSummary}
                    disabled={cart.length === 0 || !selectedCustomer}
                    className="h-10 flex-[1.15] px-2.5 text-xs font-semibold"
                  >
                    Place Order
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>

      {/* ---------------- Order Summary Preview Modal ---------------- */}
      <Modal
        open={showOrderSummary && Boolean(selectedCustomer)}
        onClose={() => !submitting && setShowOrderSummary(false)}
        size="xl"
        title="Order Summary"
        description={selectedCustomer ? `${selectedCustomer.name} · ${selectedCustomer.phone} · ${activeCustomerSource.label}` : undefined}
        footer={
          <>
            <Button variant="outline" disabled={submitting} onClick={() => setShowOrderSummary(false)}>
              Close
            </Button>
            <Button
              variant="outline"
              isLoading={submittingMethod === 'cod'}
              disabled={submitting}
              loadingText="Creating…"
              onClick={() => handleCompletePosOrder('cod')}
            >
              COD
            </Button>
            <Button
              variant="primary"
              isLoading={submittingMethod === 'cash'}
              disabled={submitting}
              loadingText="Creating…"
              onClick={() => handleCompletePosOrder('cash')}
              className="!bg-emerald-600 !border-emerald-600 !text-white hover:!bg-emerald-700"
            >
              Cash
            </Button>
          </>
        }
      >
        {selectedCustomer && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
            {/* Left: Ordered items */}
            <div className="md:col-span-6">
              <div className="divide-y divide-outline-variant rounded-xl border border-outline-variant">
                {cart.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3 p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <ProductThumb src={item.thumbnail_url} alt={item.name} size="md" />
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-sm font-medium text-on-surface">{item.name}</p>
                        {item.variation && item.variation !== 'Standard' && (
                          <p className="mt-0.5 text-xs text-on-surface-variant">{item.variation}</p>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-semibold text-on-surface">{formatBDT(item.price * item.quantity)}</p>
                      <p className="text-xs text-on-surface-variant">QTY: {item.quantity}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Customer Info & Order Info */}
            <div className="space-y-4 md:col-span-6">
              <div className="rounded-xl border border-outline-variant p-4">
                <h3 className="mb-2 text-sm font-semibold text-on-surface">Customer Info</h3>
                <div className="divide-y divide-outline-variant">
                  <KeyValue label="Name">{selectedCustomer.name}</KeyValue>
                  <KeyValue label="Email">{selectedCustomer.email || '—'}</KeyValue>
                  <KeyValue label="Phone"><span className="tabular-nums">{selectedCustomer.phone}</span></KeyValue>
                  <KeyValue label="Address">{selectedCustomer.address || '—'}</KeyValue>
                  <KeyValue label="Country">Bangladesh</KeyValue>
                  <KeyValue label="State">{selectedCustomer.state || selectedCustomer.city || '—'}</KeyValue>
                  <KeyValue label="City">{selectedCustomer.city || '—'}</KeyValue>
                  <KeyValue label="Source"><Badge tone={activeCustomerSource.key === 'registered' ? 'success' : 'neutral'}>{activeCustomerSource.label}</Badge></KeyValue>
                </div>
              </div>

              <div className="rounded-xl border border-outline-variant p-4">
                <h3 className="mb-2 text-sm font-semibold text-on-surface">Order Info</h3>
                <div className="divide-y divide-outline-variant">
                  <KeyValue label="Subtotal"><span className="tabular-nums">{formatBDT(subtotal)}</span></KeyValue>
                  <KeyValue label="Shipping"><span className="tabular-nums">{formatBDT(shippingCost)}</span></KeyValue>
                  <KeyValue label="Discount"><span className="tabular-nums">{formatBDT(discount)}</span></KeyValue>
                  <KeyValue label="Courier">
                    {courierChoice === 'none' ? (
                      'Manual'
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        <CourierLogo provider={courierChoice} size={15} />
                        <span>{courierChoice === 'pathao' ? 'Pathao' : 'Steadfast'}</span>
                      </span>
                    )}
                  </KeyValue>
                  <KeyValue label={<span className="text-sm font-bold text-on-surface">Total</span>}>
                    <span className="text-base font-bold tabular-nums text-on-surface">{formatBDT(grandTotal)}</span>
                  </KeyValue>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Below md the cart sits under the catalog — keep the total and a shortcut to it in reach. */}
      {cart.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-30 sm:inset-x-auto sm:right-6 md:hidden">
          <button
            type="button"
            onClick={() => document.getElementById('pos-cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="flex w-full animate-toast-in items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-raised px-4 py-3 text-left shadow-lg sm:w-auto"
          >
            <span className="flex items-center gap-2.5 text-sm font-semibold text-on-surface">
              <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-brand px-1.5 text-xs tabular-nums text-on-brand">{itemCount}</span>
              View cart
            </span>
            <span className="text-sm font-bold tabular-nums text-on-surface">{formatBDT(grandTotal)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
