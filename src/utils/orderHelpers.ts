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
  provider: 'Pathao' | 'Steadfast' | 'RedX' | 'Unassigned';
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
  if (order?.redx_tracking_id) {
    return {
      provider: 'RedX',
      consignmentId: order.redx_tracking_id,
      status: order.redx_status || 'Pending',
      fee: Number(order.redx_charge) || 0,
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
