export interface PurchaseCostInputs {
  ratePerPcs: number;         // F
  qty: number;                // G
  discountAmount?: number;    // Supplier offer / discount (e.g. 7% = ৳137)
  cnCourierCost: number;      // I
  weight: number;             // J
  shippingRate: number;       // K
  bdTransportPerPc: number;   // N
  bdTransportTotal?: number;  // O (optional input; when provided, N = O / G)
  packagingPerPc: number;     // P
  platformChargePerPc: number;// R
  demurrageChargePerPc: number;// S
  finalPrice: number;         // Z
  marketingPct?: number;      // Configurable in Settings (default 25)
  profitMargin1Pct?: number;  // Configurable in Settings (default 25)
  profitMargin2Pct?: number;  // Configurable in Settings (default 28)
}

export interface PurchaseCostBreakdown extends PurchaseCostInputs {
  productPriceTotal: number;        // H = F * G
  discountAmount: number;           // Offer / Discount subtracted from H
  netProductPrice: number;          // H - Discount
  shippingCostTotal: number;        // L = J * K
  shippingCostPerProduct: number;   // M = (I + L) / G
  bdTransportTotal: number;         // O = N * G (or direct input)
  packagingTotal: number;           // Q = P * G
  marketingCostPerProduct: number;  // T = (F_net + M + N + P + R + S) * (marketingPct / 100)
  marketingTotal: number;           // U = T * G
  subTotal: number;                 // V = NetH + I + L + O + Q + (R + S) * G + U
  finalPerProductCost: number;      // W = V / G
  profitMargin25: number;           // X = W * (1 + profitMargin1Pct / 100)
  profitMargin28: number;           // Y = W * (1 + profitMargin2Pct / 100)
  supplierBillFull: number;         // NetH + I + L + O (SkyBuy / All-in supplier invoice)
  supplierBillProductOnly: number;  // NetH + I (China / Product-only supplier)
  marketingPct: number;
  profitMargin1Pct: number;
  profitMargin2Pct: number;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function nonNeg(v: any): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function nonNegOrDefault(v: any, fallback: number): number {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function calculatePurchaseCosts(raw: Partial<PurchaseCostInputs>): PurchaseCostBreakdown {
  const F = nonNeg(raw.ratePerPcs);
  const G = Math.max(0, Math.floor(Number(raw.qty) || 0));
  const I = nonNeg(raw.cnCourierCost);
  const J = nonNeg(raw.weight);
  const K = nonNeg(raw.shippingRate);
  const hasBdTotal = raw.bdTransportTotal !== undefined && raw.bdTransportTotal !== null;
  const O_exact = hasBdTotal ? nonNeg(raw.bdTransportTotal) : nonNeg(raw.bdTransportPerPc) * G;
  const N_exact = hasBdTotal ? (G > 0 ? O_exact / G : 0) : nonNeg(raw.bdTransportPerPc);
  const P = nonNeg(raw.packagingPerPc);
  const R = nonNeg(raw.platformChargePerPc);
  const S = nonNeg(raw.demurrageChargePerPc);
  const Z = nonNeg(raw.finalPrice);

  const marketingPct = nonNegOrDefault(raw.marketingPct, 25);
  const profitMargin1Pct = nonNegOrDefault(raw.profitMargin1Pct, 25);
  const profitMargin2Pct = nonNegOrDefault(raw.profitMargin2Pct, 28);

  const H_exact = F * G;
  const discount_exact = Math.min(H_exact, nonNeg(raw.discountAmount));
  const netH_exact = Math.max(0, H_exact - discount_exact);
  const F_eff_exact = G > 0 ? netH_exact / G : 0;
  const L_exact = J * K;
  const M_exact = G > 0 ? (I + L_exact) / G : 0;
  const Q_exact = P * G;
  const T_exact = (F_eff_exact + M_exact + N_exact + P + R + S) * (marketingPct / 100);
  const U_exact = T_exact * G;
  const RS_total = (R + S) * G;
  const V_exact = netH_exact + I + L_exact + O_exact + Q_exact + RS_total + U_exact;
  const W_exact = G > 0 ? V_exact / G : 0;
  const X_exact = W_exact * (1 + profitMargin1Pct / 100);
  const Y_exact = W_exact * (1 + profitMargin2Pct / 100);
  const supplierBillFull_exact = netH_exact + I + L_exact + O_exact;
  const supplierBillProductOnly_exact = netH_exact + I;

  return {
    ratePerPcs: round2(F),
    qty: G,
    discountAmount: round2(discount_exact),
    cnCourierCost: round2(I),
    weight: Math.round(J * 1000) / 1000,
    shippingRate: round2(K),
    bdTransportPerPc: round2(N_exact),
    packagingPerPc: round2(P),
    platformChargePerPc: round2(R),
    demurrageChargePerPc: round2(S),
    finalPrice: round2(Z),
    marketingPct: round2(marketingPct),
    profitMargin1Pct: round2(profitMargin1Pct),
    profitMargin2Pct: round2(profitMargin2Pct),
    productPriceTotal: round2(H_exact),
    netProductPrice: round2(netH_exact),
    shippingCostTotal: round2(L_exact),
    shippingCostPerProduct: round2(M_exact),
    bdTransportTotal: round2(O_exact),
    packagingTotal: round2(Q_exact),
    marketingCostPerProduct: round2(T_exact),
    marketingTotal: round2(U_exact),
    subTotal: round2(V_exact),
    finalPerProductCost: round2(W_exact),
    profitMargin25: round2(X_exact),
    profitMargin28: round2(Y_exact),
    supplierBillFull: round2(supplierBillFull_exact),
    supplierBillProductOnly: round2(supplierBillProductOnly_exact),
  };
}
