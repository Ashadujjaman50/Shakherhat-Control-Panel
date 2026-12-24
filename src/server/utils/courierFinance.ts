export interface CourierFeeDefaults {
  steadfast_delivery_fee: number;
  pathao_delivery_fee: number;
  pathao_return_fee: number;
  steadfast_return_fee: number;
  cod_commission_pct: number;
  packaging_cost: number;
}

export const DEFAULT_COURIER_FEES: CourierFeeDefaults = {
  steadfast_delivery_fee: 115,
  pathao_delivery_fee: 110,
  pathao_return_fee: 60,
  steadfast_return_fee: 0,
  cod_commission_pct: 1,
  packaging_cost: 0,
};

export interface OrderFinanceBreakdown {
  provider: 'pathao' | 'steadfast' | 'manual';
  outcome: 'delivered' | 'returned' | 'active';
  grand_total: number;
  delivery_fee: number;
  return_fee: number;
  cod_commission: number;
  cod_commission_manual: boolean;
  customer_paid_delivery_fee: number;
  packaging_cost: number;
  other_cost: number;
  total_courier_charge: number;
  net_payout: number;
  courier_net_loss: number;
  total_return_loss: number;
  cogs: number;
  net_profit: number;
  is_manual_saved: boolean;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function detectOrderCourierProvider(order: any, savedExp?: any): 'pathao' | 'steadfast' | 'manual' {
  const fromSaved = String(savedExp?.courier_provider || '').trim().toLowerCase();
  if (fromSaved === 'pathao' || fromSaved === 'steadfast' || fromSaved === 'manual') {
    return fromSaved;
  }
  const sm = String(order?.shipping_method || '').trim().toLowerCase();
  if (sm === 'pathao' || order?.pathao_consignment_id || order?.pathao_status) return 'pathao';
  if (sm === 'steadfast' || order?.steadfast_consignment_id || order?.steadfast_status) return 'steadfast';
  return 'manual';
}

export function classifyOrderOutcome(order: any): 'delivered' | 'returned' | 'active' {
  const ds = String(order?.delivery_status || '').trim().toLowerCase();
  const ps = String(order?.pathao_status || '').trim().toLowerCase();
  const ss = String(order?.steadfast_status || '').trim().toLowerCase();

  const isReturned =
    ['cancel', 'cancelled'].includes(ds) ||
    ['return', 'returned', 'paid return'].includes(ps) ||
    ['return', 'returned', 'cancelled'].includes(ss) ||
    (ss.includes('partial') && ss.includes('return'));

  if (isReturned) return 'returned';

  const isDelivered =
    ds === 'delivered' ||
    ps === 'delivered' ||
    ps === 'partial delivery' ||
    ss === 'delivered' ||
    (ss.startsWith('partial delivered') && !ss.includes('return'));

  if (isDelivered) return 'delivered';
  return 'active';
}

export function computeAutoCodCommission(params: {
  provider: 'pathao' | 'steadfast' | 'manual';
  outcome: 'delivered' | 'returned' | 'active';
  grandTotal: number;
  deliveryFee: number;
  customerPaidDeliveryFee: number;
  commissionPct: number;
}): number {
  const rate = Math.max(0, Number(params.commissionPct) || 0) / 100;
  if (rate <= 0 || params.provider === 'manual') return 0;

  const collected =
    params.outcome === 'returned'
      ? Math.max(0, Number(params.customerPaidDeliveryFee) || 0)
      : Math.max(0, Number(params.grandTotal) || 0);

  if (collected <= 0) return 0;

  if (params.provider === 'pathao') {
    // Pathao always deducts 1% on full collected amount first, then delivery/return charge
    return round2(collected * rate);
  }
  if (params.provider === 'steadfast') {
    // Steadfast always deducts delivery charge first, then 1% ONLY on the positive remaining amount
    return round2(Math.max(0, collected - Math.max(0, Number(params.deliveryFee) || 0)) * rate);
  }
  return 0;
}

export function computeDefaultPathaoReturnFee(deliveryFee: number, ashuganjDefaultReturnFee = 60): number {
  const fee = Math.max(0, Number(deliveryFee) || 0);
  if (fee <= 0) return ashuganjDefaultReturnFee;
  const half = Math.round(fee * 0.5 * 100) / 100;
  // Savar/Dhaka store (e.g. ৳80) -> 50% return charge (৳40); Ashuganj (৳110/৳120+) -> at least ৳60 (or 50% if higher)
  return fee < 110 ? half : Math.max(ashuganjDefaultReturnFee, half);
}

export function calculateOrderFinance(params: {
  order: any;
  savedExp?: any;
  defaults: CourierFeeDefaults;
  cogs?: number;
}): OrderFinanceBreakdown {
  const { order, savedExp, defaults, cogs = 0 } = params;
  const provider = detectOrderCourierProvider(order, savedExp);
  const outcome = classifyOrderOutcome(order);
  const ds = String(order?.delivery_status || '').trim().toLowerCase();
  const grandTotal = Math.max(0, Number(order?.grand_total) || 0);

  const hasSaved = Boolean(savedExp);
  const pathaoApiFee = Math.max(0, Number(order?.pathao_delivery_fee) || 0);

  const deliveryFee = hasSaved
    ? Math.max(0, Number(savedExp.delivery_fee) || 0)
    : provider === 'pathao'
      ? pathaoApiFee > 0
        ? pathaoApiFee
        : defaults.pathao_delivery_fee
      : provider === 'steadfast'
        ? defaults.steadfast_delivery_fee
        : 0;

  const returnFee = hasSaved
    ? Math.max(0, Number(savedExp.return_fee) || 0)
    : outcome === 'returned'
      ? provider === 'pathao'
        ? computeDefaultPathaoReturnFee(deliveryFee, defaults.pathao_return_fee)
        : provider === 'steadfast'
          ? defaults.steadfast_return_fee
          : 0
      : 0;

  const customerPaidDeliveryFee = hasSaved ? Math.max(0, Number(savedExp.customer_paid_delivery_fee) || 0) : 0;
  const codManual = Boolean(hasSaved && Number(savedExp.cod_commission_manual) === 1);
  const codCommission = codManual
    ? Math.max(0, Number(savedExp.cod_commission) || 0)
    : computeAutoCodCommission({
        provider,
        outcome,
        grandTotal,
        deliveryFee,
        customerPaidDeliveryFee,
        commissionPct: defaults.cod_commission_pct,
      });

  const packagingCost = hasSaved
    ? Math.max(0, Number(savedExp.packaging_cost) || 0)
    : ds !== 'pending'
      ? Math.max(0, Number(defaults.packaging_cost) || 0)
      : 0;

  const otherCost = hasSaved ? Math.max(0, Number(savedExp.other_cost) || 0) : 0;

  const totalCourierCharge = round2(deliveryFee + returnFee + codCommission);
  const netPayout = outcome === 'returned' ? round2(customerPaidDeliveryFee - totalCourierCharge) : round2(grandTotal - totalCourierCharge);
  const courierNetLoss = outcome === 'returned' ? round2(totalCourierCharge - customerPaidDeliveryFee) : 0;
  const totalReturnLoss = outcome === 'returned' ? round2(courierNetLoss + packagingCost + otherCost) : 0;
  const netProfit =
    outcome === 'delivered'
      ? round2(netPayout - cogs - packagingCost - otherCost)
      : outcome === 'returned'
        ? round2(-totalReturnLoss)
        : 0;

  return {
    provider,
    outcome,
    grand_total: grandTotal,
    delivery_fee: deliveryFee,
    return_fee: returnFee,
    cod_commission: codCommission,
    cod_commission_manual: codManual,
    customer_paid_delivery_fee: customerPaidDeliveryFee,
    packaging_cost: packagingCost,
    other_cost: otherCost,
    total_courier_charge: totalCourierCharge,
    net_payout: netPayout,
    courier_net_loss: courierNetLoss,
    total_return_loss: totalReturnLoss,
    cogs: round2(cogs),
    net_profit: netProfit,
    is_manual_saved: hasSaved,
  };
}
