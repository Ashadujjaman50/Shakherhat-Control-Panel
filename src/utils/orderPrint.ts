import QRCode from 'qrcode';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { formatLocalDateTime, getOrderCourierInfo, parseShippingAddress } from './orderHelpers.js';

export interface PrintSettingsData {
  thermal_width_inch: number;
  business_name: string;
  address: string;
  phone: string;
  email: string;
  footer_note: string;
  logo_data_url: string;
}

const DEFAULT_PRINT_SETTINGS: PrintSettingsData = {
  thermal_width_inch: 3.15,
  business_name: '',
  address: 'Ashuganj, Brahmanbaria',
  phone: '01318140147',
  email: 'shakherhat2024@gmail.com',
  footer_note: 'Thank you for shopping with Shakherhat!',
  logo_data_url: '',
};

async function fetchPrintSettings(): Promise<PrintSettingsData> {
  try {
    const res = await fetch('/api/settings/print');
    const data = await res.json();
    if (res.ok && data?.settings) {
      return {
        thermal_width_inch: Number(data.settings.thermal_width_inch) || DEFAULT_PRINT_SETTINGS.thermal_width_inch,
        business_name: String(data.settings.business_name ?? ''),
        address: String(data.settings.address ?? DEFAULT_PRINT_SETTINGS.address),
        phone: String(data.settings.phone ?? DEFAULT_PRINT_SETTINGS.phone),
        email: String(data.settings.email ?? DEFAULT_PRINT_SETTINGS.email),
        footer_note: String(data.settings.footer_note ?? DEFAULT_PRINT_SETTINGS.footer_note),
        logo_data_url: String(data.settings.logo_data_url ?? ''),
      };
    }
  } catch {
    // Fallback to defaults if settings fetch fails
  }
  return { ...DEFAULT_PRINT_SETTINGS };
}

