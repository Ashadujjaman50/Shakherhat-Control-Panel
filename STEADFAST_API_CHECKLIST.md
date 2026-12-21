# Steadfast Courier API Integration Checklist

> **Source:** Extracted from uploaded `Stedfast_Courier.zip` (`API guide | Merchant Dashboard | Steadfast Courier Limited`)  
> **Base URL:** `https://portal.packzy.com/api/v1`  
> **Auth Headers:** `Api-Key`, `Secret-Key`, `Content-Type: application/json` (for `POST`)

---

## 1. Full Inventory of 21 Official Steadfast API v1 Endpoints vs. Current Project Status

| # | Method & Endpoint | Official Purpose | Current Project Status | Notes / Gaps |
|---|---|---|---|---|
| 1 | `GET /ping` | Connectivity check (no API keys, returns Asia/Dhaka `time`) | ❌ Not implemented | Useful pre-check before auth calls to distinguish network vs `401` key errors |
| 2 | `POST /create_order` | Book a single parcel (`consignment_id`, `tracking_code`, `tracking_link`) | ✅ Implemented ([orders.ts](src/server/api/orders.ts)) | Missing `exchange: true` on Exchange courier bookings, `item_description`, `total_lot`, `alternative_phone`, `recipient_email`, and structured `SERVICE_TEMPORARILY_SUSPENDED` / `errors` handling |
| 3 | `POST /create_order/bulk-order` | Book up to 500 parcels (error codes) | ❌ Not implemented | Superseded by `/create_order/bulk-order/extended` below |
| 4 | `POST /create_order/bulk-order/extended` | Book up to 500 parcels with human-readable error messages | ❌ Not implemented | Ideal for **"Bulk Send to Steadfast"** from `Orders & courier` table checkboxes |
| 5 | `GET /status_by_cid/{consignment_id}` | Current delivery status by Consignment ID | ⚠️ Covered by #6 | `#6` returns both delivery & return progress; standalone `#5` not needed |
| 6 | `GET /status_with_return_status_by_cid/{consignment_id}` | Delivery + return progress status (`_return_proccessing`, `_rider_assigned`, `_return_received`) | ✅ Implemented ([orders.ts](src/server/api/orders.ts)) | `partial_delivered_return*` & `cancelled_return*` return-progress stages can show exact stage badge (`Preparing Return`, `Rider Returning`, `Return Received at Hub/Merchant`) |
| 7 | `GET /status_by_invoice/{invoice}` | Current delivery status by order code / invoice | ✅ Implemented (fallback in `fetchSteadfastLiveStatus`) | Used when `consignment_id` & `tracking_code` are absent |
| 8 | `GET /status_by_trackingcode/{tracking_code}` | Current delivery status by tracking code | ✅ Implemented (fallback in `fetchSteadfastLiveStatus`) | Used when `consignment_id` is absent |
| 9 | `GET /trackings_by_invoice/{invoice}` | Step-by-step parcel timeline events with timestamps | ❌ Not implemented | Very useful inside `OrderDetail` & Courier Modal for customer support tracking |
| 10 | `GET /parcel_states` | Live uncached counts & COD totals (`in_review`, `delivery_processing`, `cod_processing`, `return_requests`) | ❌ Not implemented | Great for Dashboard / Orders Steadfast pipeline summary |
| 11 | `GET /parcel_states/{state}` | Paginated parcels inside a Steadfast dashboard state (incl. hub cancellation `return_requests`) | ❌ Not implemented | Lets admin view parcels awaiting Steadfast review or hub cancellation approval |
| 12 | `GET /stats` | Delivered / Partial / Cancelled / Pending / Approval stats & COD totals for `?from=YYYY-MM-DD&to=YYYY-MM-DD` | ❌ Not implemented | Useful for Courier analytics / reconciliation |
| 13 | `POST /create_pickup_request` | Request rider pickup (`address_id`, `police_station_id`, `address`, `contact_number`, `estim_qty`) | ❌ Not implemented | Optional — requires merchant `address_id` from Steadfast Pickup Addresses page |
| 14 | `POST /create_return_request` | Request parcel return before delivery (`consignment_id` / `invoice` / `tracking_code`, `reason`) | ❌ Not implemented | Very useful to trigger parcel recall from COMS when a customer cancels mid-transit |
| 15 | `GET /get_return_requests` | List return requests (paginated, 10/page) | ❌ Not implemented | Track return request status (`pending`, `approved`, `processing`, `completed`, `cancelled`) |
| 16 | `GET /get_return_request/{id}` | Single return request detail with parcel info | ❌ Not implemented | Pair with `#15` for return tracking |
| 17 | `GET /get_balance` | Current payable balance in BDT | ⚠️ Settings test only ([settings.ts](src/server/api/settings.ts)) | Only called on "Test Steadfast API" — can be surfaced in Settings / Accounts / Dashboard |
| 18 | `GET /payments` | Paginated Steadfast payout list (`payment_id`, `amount`, `method`, `charges`, `status_label`, `paid_at`) | ❌ Not implemented | High value for **Accounts & P&L** payout tracking |
| 19 | `GET /payments/{payment_id}` | Payout breakdown listing every settled parcel + `invoice` | ❌ Not implemented | High value for **1-click Order Payment Reconciliation** (auto-mark settled invoices as `Paid`) |
| 20 | `GET /police_stations` | Delivery thanas & districts lookup | ❌ Not implemented | Optional lookup (cache locally; useful with `#13` pickup request or address validation) |
| 21 | `GET /fraud_check/score/{phone}` | Customer delivery ratio, cancellation ratio, volume band, fraud categories across merchants | ⚠️ Backend only ([orders.ts](src/server/api/orders.ts#L392)) | Backend route `/api/orders/fraud-check/:phone` exists, **no UI uses it yet**; must read `delivery_ratio` / `cancellation_ratio` / `volume_range` / `fraud_categories` (`score`/`level` are permanently `null`) |

---

## 2. Important Steadfast API Rules & Gotchas (From Official Docs)

- [ ] **No 401 Retry Loop (Lockout Prevention):** Missing/wrong `Api-Key`/`Secret-Key` triggers `401`. **10 failures within 5 minutes triggers a `429` IP/key block for 60 minutes.**
- [ ] **60-Second Status Cache:** `status_*` endpoints cache responses for 60s. Avoid tight polling; add Webhook endpoint or respect 60s cooldown.
- [ ] **Exchange Flag (`exchange: true`):** `POST /create_order` supports `"exchange": true` so Steadfast's rider delivers the replacement parcel and collects the exchanged item back.
- [ ] **Fraud Check Schema Update:** `score`, `level`, and `reasons` are permanently disabled (`null` / `[]`, `scoring_disabled: true`). UI must use `delivery_ratio`, `cancellation_ratio`, `volume_band`, `volume_range`, `delivered_count`, `cancelled_count`, `fraud_categories`, and `doubtful_reports` — and display `null` as **"No history / Unknown"** (never `0%`).
- [ ] **Return Progress for Stock Reconciliation:** `/status_with_return_status_by_cid/{id}` distinguishes:
  - `partial_delivered_return_proccessing` / `partial_delivered_return_rider_assigned` / `partial_delivered_return_received`
  - `cancelled_return_proccessing` / `cancelled_return_rider_assigned` / `cancelled_return_received`
- [ ] **Service Disruptions & Per-Field Errors:** Check HTTP `400`/`422` `errors` field map + `code === "SERVICE_TEMPORARILY_SUSPENDED"` (do not retry) vs `"SERVICE_AVAILABILITY_UNAVAILABLE"` (`retryable: true`) + non-fatal `service_alert` on `200`.

---

## 3. Recommended Project Implementation Checklist

### Phase 1 — High-Impact Daily Operations (Orders & POS)
- [x] **1.1 Delivery Risk / Fraud Check UI (`GET /fraud_check/score/{phone}`):**
  - Show customer delivery ratio, cancellation ratio, parcel volume badge (`volume_range`), and `fraud_categories` inside **POS & Quick Order** (when entering/selecting customer), **Orders table / Courier modal**, and **OrderDetail** page.
  - Properly treat `null` ratios as `"Unknown"` instead of `"0%"` and warn gently on high cancellation ratio / `doubtful_reports`.
- [x] **1.2 Upgrade `POST /create_order` Payload & Error Handling:**
  - Automatically send `"exchange": true` when booking an Exchange parcel (`send-courier-exchange`).
  - Include `item_description`, `total_lot`, `recipient_email`, and `alternative_phone` (if present).
  - Expose Steadfast `tracking_link` and surface detailed `errors` / `SERVICE_TEMPORARILY_SUSPENDED` / `service_alert` messages cleanly in UI.
- [x] **1.3 Parcel Timeline (`GET /trackings_by_invoice/{invoice}`):**
  - Add a **Tracking Timeline** view in `OrderDetail` and the `Courier & status` modal so staff can see every Steadfast hub scan & timestamp.
- [x] **1.4 Return Progress Badges & All 6 Return Sub-Statuses (`GET /status_with_return_status_by_cid/{cid}`):**
  - Map and display clear labels for `cancelled_return_proccessing`, `cancelled_return_rider_assigned`, `cancelled_return_received`, `partial_delivered_return_proccessing`, `partial_delivered_return_rider_assigned`, and `partial_delivered_return_received` (including `exceptional`).

### Phase 2 — Bulk Dispatch, Return Requests & Accounts Reconciliation
- [ ] **2.1 Bulk Booking (`POST /create_order/bulk-order/extended`):**
  - Select multiple pending orders on `Orders & courier` and dispatch up to 500 parcels to Steadfast in one batch with a per-order success/error report.
- [ ] **2.2 Live Steadfast Balance & Payout Reconciliation (`GET /get_balance`, `GET /payments`, `GET /payments/{payment_id}`):**
  - Show live Steadfast Balance & recent Payouts in **Accounts & P&L** (and/or Settings).
  - Open any payout to see all settled `invoice` parcels and mark matching unpaid orders as `Paid` with 1 click.
- [ ] **2.3 Courier Return Recall (`POST /create_return_request`, `GET /get_return_requests`):**
  - Allow requesting a parcel return from inside COMS before delivery and viewing pending/approved/completed return requests.

### Phase 3 — Pipeline Monitoring, Stats & Utilities
- [x] **3.1 Live Steadfast Pipeline & Stats (`GET /parcel_states`, `GET /parcel_states/{state}`, `GET /stats`):**
  - Dashboard panel showing Steadfast's live `in_review`, `delivery_processing`, `cod_processing`, and hub `return_requests` counts + date-range success/cancel stats, with clickable parcel list modal.
- [x] **3.2 Connectivity Pre-Check & Pickup/Thana Tools (`GET /ping`, `POST /create_pickup_request`, `GET /police_stations`):**
  - Added `/ping` health check inside Settings ("Test Steadfast" & "Ping Server") before running `/get_balance` to prevent `429` lockouts during network issues.
  - Added Pickup Request form & synced Thanas dropdown inside Settings > Courier APIs.
- [ ] **3.3 Webhook Receiver (Optional if hosted on public HTTPS):**
  - Expose an authenticated webhook endpoint (e.g. `POST /api/orders/steadfast-webhook`) for real-time status/payout pushes when deployed on a public domain.
