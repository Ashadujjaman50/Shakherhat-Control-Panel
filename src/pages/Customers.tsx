import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import { formatBDT } from '../utils/orderHelpers.js';

interface CustomerAggregate {
  phone: string;
  name: string;
  address: string;
  city: string;
  totalOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalSpent: number;
  lastOrderDate: string;
}

export default function Customers() {
  const [customers, setCustomers] = useState<CustomerAggregate[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [segment, setSegment] = useState<'all' | 'delivered' | 'repeat' | 'cancelled'>('delivered');
  const [search, setSearch] = useState('');
  const [selectedPhones, setSelectedPhones] = useState<Set<string>>(new Set());
  const [showSmsModal, setShowSmsModal] = useState(false);
  const [campaignTitle, setCampaignTitle] = useState('Special Offer Campaign');
  const [smsText, setSmsText] = useState(
    'প্রিয় {name}, শাখেরহাট থেকে আপনার জন্য বিশেষ অফার! আজই অর্ডার করুন আর পান আকর্ষণীয় ডিসকাউন্ট।'
  );
  const [sendingCampaign, setSendingCampaign] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadDirectory = (seg = segment, q = search) => {
    setLoading(true);
    fetch(`/api/customers/directory?segment=${seg}&q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((d) => {
        setCustomers(d.customers || []);
        setCampaigns(d.campaigns || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadDirectory(segment, search);
    }, 200);
    return () => clearTimeout(timer);
  }, [segment, search]);

  const targetList =
    selectedPhones.size > 0 ? customers.filter((c) => selectedPhones.has(c.phone)) : customers;

  const toggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedPhones(new Set(customers.map((c) => c.phone)));
    } else {
      setSelectedPhones(new Set());
    }
  };

  const toggleOne = (phone: string) => {
    const next = new Set(selectedPhones);
    if (next.has(phone)) next.delete(phone);
    else next.add(phone);
    setSelectedPhones(next);
  };

  const copyPhoneNumbers = async () => {
    const numbers = targetList.map((c) => c.phone).join(', ');
    try {
      await navigator.clipboard.writeText(numbers);
      showToast(`Copied ${targetList.length} phone numbers to clipboard!`);
    } catch {
      showToast('Clipboard blocked — use Export SMS CSV instead.');
    }
  };

  const exportSmsCsv = () => {
    const rows = [
      'name,phone,delivered_orders,total_spent',
      ...targetList.map((c) => `"${c.name}","${c.phone}",${c.deliveredOrders},${c.totalSpent}`),
    ];
    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sms_customers_${segment}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const handleCreateCampaign = async () => {
    setSendingCampaign(true);
    try {
      const res = await fetch('/api/customers/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: campaignTitle,
          segment,
          message_template: smsText,
          recipients: targetList.map((c) => ({ name: c.name, phone: c.phone })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to queue SMS campaign');
      setShowSmsModal(false);
      loadDirectory(segment, search);
      showToast(`SMS campaign (${data.campaign?.status}) saved for ${targetList.length} recipients!`);
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSendingCampaign(false);
    }
  };

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-lg">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div>
          <h2 className="font-headline-lg text-headline-md md:text-headline-lg text-on-surface">
            Customer Phone Directory & SMS Campaigns
          </h2>
          <p className="text-sm text-on-surface-variant">
            Collect verified customer phone numbers from successful orders for promotional SMS blasts
          </p>
        </div>
        <div className="flex flex-wrap gap-sm">
          <Button variant="outline" size="sm" iconLeft="content_copy" onClick={copyPhoneNumbers} disabled={targetList.length === 0}>
            Copy {targetList.length} Numbers
          </Button>
          <Button variant="secondary" size="sm" iconLeft="download" onClick={exportSmsCsv} disabled={targetList.length === 0}>
            Export SMS CSV
          </Button>
          <Button variant="primary" size="sm" iconLeft="sms" onClick={() => setShowSmsModal(true)} disabled={targetList.length === 0}>
            Compose SMS Campaign
          </Button>
        </div>
      </div>

      <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md shadow-sm flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-wrap gap-xs">
          {(
            [
              { key: 'delivered', label: 'Successful Orders (Delivered)' },
              { key: 'all', label: 'All Customers' },
              { key: 'repeat', label: 'Repeat Buyers (2+)' },
              { key: 'cancelled', label: 'Cancelled / Returned' },
            ] as const
          ).map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSegment(s.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                segment === s.key
                  ? 'bg-primary text-on-primary shadow-sm'
                  : 'bg-surface border border-outline-variant text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search phone number, name, or city..."
          className="w-full sm:w-72 bg-surface border border-outline-variant rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-primary"
        />
      </section>

      <section className="bg-surface rounded-xl border border-outline-variant shadow-sm overflow-hidden">
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-theme-table-header border-b border-theme-table-border">
              <tr>
                <th className="p-md text-center w-10">
                  <input
                    type="checkbox"
                    checked={customers.length > 0 && selectedPhones.size === customers.length}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                    className="rounded border-outline-variant text-primary w-4 h-4"
                  />
                </th>
                <th className="p-md font-bold">Customer Name</th>
                <th className="p-md font-bold">Mobile Number</th>
                <th className="p-md font-bold">City / Address</th>
                <th className="p-md font-bold">Delivered</th>
                <th className="p-md font-bold">Total Orders</th>
                <th className="p-md font-bold">Delivered Spend</th>
                <th className="p-md font-bold">Last Order</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr><td colSpan={8} className="p-xl text-center text-on-surface-variant">Loading customer directory...</td></tr>
              ) : customers.map((c) => (
                <tr key={c.phone} className="hover:bg-surface-container-high">
                  <td className="p-md text-center">
                    <input
                      type="checkbox"
                      checked={selectedPhones.has(c.phone)}
                      onChange={() => toggleOne(c.phone)}
                      className="rounded border-outline-variant text-primary w-4 h-4"
                    />
                  </td>
                  <td className="p-md font-bold">{c.name}</td>
                  <td className="p-md font-data-mono font-bold text-primary">{c.phone}</td>
                  <td className="p-md text-xs text-on-surface-variant max-w-xs truncate">{c.city !== 'N/A' ? `${c.city} — ` : ''}{c.address}</td>
                  <td className="p-md font-data-mono text-success font-bold">{c.deliveredOrders}</td>
                  <td className="p-md font-data-mono">{c.totalOrders}</td>
                  <td className="p-md font-data-mono font-bold">{formatBDT(c.totalSpent)}</td>
                  <td className="p-md font-data-mono text-xs">{c.lastOrderDate || '—'}</td>
                </tr>
              ))}
              {!loading && customers.length === 0 && (
                <tr><td colSpan={8} className="p-xl text-center text-on-surface-variant">No customers match this filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {campaigns.length > 0 && (
        <section className="bg-surface-container-lowest border border-outline-variant rounded-xl p-md shadow-sm space-y-sm">
          <h3 className="font-headline-md font-bold text-sm">Recent SMS Campaigns (SQLite Log)</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-sm text-xs">
            {campaigns.slice(0, 6).map((cmp) => (
              <div key={cmp.id} className="p-sm rounded-lg border border-outline-variant bg-surface flex justify-between items-center">
                <div>
                  <p className="font-bold">{cmp.title}</p>
                  <p className="text-on-surface-variant">{cmp.recipient_count} recipients • {cmp.segment}</p>
                </div>
                <span className="px-2 py-0.5 rounded bg-primary/15 text-primary font-bold uppercase">{cmp.status}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {showSmsModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setShowSmsModal(false)} />
          <div className="relative w-full max-w-xl bg-surface rounded-2xl border border-outline-variant shadow-2xl overflow-hidden">
            <div className="p-lg border-b border-outline-variant flex justify-between items-center bg-surface-container-low">
              <h3 className="font-headline-md font-bold">SMS Offer Campaign Composer</h3>
              <Button variant="ghost" size="sm" iconOnly iconLeft="close" onClick={() => setShowSmsModal(false)} />
            </div>
            <div className="p-lg space-y-md text-sm">
              <div className="flex justify-between items-center bg-primary/10 border border-primary/30 p-sm rounded-lg">
                <span>Selected Recipients</span>
                <span className="font-data-mono font-bold text-primary">{targetList.length} customers</span>
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">Campaign Title</label>
                <input
                  type="text"
                  value={campaignTitle}
                  onChange={(e) => setCampaignTitle(e.target.value)}
                  className="w-full bg-surface border border-outline-variant rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-on-surface-variant mb-1">
                  Message Template (Use <code className="text-primary">{'{name}'}</code> for customer name)
                </label>
                <textarea
                  rows={4}
                  value={smsText}
                  onChange={(e) => setSmsText(e.target.value)}
                  className="w-full bg-surface border border-outline-variant rounded-lg p-3 text-sm"
                />
                <p className="text-xs text-on-surface-variant mt-1">
                  Characters: <span className="font-data-mono font-bold">{smsText.length}</span>
                </p>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded-lg p-sm text-xs">
                <p className="font-bold mb-1">Preview ({targetList[0]?.name || 'Customer'}):</p>
                <p className="text-on-surface-variant">{smsText.replace('{name}', targetList[0]?.name || 'Customer')}</p>
              </div>
            </div>
            <div className="p-md bg-surface-container-low border-t border-outline-variant flex justify-end gap-sm">
              <Button variant="secondary" size="sm" onClick={() => setShowSmsModal(false)}>Cancel</Button>
              <Button variant="primary" size="sm" iconLeft="send" isLoading={sendingCampaign} loadingText="Saving..." onClick={handleCreateCampaign}>
                Save / Send Campaign ({targetList.length})
              </Button>
            </div>
          </div>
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