function escapeHtml(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money2(amount: any): string {
  const num = Number(amount) || 0;
  return `৳${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function computeOrderTotals(order: any, items: any[]) {
  const subTotal = items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  const tax = items.reduce((sum, item) => sum + (Number(item.tax) || 0), 0);
  const shipping = items.reduce((sum, item) => sum + (Number(item.shipping_cost) || 0), 0);
  const coupon = Number(order?.coupon_discount) || 0;
  const grandTotal =
    order?.grand_total !== undefined && order?.grand_total !== null
      ? Number(order.grand_total) || 0
      : Math.max(0, subTotal + tax + shipping - coupon);
  return { subTotal, tax, shipping, coupon, grandTotal };
}

async function waitForDocumentAssets(doc: Document): Promise<void> {
  try {
    if ((doc as any).fonts?.ready) {
      await Promise.race([(doc as any).fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    }
  } catch {
    // ignore font readiness errors
  }

  const imgs = Array.from(doc.images || []).filter((img) => !img.complete);
  if (imgs.length === 0) return;

  await new Promise<void>((resolve) => {
    let pending = imgs.length;
    const onDone = () => {
      pending -= 1;
      if (pending <= 0) resolve();
    };
    imgs.forEach((img) => {
      img.addEventListener('load', onDone, { once: true });
      img.addEventListener('error', onDone, { once: true });
    });
    setTimeout(resolve, 1200);
  });
}

function triggerHiddenIframePrint(html: string, thermalWidthMm?: number, thermalMarginMm = 4) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = thermalWidthMm ? `${thermalWidthMm}mm` : '210mm';
  iframe.style.height = '10px';
  iframe.style.visibility = 'hidden';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  waitForDocumentAssets(doc).then(() => {
    if (thermalWidthMm) {
      const contentPx = Math.max(doc.body?.scrollHeight || 0, doc.documentElement?.scrollHeight || 0);
      const heightMm = Math.max(90, Math.ceil((contentPx * 25.4) / 96) + thermalMarginMm * 2 + 4);
      const pageStyle = doc.getElementById('dynamic-page-style');
      if (pageStyle) {
        pageStyle.textContent = `@page { size: ${thermalWidthMm}mm ${heightMm}mm; margin: ${thermalMarginMm}mm; }`;
      }
    }

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      cleanup();
    }, 120);
  });
}

function formatPaymentTypeLabel(order: any): string {
  const rawPayType = String(order.payment_type || order.payment_details || '').trim().toLowerCase();
  if (rawPayType === 'cash') return 'Cash';
  if (rawPayType === 'cash_on_delivery' || rawPayType === 'cod' || !rawPayType) return 'Cash On Delivery';
  return rawPayType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

async function urlToDataUrl(rawUrl: string): Promise<string> {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:')) return rawUrl;
  try {
    const isExternal = /^https?:\/\//i.test(rawUrl) && !rawUrl.startsWith(window.location.origin);
    const fetchUrl = isExternal
      ? `/api/orders/proxy-image?url=${encodeURIComponent(rawUrl)}`
      : rawUrl;
    const res = await fetch(fetchUrl);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

async function resolveInvoiceLogoDataUrl(ps: PrintSettingsData): Promise<string> {
  if (ps.logo_data_url === 'none') return '';
  if (ps.logo_data_url) return ps.logo_data_url;
  const resolved = await urlToDataUrl(`${window.location.origin}/thermal-logo.png`);
  return resolved || `${window.location.origin}/thermal-logo.png`;
}

async function resolveInvoiceItemThumbnails(items: any[]): Promise<string[]> {
  return Promise.all(items.map((it) => urlToDataUrl(String(it?.thumbnail_url || ''))));
}

function buildA4InvoiceHtml(
  order: any,
  items: any[],
  ps: PrintSettingsData,
  qrDataUrl: string,
  logoUrl: string,
  itemThumbUrls: string[]
): string {
  const shipping = parseShippingAddress(order);
  const totals = computeOrderTotals(order, items);
  const codeText = String(order.code || order.id);
  const fullAddress = [shipping.address !== 'N/A' ? shipping.address : '', shipping.city, shipping.state]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
    .join(', ');
  const dateText = formatLocalDateTime(order.created_at) || '—';
  const businessName = ps.business_name.trim();
  const businessAddress = ps.address.trim() || 'Ashuganj, Brahmanbaria';
  const businessPhone = ps.phone.trim();
  const businessEmail = ps.email.trim();
  const paymentMethodLabel = formatPaymentTypeLabel(order);

  const rowsHtml = items
    .map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const lineTotal = Number(it.price) || 0;
      const unitPrice = lineTotal / qty;
      const thumbSrc = itemThumbUrls[idx] || '';
      const thumbBox = thumbSrc
        ? `<img src="${escapeHtml(thumbSrc)}" alt="" style="width:44px;height:44px;border-radius:6px;border:1px solid #e2e8f0;object-fit:cover;display:block;flex-shrink:0;" />`
        : `<div style="width:44px;height:44px;border-radius:6px;border:1px solid #e2e8f0;background:#f8fafc;flex-shrink:0;"></div>`;
      return `
        <tr>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;color:#475569;vertical-align:middle;">${idx + 1}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;">
            ${thumbBox}
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;">
            <div style="font-weight:700;color:#0f172a;">${escapeHtml(it.product_name || `Product #${it.product_id}`)}</div>
            ${it.variation && it.variation !== 'Standard' ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(it.variation)}</div>` : ''}
            ${it.sku ? `<div style="font-size:11px;color:#64748b;margin-top:1px;">SKU: ${escapeHtml(it.sku)}</div>` : ''}
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:center;vertical-align:middle;">${qty}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap;vertical-align:middle;">${money2(unitPrice)}</td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;white-space:nowrap;vertical-align:middle;">${money2(lineTotal)}</td>
        </tr>
      `;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Invoice - ${escapeHtml(codeText)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; }
  body {
    font-family: Arial, "Nirmala UI", "Noto Sans Bengali", "Vrinda", sans-serif;
    color: #0f172a;
    font-size: 12px;
    line-height: 1.5;
    letter-spacing: normal;
    word-spacing: normal;
  }
</style>
</head>
<body>
  <div style="padding:32px;background:#ffffff;color:#0f172a;">
    <!-- Top Header: Left Logo only, Right INVOICE + Business Info -->
    <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:16px;margin-bottom:20px;border-bottom:1.5px solid #cbd5e1;gap:16px;">
      <div style="display:flex;align-items:center;">
        ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="Logo" style="max-height:70px;max-width:280px;width:auto;display:block;object-fit:contain;" />` : ''}
      </div>
      <div style="text-align:right;">
        <div style="font-size:22px;font-weight:700;letter-spacing:1px;color:#0f172a;margin-bottom:4px;">INVOICE</div>
        ${businessName ? `<div style="font-size:14px;font-weight:700;color:#0f172a;margin-bottom:2px;">${escapeHtml(businessName)}</div>` : ''}
        <div style="color:#475569;">${escapeHtml(businessAddress)}</div>
        ${businessPhone ? `<div style="color:#475569;">Ph: ${escapeHtml(businessPhone)}</div>` : ''}
        ${businessEmail ? `<div style="color:#475569;">Email: ${escapeHtml(businessEmail)}</div>` : ''}
      </div>
    </div>

    <!-- Bill To & Order Details -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px;gap:20px;">
      <div>
        <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:#64748b;margin-bottom:4px;">Bill To</div>
        <div style="font-weight:700;font-size:15px;color:#0f172a;">${escapeHtml(shipping.name)}</div>
        <div style="color:#334155;">${escapeHtml(shipping.phone)}</div>
        <div style="color:#334155;max-width:340px;">${escapeHtml(fullAddress || 'Bangladesh')}</div>
      </div>
      <table style="font-size:12px;min-width:260px;border-collapse:collapse;">
        <tr><td style="color:#64748b;padding:3px 14px 3px 0;">Order # :</td><td style="text-align:right;font-weight:700;color:#4f46e5;">${escapeHtml(codeText)}</td></tr>
        <tr><td style="color:#64748b;padding:3px 14px 3px 0;">Order status :</td><td style="text-align:right;font-weight:600;text-transform:capitalize;">${escapeHtml(order.delivery_status || 'pending')}</td></tr>
        <tr><td style="color:#64748b;padding:3px 14px 3px 0;">Order date :</td><td style="text-align:right;">${escapeHtml(dateText)}</td></tr>
        <tr><td style="color:#64748b;padding:3px 14px 3px 0;">Total amount :</td><td style="text-align:right;font-weight:700;">${money2(totals.grandTotal)}</td></tr>
        <tr><td style="color:#64748b;padding:3px 14px 3px 0;">Payment method :</td><td style="text-align:right;">${escapeHtml(paymentMethodLabel)}</td></tr>
        ${order.order_note ? `<tr><td style="color:#64748b;padding:3px 14px 3px 0;vertical-align:top;">Additional Info :</td><td style="text-align:right;max-width:200px;">${escapeHtml(order.order_note)}</td></tr>` : ''}
      </table>
    </div>

    <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;">
      <thead>
        <tr style="background:#f8fafc;border-bottom:1px solid #cbd5e1;font-size:11px;text-transform:uppercase;color:#334155;">
          <th style="padding:9px 8px;text-align:left;width:36px;">#</th>
          <th style="padding:9px 8px;text-align:left;width:64px;">Photo</th>
          <th style="padding:9px 8px;text-align:left;">Description</th>
          <th style="padding:9px 8px;text-align:center;width:60px;">Qty</th>
          <th style="padding:9px 8px;text-align:right;width:100px;">Price</th>
          <th style="padding:9px 8px;text-align:right;width:110px;">Total</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <!-- Bottom: Left QR Code, Right Totals -->
    <div style="margin-top:22px;display:flex;justify-content:space-between;align-items:center;gap:20px;">
      <div style="padding-left:4px;">
        ${qrDataUrl ? `<img src="${qrDataUrl}" alt="Order QR" style="width:106px;height:106px;display:block;border:1px solid #e2e8f0;padding:5px;border-radius:6px;background:#ffffff;" />` : ''}
      </div>
      <table style="min-width:240px;font-size:12px;border-collapse:collapse;">
        <tr><td style="padding:4px 18px 4px 0;font-weight:600;">Sub Total :</td><td style="text-align:right;">${money2(totals.subTotal)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;font-weight:600;">Tax :</td><td style="text-align:right;">${money2(totals.tax)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;font-weight:600;">Shipping :</td><td style="text-align:right;">${money2(totals.shipping)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;font-weight:600;">Coupon :</td><td style="text-align:right;">${money2(totals.coupon)}</td></tr>
        <tr><td style="padding:8px 18px 4px 0;font-weight:700;font-size:14px;border-top:1.5px solid #cbd5e1;">Total :</td><td style="text-align:right;font-weight:700;font-size:16px;border-top:1.5px solid #cbd5e1;">${money2(totals.grandTotal)}</td></tr>
      </table>
    </div>

    ${ps.footer_note.trim() ? `<div style="margin-top:28px;padding-top:12px;border-top:1px dashed #cbd5e1;text-align:center;font-size:11px;color:#64748b;">${escapeHtml(ps.footer_note)}</div>` : ''}
  </div>
</body>
</html>`;
}

export async function printOrderDocument(
  order: any,
  items: any[],
  mode: 'invoice' | 'thermal' | 'shipping_label'
) {
  const [ps, qrDataUrl] = await Promise.all([
    fetchPrintSettings(),
    QRCode.toDataURL(String(order.code || order.id), { width: 140, margin: 1 }).catch(() => ''),
  ]);
  const shipping = parseShippingAddress(order);
  const courier = getOrderCourierInfo(order);
  const totals = computeOrderTotals(order, items);
  const codeText = String(order.code || order.id);
  const fullAddress = [shipping.address !== 'N/A' ? shipping.address : '', shipping.city, shipping.state]
    .filter(Boolean)
    .filter((v, idx, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === idx)
    .join(', ');
  const dateText = formatLocalDateTime(order.created_at) || '—';

  if (mode === 'thermal') {
    const widthInch = Math.min(8.5, Math.max(1.5, Number(ps.thermal_width_inch) || 3.15));
    const paperWidthMm = Math.round(widthInch * 25.4 * 10) / 10;
    const isNarrow = paperWidthMm <= 58;
    const marginMm = isNarrow ? 2.5 : 4;
    const bodyWidthMm = Math.max(38, Math.round((paperWidthMm - marginMm * 2) * 10) / 10);
    const baseFontPx = isNarrow ? 9.5 : 11;
    const logoMaxWidthMm = Math.max(30, Math.round((bodyWidthMm - 8) * 10) / 10);
    const logoMaxHeightPx = isNarrow ? 28 : 38;
    const qrPx = isNarrow ? 58 : 72;

    const logoUrl = ps.logo_data_url === 'none' ? '' : (ps.logo_data_url || `${window.location.origin}/thermal-logo.png`);
    const paymentTypeLabel = formatPaymentTypeLabel(order);

    const itemRows = items
      .map((it) => {
        const qty = Math.max(1, Number(it.quantity) || 1);
        const total = Number(it.price) || 0;
        const unit = total / qty;
        const variation = it.variation && it.variation !== 'Standard' ? String(it.variation) : '';
        const skuPart = it.sku ? `(${String(it.sku)})` : '';
        const subLine = [variation, skuPart].filter(Boolean).join(' ');
        return `
          <tr>
            <td style="padding:4px 4px 4px 0;border-bottom:1px dashed #cbd5e1;vertical-align:top;">
              <div style="font-weight:600;">${escapeHtml(it.product_name || `Product #${it.product_id}`)}</div>
              ${subLine ? `<div style="font-size:${isNarrow ? 8.5 : 10}px;color:#475569;margin-top:1px;">${escapeHtml(subLine)}</div>` : ''}
            </td>
            <td style="padding:4px 4px;text-align:center;border-bottom:1px dashed #cbd5e1;vertical-align:top;white-space:nowrap;">(${qty}*${unit.toFixed(0)})</td>
            <td style="padding:4px 0;text-align:right;border-bottom:1px dashed #cbd5e1;vertical-align:top;font-weight:600;white-space:nowrap;">${total.toFixed(0)}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Thermal Invoice - ${escapeHtml(codeText)}</title>
<style id="dynamic-page-style">
  @page { size: ${paperWidthMm}mm 140mm; margin: ${marginMm}mm; }
</style>
<style>
  html, body { margin: 0; padding: 0; background: #fff; }
  body { font-family: Arial, sans-serif; width: ${bodyWidthMm}mm; margin: 0 auto; color: #0f172a; font-size: ${baseFontPx}px; line-height: 1.4; }
</style>
</head>
<body>
  <div style="text-align:center;border-bottom:1px dashed #64748b;padding-bottom:7px;margin-bottom:7px;">
    ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="Logo" style="max-height:${logoMaxHeightPx}px;max-width:${logoMaxWidthMm}mm;width:auto;margin:0 auto 4px;display:block;object-fit:contain;" />` : ''}
    ${ps.business_name.trim() ? `<div style="font-size:${isNarrow ? 12 : 14}px;font-weight:700;">${escapeHtml(ps.business_name)}</div>` : ''}
    ${ps.address.trim() ? `<div style="font-size:${isNarrow ? 9 : 10.5}px;color:#475569;">${escapeHtml(ps.address)}</div>` : ''}
    ${ps.phone.trim() ? `<div style="font-size:${isNarrow ? 9 : 10.5}px;color:#475569;">Ph: ${escapeHtml(ps.phone)}</div>` : ''}
    ${ps.email.trim() ? `<div style="font-size:${isNarrow ? 8.5 : 10}px;color:#475569;">Email: ${escapeHtml(ps.email)}</div>` : ''}
    <div style="margin-top:4px;font-weight:700;">THERMAL INVOICE</div>
  </div>
  <div style="margin-bottom:7px;font-size:${baseFontPx}px;">
    <div><strong>Order #:</strong> ${escapeHtml(codeText)}</div>
    <div><strong>Date:</strong> ${escapeHtml(dateText)}</div>
    <div style="border-top:1px dashed #94a3b8;margin:5px 0;"></div>
    <div><strong>Customer:</strong> ${escapeHtml(shipping.name)}</div>
    <div><strong>Phone:</strong> ${escapeHtml(shipping.phone)}</div>
    ${fullAddress ? `<div><strong>Address:</strong> ${escapeHtml(fullAddress)}</div>` : ''}
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:${baseFontPx}px;">
    <thead>
      <tr style="border-top:1px solid #0f172a;border-bottom:1px solid #0f172a;">
        <th style="text-align:left;padding:4px 4px 4px 0;">Item</th>
        <th style="text-align:center;padding:4px 4px;white-space:nowrap;">(Qty*Price)</th>
        <th style="text-align:right;padding:4px 0;white-space:nowrap;">Amount</th>
      </tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>
  <div style="margin-top:7px;font-size:${baseFontPx}px;">
    <div style="display:flex;justify-content:space-between;"><span>Sub Total:</span><span>${money2(totals.subTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;"><span>Shipping:</span><span>${money2(totals.shipping)}</span></div>
    <div style="display:flex;justify-content:space-between;"><span>Discount:</span><span>${money2(totals.coupon)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:${isNarrow ? 12 : 14}px;font-weight:700;border-top:1px solid #0f172a;margin-top:4px;padding-top:4px;">
      <span>TOTAL:</span><span>${money2(totals.grandTotal)}</span>
    </div>
    <div style="margin-top:4px;"><strong>Payment:</strong> ${escapeHtml(String(order.payment_status || 'unpaid').toUpperCase())} (${escapeHtml(paymentTypeLabel)})</div>
  </div>
  ${qrDataUrl ? `<div style="text-align:center;margin-top:8px;"><img src="${qrDataUrl}" style="width:${qrPx}px;height:${qrPx}px;" /></div>` : ''}
  ${ps.footer_note.trim() ? `<div style="text-align:center;margin-top:7px;font-size:${isNarrow ? 8.5 : 10}px;color:#475569;">${escapeHtml(ps.footer_note)}</div>` : ''}
</body>
</html>`;
    triggerHiddenIframePrint(html, paperWidthMm, marginMm);
    return;
  }

  if (mode === 'shipping_label') {
    const totalQty = items.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1), 0);
    const isPaid = String(order.payment_status || '').toLowerCase() === 'paid';
    const isCash =
      String(order.payment_type || '').toLowerCase() === 'cash' ||
      String(order.payment_details || '').toLowerCase() === 'cash';
    const amountLabel = isCash
      ? `CASH: ${money2(totals.grandTotal)}`
      : isPaid
        ? `PAID: ${money2(totals.grandTotal)}`
        : `COD: ${money2(totals.grandTotal)}`;
    const sellerName = ps.business_name.trim() || 'Shakherhat.com';
    const sellerAddress = ps.address.trim() || 'Ashuganj, Brahmanbaria, Bangladesh';
    const courierProviderLower = String(courier.provider || '').trim().toLowerCase();
    const courierLogoUrl =
      courierProviderLower === 'pathao'
        ? `${window.location.origin}/pathao-logo.png`
        : courierProviderLower === 'steadfast'
          ? `${window.location.origin}/steadfast-logo.png`
          : '';

    const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Shipping Label - ${escapeHtml(codeText)}</title>
<style>
  @page { size: 100mm 150mm; margin: 6mm; }
  body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; font-size: 12px; }
  .box { border: 2px solid #0f172a; border-radius: 6px; padding: 12px; max-width: 360px; margin: 0 auto; }
</style>
</head>
<body>
  <div class="box">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a;padding-bottom:8px;margin-bottom:10px;">
      <div>
        <div style="font-size:16px;font-weight:800;">${escapeHtml(sellerName)}</div>
        <div style="font-size:10px;color:#475569;">${escapeHtml(sellerAddress)}</div>
      </div>
      <div style="text-align:right;">
        <div style="display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;padding:3px 8px;border:1px solid #0f172a;border-radius:4px;background:transparent;">
          ${courierLogoUrl ? `<img src="${courierLogoUrl}" alt="${escapeHtml(courier.provider)}" style="width:14px;height:14px;object-fit:contain;background:transparent;display:block;" />` : ''}
          <span>${escapeHtml(courier.provider === 'Unassigned' ? 'DELIVERY' : courier.provider.toUpperCase())}</span>
        </div>
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <div style="font-size:10px;color:#475569;text-transform:uppercase;">Order Code</div>
        <div style="font-size:12px;font-weight:600;margin-top:1px;">${escapeHtml(codeText)}</div>
        ${courier.consignmentId ? `<div style="font-size:15px;font-weight:800;margin-top:4px;"><span style="font-size:12px;font-weight:700;">Consignment:</span> ${escapeHtml(courier.consignmentId)}</div>` : ''}
      </div>
      ${qrDataUrl ? `<img src="${qrDataUrl}" style="width:76px;height:76px;" />` : ''}
    </div>
    <div style="border:1px solid #cbd5e1;border-radius:4px;padding:10px;margin-bottom:10px;">
      <div style="font-size:10px;font-weight:700;color:#475569;text-transform:uppercase;margin-bottom:4px;">Ship To</div>
      <div style="font-size:14px;font-weight:700;">${escapeHtml(shipping.name)}</div>
      <div style="font-size:13px;font-weight:600;margin-top:2px;">${escapeHtml(shipping.phone)}</div>
      <div style="font-size:12px;margin-top:4px;line-height:1.4;">${escapeHtml(fullAddress || 'Bangladesh')}</div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;border-top:2px solid #0f172a;padding-top:8px;">
      <div><strong>Items:</strong> ${totalQty || 1} pcs</div>
      <div style="font-size:15px;font-weight:800;">
        ${amountLabel}
      </div>
    </div>
  </div>
</body>
</html>`;
    triggerHiddenIframePrint(html);
    return;
  }

  const [logoUrl, itemThumbs] = await Promise.all([
    resolveInvoiceLogoDataUrl(ps),
    resolveInvoiceItemThumbnails(items),
  ]);
  const html = buildA4InvoiceHtml(order, items, ps, qrDataUrl, logoUrl, itemThumbs);
  triggerHiddenIframePrint(html);
}

export async function downloadOrderInvoicePdf(order: any, items: any[]) {
  const codeText = String(order.code || order.id);
  const [ps, qrDataUrl] = await Promise.all([
    fetchPrintSettings(),
    QRCode.toDataURL(codeText, { width: 140, margin: 1 }).catch(() => ''),
  ]);
  const [logoUrl, itemThumbs] = await Promise.all([
    resolveInvoiceLogoDataUrl(ps),
    resolveInvoiceItemThumbnails(items),
  ]);
  const html = buildA4InvoiceHtml(order, items, ps, qrDataUrl, logoUrl, itemThumbs);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1123px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) throw new Error('Unable to initialize PDF renderer');
    doc.open();
    doc.write(html);
    doc.close();

    await waitForDocumentAssets(doc);

    const canvas = await html2canvas(doc.body, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: 794,
      windowWidth: 794,
    });

    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgHeight = (canvas.height * pageWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, 'PNG', 0, position, pageWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 2) {
      position -= pageHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, pageWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    pdf.save(`invoice-${codeText}.pdf`);
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}
