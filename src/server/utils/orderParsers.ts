function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Returns local calendar date (`YYYY-MM-DD`) in the server's local timezone. */
export function getLocalDateString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Returns local datetime (`YYYY-MM-DD HH:mm:ss`) for MySQL timestamps. */
export function getCurrentDateTime(date: Date = new Date()): string {
  return `${getLocalDateString(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

/** Parses a `YYYY-MM-DD` input string in local time rather than UTC midnight. */
export function parseLocalDateInput(dateStr: string, endOfDay = false): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    return endOfDay
      ? new Date(year, month, day, 23, 59, 59, 999)
      : new Date(year, month, day, 0, 0, 0, 0);
  }
  const parsed = new Date(dateStr);
  if (endOfDay && !Number.isNaN(parsed.getTime())) {
    parsed.setHours(23, 59, 59, 999);
  }
  return parsed;
}

export function parseShippingJson(shippingAddress: any): {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
} {
  let name = '';
  let phone = '';
  let email = '';
  let address = '';
  let city = '';
  let state = '';

  if (shippingAddress) {
    try {
      const parsed = typeof shippingAddress === 'string' ? JSON.parse(shippingAddress) : shippingAddress;
      if (parsed && typeof parsed === 'object') {
        name = String(parsed.name || '').trim();
        phone = String(parsed.phone || '').trim();
        email = String(parsed.email || '').trim();
        address = String(parsed.address || '').trim();
        city = String(parsed.city || '').trim();
        state = String(parsed.state || '').trim();
      } else {
        address = String(shippingAddress);
      }
    } catch {
      address = String(shippingAddress);
    }
  }

  return { name, phone, email, address, city, state };
}

export function mergeDeliveryHistory(currentJson: any, newKeys: Record<string, string>): string {
  let dates: Record<string, string> = {};
  try {
    if (currentJson) {
      dates = typeof currentJson === 'string' ? JSON.parse(currentJson) : currentJson;
    }
  } catch {
    dates = {};
  }
  for (const [k, v] of Object.entries(newKeys)) {
    dates[k] = dates[k] || v;
  }
  return JSON.stringify(dates);
}

export function normalizePhone(raw: string): string {
  return String(raw || '').replace(/[\s\-()]/g, '').trim();
}

const UPLOAD_PUBLIC_PREFIX = 'https://shakherhat.com/public/';

/** Resolves an Active eCommerce `uploads.file_name` path into a public image URL. */
export function buildUploadUrl(fileName?: string | null): string | null {
  const raw = String(fileName || '').trim();
  if (!raw) return null;
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  return `${UPLOAD_PUBLIC_PREFIX}${raw.replace(/^\/+/, '')}`;
}
