export function getCurrentDateTime(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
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
