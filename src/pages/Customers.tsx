import React, { useEffect, useState } from 'react';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Avatar, Card, CardHeader, EmptyState, Field, Modal, PageHeader, SearchInput, SegmentedControl, StatusBadge,
  TableSkeleton,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { formatBDT, getLocalDateString } from '../utils/orderHelpers.js';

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
    'প্রিয় {name}, শখেরহাট থেকে আপনার জন্য বিশেষ অফার! আজই অর্ডার করুন আর পান আকর্ষণীয় ডিসকাউন্ট।'
  );
  const [sendingCampaign, setSendingCampaign] = useState(false);
  const { toast } = useFeedback();
  const showToast = (msg: string) => toast(msg);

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
    a.download = `sms_customers_${segment}_${getLocalDateString()}.csv`;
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
      const d = data.dispatch;
      if (d && (d.sent_count > 0 || d.failed_count > 0)) {
        const bal = d.remaining_balance !== null && d.remaining_balance !== undefined ? ` · Balance: ৳${d.remaining_balance}` : '';
        showToast(`SMS campaign (${data.campaign?.status}): ${d.sent_count} sent, ${d.failed_count} failed · Cost: ৳${d.total_cost}${bal}`);
      } else {
        showToast(`SMS campaign (${data.campaign?.status}) saved for ${targetList.length} recipients!`);
      }
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSendingCampaign(false);
    }
  };

  const allSelected = customers.length > 0 && selectedPhones.size === customers.length;
  const smsSegments = Math.max(1, Math.ceil(smsText.length / (/[^\u0000-\u007f]/.test(smsText) ? 70 : 160)));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers & SMS"
        description="A verified phone directory built from real orders — segment it and prepare SMS offer campaigns."
        actions={
          <>
            <Button variant="outline" size="sm" iconLeft="content_copy" onClick={copyPhoneNumbers} disabled={targetList.length === 0}>
              Copy {targetList.length} numbers
            </Button>
            <Button variant="outline" size="sm" iconLeft="download" onClick={exportSmsCsv} disabled={targetList.length === 0}>
              Export CSV
            </Button>
            <Button variant="accent" size="sm" iconLeft="sms" onClick={() => setShowSmsModal(true)} disabled={targetList.length === 0}>
              Compose SMS
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-outline-variant p-4 lg:flex-row lg:items-center lg:justify-between">
          <SegmentedControl
            ariaLabel="Customer segment"
            value={segment}
            onChange={setSegment}
            options={[
              { key: 'delivered', label: 'Delivered orders' },
              { key: 'all', label: 'All customers' },
              { key: 'repeat', label: 'Repeat buyers (2+)' },
              { key: 'cancelled', label: 'Cancelled / returned' },
            ] as const}
          />
          <SearchInput value={search} onChange={setSearch} placeholder="Search phone, name or city" className="lg:w-80" />
        </div>

        {selectedPhones.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant bg-primary-soft/50 px-4 py-2.5 text-[13px]">
            <span className="font-medium text-on-primary-soft dark:text-on-surface">
              {selectedPhones.size} customer{selectedPhones.size > 1 ? 's' : ''} selected — actions apply to the selection
            </span>
            <Button variant="link" size="sm" onClick={() => setSelectedPhones(new Set())}>
              Clear selection
            </Button>
          </div>
        )}

        <div className="custom-scrollbar overflow-x-auto">
          <table className="ui-table min-w-[900px]">
            <thead>
              <tr>
                <th className="w-12 !pr-0">
                  <input type="checkbox" aria-label="Select all customers" checked={allSelected} onChange={(e) => toggleSelectAll(e.target.checked)} />
                </th>
                <th>Customer</th>
                <th>Mobile</th>
                <th>City / address</th>
                <th className="num">Delivered</th>
                <th className="num">Total orders</th>
                <th className="num">Delivered spend</th>
                <th>Last order</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton rows={8} cols={8} />
              ) : (
                customers.map((c) => (
                  <tr key={c.phone} data-selected={selectedPhones.has(c.phone)}>
                    <td className="!pr-0">
                      <input type="checkbox" aria-label={`Select ${c.name}`} checked={selectedPhones.has(c.phone)} onChange={() => toggleOne(c.phone)} />
                    </td>
                    <td>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={c.name} size={28} />
                        <span className="max-w-[200px] truncate font-medium">{c.name}</span>
                      </div>
                    </td>
                    <td>
                      <a href={`tel:${c.phone}`} className="tabular-nums text-primary hover:underline">{c.phone}</a>
                    </td>
                    <td className="max-w-xs truncate text-xs text-on-surface-variant">
                      {c.city !== 'N/A' ? `${c.city} — ` : ''}
                      {c.address}
                    </td>
                    <td className="num font-semibold text-success">{c.deliveredOrders}</td>
                    <td className="num">{c.totalOrders}</td>
                    <td className="num font-semibold">{formatBDT(c.totalSpent)}</td>
                    <td className="whitespace-nowrap tabular-nums text-xs text-on-surface-variant">{c.lastOrderDate || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {!loading && customers.length === 0 && (
            <EmptyState icon="groups" title="No customers match this filter" description="Try another segment or search term." />
          )}
        </div>
        {!loading && customers.length > 0 && (
          <div className="border-t border-outline-variant bg-surface-container-low px-4 py-3 text-[13px] text-on-surface-variant">
            <span className="font-semibold tabular-nums text-on-surface">{customers.length.toLocaleString()}</span> customers in this segment
          </div>
        )}
      </Card>

      {campaigns.length > 0 && (
        <Card>
          <CardHeader title="Recent SMS campaigns" description="Your latest saved and sent campaigns" icon="sms" />
          <ul className="grid grid-cols-1 gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
            {campaigns.slice(0, 6).map((cmp) => (
              <li key={cmp.id} className="flex items-start justify-between gap-3 rounded-xl border border-outline-variant p-4">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-on-surface">{cmp.title}</p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    <span className="tabular-nums">{cmp.recipient_count}</span> recipients · {cmp.segment}
                  </p>
                </div>
                <StatusBadge status={cmp.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Modal
        open={showSmsModal}
        onClose={() => setShowSmsModal(false)}
        size="lg"
        title="Compose SMS campaign"
        description={
          <>
            Sending to <span className="font-semibold tabular-nums text-on-surface">{targetList.length}</span>{' '}
            {selectedPhones.size > 0 ? 'selected customers' : 'customers in this segment'}
          </>
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setShowSmsModal(false)}>Cancel</Button>
            <Button variant="accent" iconLeft="send" isLoading={sendingCampaign} loadingText="Saving…" onClick={handleCreateCampaign}>
              Save & send to {targetList.length}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <div className="space-y-3 md:col-span-3">
            <Field label="Campaign title" htmlFor="sms-title">
              <input id="sms-title" type="text" value={campaignTitle} onChange={(e) => setCampaignTitle(e.target.value)} className="ui-input" />
            </Field>
            <Field
              label="Message"
              htmlFor="sms-text"
              hint={
                <span className="flex flex-wrap justify-between gap-2">
                  <span>
                    Use <code className="ui-code">{'{name}'}</code> to insert the customer's name.
                  </span>
                  <span className="tabular-nums">
                    {smsText.length} chars · {smsSegments} SMS
                  </span>
                </span>
              }
            >
              <textarea
                id="sms-text"
                rows={3}
                lang="bn"
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                className="ui-input font-bangla min-h-[86px] max-h-[180px]"
              />
            </Field>
          </div>
          <div className="flex flex-col md:col-span-2">
            <p className="ui-label">Preview</p>
            <div className="flex-1 rounded-2xl bg-surface-container-low p-3.5">
              <div className="mb-2 flex items-center gap-2 text-xs text-on-surface-variant">
                <Icon name="sms" size={14} />
                To {targetList[0]?.name || 'Customer'}
              </div>
              <p lang="bn" className="font-bangla rounded-2xl rounded-tl-md bg-surface px-3.5 py-2.5 text-[13.5px] text-on-surface shadow-xs ring-1 ring-outline-variant">
                {smsText.replace('{name}', targetList[0]?.name || 'Customer')}
              </p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
