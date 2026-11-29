# Shakherhat Control Panel (LogisticsPro COMS)

An enterprise e-commerce operations, courier management, POS, inventory purchase, accounting (P&L), and SMS marketing control panel built for **Active eCommerce CMS** (Laravel/MySQL) stores.

---

## Key Features

- **Unified Courier Integration (Pathao + Steadfast):**
  - Book parcels directly to **Pathao** or **Steadfast** (`https://portal.packzy.com/api/v1`) and attach existing consignment IDs.
  - Sync live parcel & return statuses (`status_with_return_status_by_cid`, `status_by_trackingcode`, `status_by_invoice`, and Pathao `/info`), keeping `_approval_pending` states separate from settled `delivered`/`cancelled` statuses.
  - Built-in Steadfast customer fraud/delivery score lookup (`/api/orders/fraud-check/:phone`).
- **Post-Order Item Editing (`order_details`):**
  - Add, remove, or change item quantity and product variation after an order is placed, automatically recalculating `orders.grand_total`, adjusting `products.current_stock`, and logging edit history in SQLite.
- **Safe Order Cancellation & Stock Restoration:**
  - Cancel orders (`orders.delivery_status = 'cancelled'`) without deleting order records—preserving monthly cancellation analytics—while idempotently restoring product stock to `products.current_stock`.
- **POS & Quick Order (`/pos`):**
  - Search existing customers instantly by **mobile number** or **name** across MySQL `users` and past `orders`, search products by name/SKU/barcode with variants, create POS orders, and optionally dispatch to Pathao or Steadfast.
- **Product Purchase & Restock Ledger (`/purchases`):**
  - Record supplier purchase batches, unit cost, purchase frequency, and optionally increment `products.current_stock` and update `products.purchase_price` in MySQL.
- **Accounts, Courier Return Loss & P&L (`/accounts`):**
  - Daily, weekly, and monthly Profit & Loss statement combining delivered revenue, COGS (`purchase_price`), courier charges, packaging costs, return/uncollected losses, and operating expenses.
- **Customer Directory & SMS Campaigns (`/customers`):**
  - Deduplicated customer phone directory segmented by Delivered, Repeat (2+), All, or Cancelled/Returned orders with one-click clipboard copy, SMS CSV export, and an SMS campaign composer.
- **Settings & Appearance (`/settings`):**
  - Configure Pathao (Live/Sandbox), Steadfast API credentials, default packaging cost, optional SMS gateway settings, operational API logs, and customizable Light/Dark themes.

---

## Database Architecture & Governance

This project connects to an existing Active eCommerce MySQL database alongside a local SQLite operational database:

- **MySQL (`shakherhat_shop`):**
  - **No new tables are created in MySQL.**
  - **Write operations** are strictly restricted to `products`, `orders`, and `order_details`.
  - Supporting tables (`users`, `addresses`, `categories`, `product_stocks`, `uploads`, etc.) are accessed **read-only**.
- **SQLite (`management_logs.sqlite`):**
  - Automatically initialized on server startup ([`src/server/sqlite.ts`](src/server/sqlite.ts)).
  - Stores `sessions`, `app_settings`, `theme_settings`, `pathao_credentials`, `pathao_api_logs`, `courier_configs`, `order_stock_events`, `order_item_edit_history`, `order_expenses`, `operating_expenses`, `product_purchases`, and `sms_campaigns`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, React Router, Tailwind CSS v4, jsPDF + jspdf-autotable
- **Backend:** Node.js, Express, `tsx`, `esbuild`
- **Databases:** MySQL (`mysql2/promise`), SQLite (`better-sqlite3`)

---

## Project Structure

```text
├── server.ts                      # Express entry point (API + static/Vite serving)
├── app.js                         # Phusion Passenger entry point (dist/server.cjs)
├── src/
│   ├── App.tsx                    # React Router routes
│   ├── components/                # Layout shell & reusable UI components
│   ├── context/                   # AuthContext & ThemeContext
│   ├── pages/
│   │   ├── Dashboard.tsx          # Operations & P&L overview
│   │   ├── Orders.tsx             # Order list, Courier sync, Item editor, Expenses
│   │   ├── POS.tsx                # POS with customer phone/name lookup
│   │   ├── Purchases.tsx          # Product restock & purchase history
│   │   ├── Accounts.tsx           # P&L statement & return loss reconciliation
│   │   ├── Customers.tsx          # Customer phone directory & SMS campaigns
│   │   ├── Settings.tsx           # Pathao, Steadfast, defaults & theme editor
│   │   └── Login.tsx              # Admin authentication
│   └── server/
│       ├── db.ts                  # MySQL connection pool
│       ├── sqlite.ts              # SQLite schema & initialization
│       ├── utils/orderParsers.ts  # Shared shipping JSON & date helpers
│       └── api/
│           ├── auth.ts            # /api/auth/*
│           ├── orders.ts          # /api/orders/*
│           ├── pos.ts             # /api/pos/*
│           ├── purchases.ts       # /api/purchases/*
│           ├── accounts.ts        # /api/accounts/*
│           ├── customers.ts       # /api/customers/*
│           └── settings.ts        # /api/settings/*
```

---

## Setup & Running Locally

### Prerequisites
- Node.js (v18+ / v20+ recommended)
- Access to the Active eCommerce MySQL database

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your MySQL and Pathao credentials:
```bash
cp .env.example .env
```
Key variables:
- `PORT=3000`
- `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`
- `PATHAO_IS_SANDBOX`, `PATHAO_CLIENT_ID`, `PATHAO_SECRET_KEY`, `PATHAO_USERNAME`, `PATHAO_PASSWORD`, `PATHAO_STORE_ID`

*(Steadfast API keys, default packaging cost, and SMS gateway settings can be configured directly from the **Settings** page and are persisted in SQLite.)*

### 3. Type Check, Build & Run
```bash
# TypeScript type check
npm run lint

# Build frontend (dist/) and backend bundle (dist/server.cjs)
npm run build

# Run development server (serves dist/ if built, otherwise Vite dev middleware)
npm run dev

# Run production bundle
npm run start
```

> **Note:** [server.ts](server.ts) checks if `dist/index.html` exists and serves the compiled `dist/` assets when present. After editing frontend files in `src/`, run `npm run build` (or remove `dist/` during active frontend development) so changes appear on `http://localhost:3000`.
