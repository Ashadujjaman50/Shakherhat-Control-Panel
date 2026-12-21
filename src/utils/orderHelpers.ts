export interface ParsedShippingInfo {
  name: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
}

/**
 * Safely parses `orders.shipping_address` (JSON string or object) into normalized fields.
 */
export function parseShippingAddress(order: any): ParsedShippingInfo {
  let name = order?.customer_name || '';
  let phone = order?.customer_phone || '';
  let email = order?.customer_email || '';
  let address = '';
  let city = '';
  let state = '';

  if (order?.shipping_address) {
    try {
      const parsed =
        typeof order.shipping_address === 'string'
          ? JSON.parse(order.shipping_address)
          : order.shipping_address;
      if (parsed && typeof parsed === 'object') {
        name = name || parsed.name || '';
        phone = phone || parsed.phone || '';
        email = email || parsed.email || '';
        address = parsed.address || '';
        city = parsed.city || '';
        state = parsed.state || '';
      } else {
        address = String(order.shipping_address);
      }
    } catch {
      address = String(order.shipping_address);
    }
  }

  return {
    name: name || 'Unknown',
    phone: phone || 'Unknown',
    email,
    address: address || 'N/A',
    city,
    state,
  };
}

/**
 * Determines the active courier provider and status summary for an order row.
 */
export function getOrderCourierInfo(order: any): {
  provider: 'Pathao' | 'Steadfast' | 'Unassigned';
  consignmentId: string | null;
  status: string;
  fee: number;
} {
  if (order?.pathao_consignment_id || order?.shipping_method?.toLowerCase() === 'pathao') {
    return {
      provider: 'Pathao',
      consignmentId: order.pathao_consignment_id || null,
      status: order.pathao_status || 'Pending',
      fee: Number(order.pathao_delivery_fee) || 0,
    };
  }
  if (order?.steadfast_consignment_id || order?.steadfast_tracking_code || order?.shipping_method?.toLowerCase() === 'steadfast') {
    return {
      provider: 'Steadfast',
      consignmentId: order.steadfast_consignment_id || order.steadfast_tracking_code || null,
      status: order.steadfast_status || 'Pending',
      fee: 0,
    };
  }
  return {
    provider: 'Unassigned',
    consignmentId: null,
    status: 'Not Booked',
    fee: 0,
  };
}

export function formatBDT(amount: number | string | null | undefined): string {
  const num = Number(amount) || 0;
  return `৳ ${num.toLocaleString('en-BD', { maximumFractionDigits: 2 })}`;
}

/** Returns browser local date (`YYYY-MM-DD`). */
export function getLocalDateString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Parses SQLite UTC timestamps or ISO timestamps into a Date object. */
export function parseSqliteDate(value: string): Date {
  if (!value) return new Date(NaN);
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
  return new Date(hasZone ? value : `${value.replace(' ', 'T')}Z`);
}

/** Formats an order or ISO timestamp in browser local date & time. */
export function formatLocalDateTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString();
}

function extractLocalCalendarDate(raw: any): string {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
    if (m) return m[1];
  }
  const d = raw instanceof Date ? raw : new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return getLocalDateString(d);
}

export function getOrderItemEditEligibility(order: any): {
  allowed: boolean;
  isCourierBooked: boolean;
  bookedDate: string;
  reason?: string;
} {
  if (!order) return { allowed: false, isCourierBooked: false, bookedDate: '', reason: 'Order not selected.' };
  const ds = String(order.delivery_status || '').toLowerCase().trim();
  const isCourierBooked = Boolean(
    String(order.pathao_consignment_id || '').trim() ||
      String(order.steadfast_consignment_id || '').trim() ||
      String(order.steadfast_tracking_code || '').trim()
  );

  let bookedRaw: any = order.created_at;
  try {
    const history =
      typeof order.delivery_status_update_datetime === 'string' && order.delivery_status_update_datetime.trim()
        ? JSON.parse(order.delivery_status_update_datetime)
        : order.delivery_status_update_datetime;
    if (history && typeof history === 'object' && history.courier_booked) {
      bookedRaw = history.courier_booked;
    }
  } catch {
    // fallback to created_at
  }

  const bookedDate = extractLocalCalendarDate(bookedRaw);
  const todayDate = getLocalDateString(new Date());

  if (['delivered', 'cancelled'].includes(ds)) {
    return {
      allowed: false,
      isCourierBooked,
      bookedDate,
      reason: `Order is already ${ds}. Item editing is locked — use Exchange instead.`,
    };
  }

  if (isCourierBooked && bookedDate && bookedDate !== todayDate) {
    return {
      allowed: false,
      isCourierBooked,
      bookedDate,
      reason: `Booked to courier on ${bookedDate}. Items can only be edited before booking or on the booking day — only Exchange is allowed now.`,
    };
  }

  return { allowed: true, isCourierBooked, bookedDate };
}
