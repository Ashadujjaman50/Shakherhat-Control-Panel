import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import { formatBDT } from '../utils/orderHelpers.js';

interface CustomerRecord {
  key: string;
  user_id?: number | null;
  name: string;
  phone: string;
  email?: string;
  address: string;
  city: string;
  orderCount: number;
  totalSpent: number;
}

interface CatalogProduct {
  id: number;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit_price: number;
  current_stock: number;
  variations: { variant: string; sku: string; price: number; qty: number }[];
}

interface CartItem {
  key: string;
  product_id: number;
  name: string;
  variation: string;
  price: number;
  quantity: number;
}

export default function POS() {
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerRecord | null>(null);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustCity, setNewCustCity] = useState('Dhaka');

  const [productQuery, setProductQuery] = useState('');
  const [selectedVariations, setSelectedVariations] = useState<Record<number, string>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discount, setDiscount] = useState<string>('0');
  const [shippingCost, setShippingCost] = useState<string>('60');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'cod' | 'bkash' | 'nagad'>('cod');
  const [courierChoice, setCourierChoice] = useState<'none' | 'pathao' | 'steadfast'>('none');
  const [orderNote, setOrderNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetch(`/api/pos/customers?q=${encodeURIComponent(customerQuery)}`)
        .then((r) => r.json())
        .then((d) => { if (d.customers) setCustomers(d.customers); })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [customerQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetch(`/api/pos/products?q=${encodeURIComponent(productQuery)}`)
        .then((r) => r.json())
        .then((d) => { if (d.products) setProducts(d.products); })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [productQuery]);

  const addToCart = (product: CatalogProduct) => {
    const chosenVarName = selectedVariations[product.id] || product.variations[0]?.variant || 'Standard';
    const matchedVar = product.variations.find((v) => v.variant === chosenVarName);
    const unitPrice = matchedVar && matchedVar.price > 0 ? matchedVar.price : product.unit_price;
    const key = `${product.id}-${chosenVarName}`;

    setCart((prev) => {
      const existing = prev.find((item) => item.key === key);
      if (existing) {
        return prev.map((item) => (item.key === key ? { ...item, quantity: item.quantity + 1 } : item));
      }
      return [
        ...prev,
        {
          key,
          product_id: product.id,
          name: product.name,
          variation: chosenVarName,
          price: unitPrice,
          quantity: 1,
        },
      ];
    });
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.key === key ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const grandTotal = Math.max(0, subtotal - (Number(discount) || 0) + (Number(shippingCost) || 0));

  const handleSaveQuickCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim() || !newCustPhone.trim()) return;
    setSelectedCustomer({
      key: newCustPhone,
      name: newCustName.trim(),
      phone: newCustPhone.trim(),
      address: newCustAddress.trim() || 'POS Counter / Walk-in',
      city: newCustCity.trim() || 'Dhaka',
      orderCount: 0,
      totalSpent: 0,
    });
    setShowNewCustomerForm(false);
    setNewCustName('');
    setNewCustPhone('');
    setNewCustAddress('');
    showToast('Customer attached to POS order!');
  };

  const handleCompletePosOrder = async () => {
    if (!selectedCustomer) {
      showToast('Please select or add a customer first (search by mobile number or name).');
      return;
    }
    if (cart.length === 0) {
      showToast('Please add at least one product to the POS cart.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/pos/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer: selectedCustomer,
          items: cart,
          discount: Number(discount) || 0,
          shipping_cost: Number(shippingCost) || 0,
          payment_method: paymentMethod,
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
      setOrderNote('');
      showToast(`Order #${data.order.code} created in MySQL${courierMsg}!`);
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-4 md:p-5 lg:p-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-lg">
        {/* Left Side: Customer Search + Product Catalog */}
        <div className="xl:col-span-7 space-y-lg">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg shadow-sm space-y-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <div>
                <h3 className="font-headline-md font-bold text-on-surface flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">person_search</span>
                  Customer Lookup (Mobile / Name)
                </h3>
                <p className="text-xs text-on-surface-variant">
                  Live search across MySQL <code className="text-primary">users</code> & past <code className="text-primary">orders</code>
                </p>
              </div>
              <Button
                variant="outline"
                size="xs"
                iconLeft={showNewCustomerForm ? 'close' : 'person_add'}
                onClick={() => setShowNewCustomerForm(!showNewCustomerForm)}
              >
                {showNewCustomerForm ? 'Cancel' : 'New Customer'}
              </Button>
            </div>

            {showNewCustomerForm ? (
              <form onSubmit={handleSaveQuickCustomer} className="grid grid-cols-1 sm:grid-cols-2 gap-sm bg-surface-container-low p-md rounded-xl border border-outline-variant">
                <input type="text" required placeholder="Customer Name *" value={newCustName} onChange={(e) => setNewCustName(e.target.value)} className="bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm" />
                <input type="text" required placeholder="Mobile Number (01XXXXXXXXX) *" value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} className="bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm font-data-mono" />
                <input type="text" placeholder="Full Address" value={newCustAddress} onChange={(e) => setNewCustAddress(e.target.value)} className="bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm" />
                <div className="flex gap-2">
                  <input type="text" placeholder="City" value={newCustCity} onChange={(e) => setNewCustCity(e.target.value)} className="flex-1 bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm" />
                  <Button type="submit" variant="primary" size="sm">Attach</Button>
                </div>
              </form>
            ) : (
              <>
                <div className="relative">
                  <span className="material-symbols-outlined absolute left-3 top-2.5 text-on-surface-variant text-[20px]">search</span>
                  <input
                    type="text"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Type mobile number (e.g. 017...) or customer name..."
                    className="w-full bg-surface border border-outline-variant rounded-lg pl-10 pr-4 py-2 text-sm focus:ring-2 focus:ring-primary"
                  />
                </div>

                {selectedCustomer && (
                  <div className="flex items-center justify-between bg-primary/10 border border-primary/30 rounded-xl p-md">
                    <div>
                      <p className="font-bold text-on-surface flex items-center gap-2">
                        {selectedCustomer.name}
                        <span className="text-xs font-data-mono bg-primary/20 text-primary px-2 py-0.5 rounded-full">
                          {selectedCustomer.phone}
                        </span>
                      </p>
                      <p className="text-xs text-on-surface-variant mt-0.5">
                        {selectedCustomer.address} • Previous Orders: <strong>{selectedCustomer.orderCount}</strong>
                      </p>
                    </div>
                    <Button variant="ghost" size="xs" iconLeft="close" onClick={() => setSelectedCustomer(null)}>
                      Clear
                    </Button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-xs max-h-48 overflow-y-auto custom-scrollbar">
                  {customers.slice(0, 12).map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setSelectedCustomer(c)}
                      className={`text-left p-sm rounded-lg border transition-colors ${
                        selectedCustomer?.key === c.key
                          ? 'border-primary bg-primary/10'
                          : 'border-outline-variant/60 bg-surface hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm truncate">{c.name}</span>
                        <span className="text-[11px] font-data-mono text-primary font-bold">{c.orderCount} orders</span>
                      </div>
                      <p className="text-xs font-data-mono text-on-surface-variant">{c.phone}</p>
                    </button>
                  ))}
                  {customers.length === 0 && (
                    <p className="text-xs text-on-surface-variant col-span-2 py-2">
                      No matching customer found. Click "New Customer" to add walk-in buyer.
                    </p>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg shadow-sm space-y-md">
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <h3 className="font-headline-md font-bold text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">inventory</span>
                Product Catalog ({products.length})
              </h3>
            </div>

            <input
              type="text"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Scan barcode or search product name / SKU..."
              className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-md max-h-[460px] overflow-y-auto custom-scrollbar pr-1">
              {products.map((product) => {
                const chosenVar = selectedVariations[product.id] || product.variations[0]?.variant || 'Standard';
                const activeVarObj = product.variations.find((v) => v.variant === chosenVar);
                const displayPrice = activeVarObj && activeVarObj.price > 0 ? activeVarObj.price : product.unit_price;
                return (
                  <div
                    key={product.id}
                    className="bg-surface border border-outline-variant rounded-xl p-md flex flex-col justify-between gap-sm hover:border-primary/60 transition-colors"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-sm text-on-surface line-clamp-2">{product.name}</h4>
                        <span className={`px-2 py-0.5 rounded text-[11px] font-data-mono font-bold shrink-0 ${
                          product.current_stock > 0 ? 'bg-success/15 text-success' : 'bg-error/15 text-error'
                        }`}>
                          Stock: {product.current_stock}
                        </span>
                      </div>
                      <p className="text-xs text-on-surface-variant font-data-mono mt-0.5">
                        {activeVarObj?.sku || product.sku} • {product.category}
                      </p>
                    </div>

                    <div className="space-y-sm pt-xs">
                      <select
                        value={chosenVar}
                        onChange={(e) => setSelectedVariations((prev) => ({ ...prev, [product.id]: e.target.value }))}
                        className="w-full bg-surface-container-low border border-outline-variant rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        {product.variations.map((v, idx) => (
                          <option key={`${v.variant}-${idx}`} value={v.variant}>
                            {v.variant} ({formatBDT(v.price || product.unit_price)})
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center justify-between">
                        <span className="font-data-mono font-bold text-primary text-base">
                          {formatBDT(displayPrice)}
                        </span>
                        <Button variant="primary" size="xs" iconLeft="add_shopping_cart" onClick={() => addToCart(product)}>
                          Add
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Side: POS Cart & Checkout */}
        <div className="xl:col-span-5">
          <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-lg shadow-sm space-y-md sticky top-20">
            <div className="flex items-center justify-between border-b border-outline-variant pb-md">
              <h3 className="font-headline-md font-bold text-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">shopping_bag</span>
                POS Order Cart
              </h3>
              <span className="text-xs font-data-mono font-bold bg-primary/10 text-primary px-2.5 py-1 rounded-full">
                {cart.reduce((s, i) => s + i.quantity, 0)} Items
              </span>
            </div>

            {cart.length === 0 ? (
              <div className="py-xl text-center text-on-surface-variant text-sm border border-dashed border-outline-variant rounded-xl">
                No items in cart yet. Click "Add" on a product to build an order.
              </div>
            ) : (
              <div className="space-y-sm max-h-64 overflow-y-auto custom-scrollbar pr-1">
                {cart.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-sm p-sm bg-surface rounded-lg border border-outline-variant/60">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm truncate">{item.name}</p>
                      <p className="text-xs text-on-surface-variant">
                        {item.variation} • {formatBDT(item.price)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex items-center border border-outline-variant rounded-md text-xs">
                        <button type="button" onClick={() => updateCartQty(item.key, -1)} className="px-2 py-1 hover:bg-surface-container-high">-</button>
                        <span className="px-2 font-data-mono font-bold">{item.quantity}</span>
                        <button type="button" onClick={() => updateCartQty(item.key, 1)} className="px-2 py-1 hover:bg-surface-container-high">+</button>
                      </div>
                      <span className="font-data-mono font-bold text-sm w-16 text-right">
                        {formatBDT(item.price * item.quantity)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-sm pt-sm border-t border-outline-variant text-sm">
              <div className="grid grid-cols-2 gap-sm">
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Discount (৳)</label>
                  <input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-1.5 font-data-mono" />
                </div>
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Delivery Charge (৳)</label>
                  <input type="number" value={shippingCost} onChange={(e) => setShippingCost(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-1.5 font-data-mono" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-sm">
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Payment Method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-1.5 text-sm">
                    <option value="cod">Cash on Delivery (COD)</option>
                    <option value="cash">Walk-in Cash (Paid)</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-on-surface-variant mb-1">Auto-Book Courier</label>
                  <select value={courierChoice} onChange={(e) => setCourierChoice(e.target.value as any)} className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-1.5 text-sm">
                    <option value="none">Manual / No Courier</option>
                    <option value="pathao">Send to Pathao</option>
                    <option value="steadfast">Send to Steadfast</option>
                  </select>
                </div>
              </div>

              <input type="text" value={orderNote} onChange={(e) => setOrderNote(e.target.value)} placeholder="Order note / delivery instruction..." className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-1.5 text-sm" />
            </div>

            <div className="bg-surface-container-low rounded-xl p-md border border-outline-variant space-y-xs text-sm">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Subtotal</span>
                <span className="font-data-mono">{formatBDT(subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Shipping (+)</span>
                <span className="font-data-mono">{formatBDT(shippingCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Discount (-)</span>
                <span className="font-data-mono text-error">{formatBDT(discount)}</span>
              </div>
              <div className="flex justify-between pt-xs border-t border-outline-variant text-base font-bold">
                <span>Grand Total</span>
                <span className="font-data-mono text-primary">{formatBDT(grandTotal)}</span>
              </div>
            </div>

            <Button variant="primary" size="lg" fullWidth iconLeft="check_circle" isLoading={submitting} loadingText="Creating Order..." onClick={handleCompletePosOrder}>
              Create POS Order ({formatBDT(grandTotal)})
            </Button>
          </section>
        </div>
      </div>

      {toast && (
        <div className="fixed bottom-6 right-6 z-50 bg-surface border border-primary/40 text-on-surface px-md py-sm rounded-xl shadow-xl text-sm font-medium max-w-md">
          {toast}
        </div>
      )}
    </div>
  );
}
