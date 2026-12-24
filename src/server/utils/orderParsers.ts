function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

function getDhakaParts(date: Date = new Date()) {
  const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
  };
}

/** Returns calendar date (`YYYY-MM-DD`) in Bangladesh Standard Time (Asia/Dhaka, UTC+06:00). */
export function getLocalDateString(date: Date = new Date()): string {
  const p = getDhakaParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Returns datetime (`YYYY-MM-DD HH:mm:ss`) in Bangladesh Standard Time (Asia/Dhaka, UTC+06:00) for MySQL timestamps. */
export function getCurrentDateTime(date: Date = new Date()): string {
  const p = getDhakaParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hours)}:${pad2(p.minutes)}:${pad2(p.seconds)}`;
}

/** Serializes JSON matching PHP's default json_encode() (\uXXXX Unicode escaping + \/ slash escaping). */
export function encodePhpJson(value: any): string {
  return JSON.stringify(value)
    .replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .replace(/\//g, '\\/');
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
