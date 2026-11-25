import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import {
  Avatar, Badge, Card, CardHeader, EmptyState, Field, InlineAlert, PageHeader, SearchInput, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField, QtyStepper } from '../components/ui/inputs.js';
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
  const { toast } = useFeedback();
  const showToast = (msg: string) => toast(msg);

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
      showToast(`Order #${data.order.code} created${courierMsg}.`);
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSubmitting(false);
    }
  };
  const itemCount = cart.reduce((s, i) => s + i.quantity, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="POS & quick order"
        description="Find a customer by mobile number or name, build the cart and create the order — optionally booking a courier."
      />

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* ---------------- Left: customer + catalog ---------------- */}
        <div className="space-y-6 xl:col-span-7">
          <Card>
            <CardHeader
              icon="person_search"
              title="Customer"
              description="Search registered customers and past order contacts"
              actions={
                <Button
                  variant={showNewCustomerForm ? 'ghost' : 'outline'}
                  size="sm"
                  iconLeft={showNewCustomerForm ? 'close' : 'person_add'}
                  onClick={() => setShowNewCustomerForm(!showNewCustomerForm)}
                >
                  {showNewCustomerForm ? 'Cancel' : 'New customer'}
                </Button>
              }
            />
            <div className="space-y-4 p-5">
              {showNewCustomerForm ? (
                <form onSubmit={handleSaveQuickCustomer} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Customer name" htmlFor="nc-name" required>
                    <input id="nc-name" type="text" required value={newCustName} onChange={(e) => setNewCustName(e.target.value)} className="ui-input" placeholder="Full name" />
                  </Field>
                  <Field label="Mobile number" htmlFor="nc-phone" required>
                    <input id="nc-phone" type="tel" inputMode="tel" required value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)} className="ui-input tabular-nums" placeholder="01XXXXXXXXX" />
                  </Field>
                  <Field label="Address" htmlFor="nc-addr">
                    <input id="nc-addr" type="text" value={newCustAddress} onChange={(e) => setNewCustAddress(e.target.value)} className="ui-input" placeholder="House, road, area" />
                  </Field>
                  <Field label="City" htmlFor="nc-city">
                    <input id="nc-city" type="text" value={newCustCity} onChange={(e) => setNewCustCity(e.target.value)} className="ui-input" />
                  </Field>
                  <div className="flex justify-end sm:col-span-2">
                    <Button type="submit" variant="primary" iconLeft="check">
                      Attach to order
                    </Button>
                  </div>
                </form>
              ) : (
                <>
                  <SearchInput
                    value={customerQuery}
                    onChange={setCustomerQuery}
                    placeholder="Mobile number (e.g. 017…) or customer name"
                    ariaLabel="Search customers"
                  />

                  {selectedCustomer && (
                    <div className="flex items-start justify-between gap-3 rounded-xl border border-primary/30 bg-primary-soft/60 p-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <Avatar name={selectedCustomer.name} size={36} />
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 font-semibold text-on-surface">
                            {selectedCustomer.name}
                            <Badge tone="primary">{selectedCustomer.phone}</Badge>
                          </p>
                          <p className="mt-0.5 text-[13px] text-on-surface-variant">
                            {selectedCustomer.address} · {selectedCustomer.orderCount} previous orders
                          </p>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" iconLeft="close" onClick={() => setSelectedCustomer(null)}>
                        Clear
                      </Button>
                    </div>
                  )}

                  {customers.length === 0 ? (
                    <EmptyState
                      compact
                      icon="person_search"
                      title="No matching customer"
                      description="Check the number, or add them as a new customer."
                      action={
                        <Button variant="outline" size="sm" iconLeft="person_add" onClick={() => setShowNewCustomerForm(true)}>
                          New customer
                        </Button>
                      }
                    />
                  ) : (
                    <div className="custom-scrollbar -mx-1 grid max-h-56 grid-cols-1 gap-2 overflow-y-auto px-1 sm:grid-cols-2">
                      {customers.slice(0, 12).map((c) => {
                        const active = selectedCustomer?.key === c.key;
                        return (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() => setSelectedCustomer(c)}
                            aria-pressed={active}
                            className={cx(
                              'rounded-lg border px-3 py-2.5 text-left transition-colors',
                              active ? 'border-primary/50 bg-primary-soft/60' : 'border-outline-variant bg-surface hover:border-primary/30 hover:bg-surface-hover'
                            )}
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-sm font-medium text-on-surface">{c.name}</span>
                              <span className="shrink-0 text-xs tabular-nums text-on-surface-variant">{c.orderCount} orders</span>
                            </span>
                            <span className="mt-0.5 block text-xs tabular-nums text-on-surface-variant">{c.phone}</span>
                          </button>
                        );
                      })}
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
              description={`${products.length} products`}
            />
            <div className="space-y-4 p-5">
              <SearchInput value={productQuery} onChange={setProductQuery} placeholder="Scan barcode or search product name / SKU" ariaLabel="Search products" />

              {products.length === 0 ? (
                <EmptyState compact icon="inventory" title="No products found" description="Try another name, SKU or barcode." />
              ) : (
                <div className="custom-scrollbar -mx-1 grid max-h-[520px] grid-cols-1 gap-3 overflow-y-auto px-1 pb-1 sm:grid-cols-2">
                  {products.map((product) => {
                    const chosenVar = selectedVariations[product.id] || product.variations[0]?.variant || 'Standard';
                    const activeVarObj = product.variations.find((v) => v.variant === chosenVar);
                    const displayPrice = activeVarObj && activeVarObj.price > 0 ? activeVarObj.price : product.unit_price;
                    const stock = product.current_stock;
                    return (
                      <div
                        key={product.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-outline-variant bg-surface p-4 transition-[border-color,box-shadow] duration-150 hover:border-primary/35 hover:shadow-sm"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-on-surface">{product.name}</h3>
                            {/* Color only when stock needs attention; healthy stock stays neutral. */}
                            <Badge tone={stock <= 0 ? 'error' : stock <= 5 ? 'warning' : 'neutral'} className="shrink-0">
                              {stock <= 0 ? 'Out of stock' : `${stock} in stock`}
                            </Badge>
                          </div>
                          <p className="mt-1 truncate text-xs text-on-surface-variant">
                            <span className="ui-kbd-id">{activeVarObj?.sku || product.sku}</span> · {product.category}
                          </p>
                        </div>

                        <div className="space-y-3">
                          {product.variations.length > 0 && (
                            <select
                              aria-label={`Variation for ${product.name}`}
                              value={chosenVar}
                              onChange={(e) => setSelectedVariations((prev) => ({ ...prev, [product.id]: e.target.value }))}
                              className="ui-input ui-input-sm"
                            >
                              {product.variations.map((v, idx) => (
                                <option key={`${v.variant}-${idx}`} value={v.variant}>
                                  {v.variant} ({formatBDT(v.price || product.unit_price)})
                                </option>
                              ))}
                            </select>
                          )}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-base font-bold tabular-nums text-on-surface">{formatBDT(displayPrice)}</span>
                            <Button variant="outline" size="sm" iconLeft="add" onClick={() => addToCart(product)} aria-label={`Add ${product.name} to cart`}>
                              Add
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* ---------------- Right: cart & checkout ---------------- */}
        <div id="pos-cart" className="scroll-mt-20 xl:sticky xl:top-[88px] xl:col-span-5">
          <Card>
            <CardHeader
              icon="shopping_bag"
              title="Order cart"
              actions={<Badge tone={itemCount > 0 ? 'primary' : 'neutral'}>{itemCount} {itemCount === 1 ? 'item' : 'items'}</Badge>}
            />
            <div className="space-y-5 p-5">
              {!selectedCustomer && (
                <InlineAlert tone="warning">Select or add a customer before creating the order.</InlineAlert>
              )}

              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-outline">
                  <EmptyState compact icon="shopping_bag" title="Cart is empty" description="Use “Add” on a product to start building the order." />
                </div>
              ) : (
                <ul className="custom-scrollbar -mx-1 max-h-72 space-y-2 overflow-y-auto px-1">
                  {cart.map((item) => (
                    <li key={item.key} className="flex items-center gap-3 rounded-lg border border-outline-variant p-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-on-surface">{item.name}</p>
                        <p className="text-xs text-on-surface-variant">
                          {item.variation} · <span className="tabular-nums">{formatBDT(item.price)}</span>
                        </p>
                      </div>
                      <QtyStepper value={item.quantity} onDec={() => updateCartQty(item.key, -1)} onInc={() => updateCartQty(item.key, 1)} label={item.name} />
                      <span className="w-20 text-right text-sm font-semibold tabular-nums text-on-surface">{formatBDT(item.price * item.quantity)}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-2 gap-3 border-t border-outline-variant pt-5">
                <MoneyField id="pos-discount" label="Discount" value={discount} onChange={setDiscount} />
                <MoneyField id="pos-shipping" label="Delivery charge" value={shippingCost} onChange={setShippingCost} />
                <Field label="Payment method" htmlFor="pos-pay">
                  <select id="pos-pay" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as any)} className="ui-input">
                    <option value="cod">Cash on delivery</option>
                    <option value="cash">Walk-in cash (paid)</option>
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                  </select>
                </Field>
                <Field label="Book courier" htmlFor="pos-courier">
                  <select id="pos-courier" value={courierChoice} onChange={(e) => setCourierChoice(e.target.value as any)} className="ui-input">
                    <option value="none">No courier (manual)</option>
                    <option value="pathao">Send to Pathao</option>
                    <option value="steadfast">Send to Steadfast</option>
                  </select>
                </Field>
                <Field label="Order note" htmlFor="pos-note" className="col-span-2">
                  <input id="pos-note" type="text" value={orderNote} onChange={(e) => setOrderNote(e.target.value)} placeholder="Delivery instruction or note (optional)" className="ui-input" />
                </Field>
              </div>

              <div className="space-y-2 rounded-xl bg-surface-container-low p-4 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Subtotal</span>
                  <span className="tabular-nums text-on-surface">{formatBDT(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Delivery</span>
                  <span className="tabular-nums text-on-surface">+ {formatBDT(shippingCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Discount</span>
                  <span className={cx('tabular-nums', Number(discount) > 0 ? 'text-error' : 'text-on-surface')}>− {formatBDT(discount)}</span>
                </div>
                <div className="flex items-baseline justify-between border-t border-outline-variant pt-3">
                  <span className="text-sm font-semibold text-on-surface">Grand total</span>
                  <span className="text-xl font-bold tabular-nums tracking-[-0.01em] text-on-surface">{formatBDT(grandTotal)}</span>
                </div>
              </div>

              <Button
                variant="accent"
                size="lg"
                fullWidth
                iconLeft="check_circle"
                isLoading={submitting}
                loadingText="Creating order…"
                onClick={handleCompletePosOrder}
                disabled={cart.length === 0 || !selectedCustomer}
              >
                Create order · {formatBDT(grandTotal)}
              </Button>
              {cart.length === 0 && (
                <p className="-mt-2 text-center text-xs text-on-surface-variant">Add at least one product to create the order.</p>
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* Below xl the cart sits under a long catalog — keep the total and a shortcut to it in reach. */}
      {cart.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-30 sm:inset-x-auto sm:right-6 lg:bottom-6 xl:hidden">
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
