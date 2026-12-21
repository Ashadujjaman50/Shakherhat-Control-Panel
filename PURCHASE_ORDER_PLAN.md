# Purchase Order, Product Purchase History & Supplier Payment Plan

এই ডকুমেন্টে **Supplier-wise Purchase Order (PO)**, **আলাদা Read-Only Product Purchase History পেজ**, **Product-level Qty Adjust / Cancel / Refund**, এবং **Product Check-mark ভিত্তিক Supplier Payment** সিস্টেমের সম্পূর্ণ আর্কিটেকচার ও বাস্তবায়ন পরিকল্পনা সাজানো হয়েছে।

---

## ১. মূল নীতি ও ব্যবহারকারীর রিকয়ারমেন্ট

1. **Product Purchase History আলাদা থাকবে (নতুন পেজে ও Read-Only):**
   - প্রতিটি প্রোডাক্টের Purchase History আলাদা আলাদাভাবে দেখাবে একটি **নতুন পেজে** (`/product-history`)।
   - কোনো প্রোডাক্টের নির্দিষ্ট **Purchase View (`PurchaseDetailModal`)** বা **Product Purchase History** পেজ থেকে **কোনো Action নেওয়া যাবে না** (Pay, Adjust Qty, Cancel, Edit বাটন থাকবে না — শুধু `Close` থাকবে)।
2. **Supplier-wise Purchase Order তৈরি (Product Check-mark + Variation Qty):**
   - `Create Purchase Order` করার সময় প্রথমে **Supplier** সিলেক্ট করে ক্যাটালগ থেকে **Check-mark (`☑`)** দিয়ে এক বা একাধিক **Product** সিলেক্ট করা যাবে।
   - প্রতিটি চেক-মার্ক করা প্রোডাক্টের ডিটেইল ও সব Variation দেখাবে এবং প্রতি ভ্যারিয়েশনের **Qty (G)** ও কস্ট ইনপুট দেওয়া যাবে।
3. **Product-ভিত্তিক Qty পরিবর্তন, Cancel ও Refund:**
   - Purchase Order ম্যানেজমেন্টের ভেতর কোনো নির্দিষ্ট প্রোডাক্টের Qty কম/বেশি হলে শুধু ওই প্রোডাক্টের Qty আপডেট হবে।
   - কোনো Purchase Order-এর নির্দিষ্ট ১টি বা একাধিক প্রোডাক্ট Cancel হলে **শুধু সেই নির্দিষ্ট প্রোডাক্টের অর্ডার `Cancelled` হবে** (অন্য প্রোডাক্ট Active থাকবে), স্টক রিভার্স হবে এবং রিফান্ড হলে **Refund** রেকর্ড করা যাবে।
4. **Supplier Payment-এ Product Check-mark করে পেমেন্ট আপডেট:**
   - সাপ্লায়ারকে Payment বা Refund আপডেট করার সময় সাপ্লায়ারের Due/Refundable প্রোডাক্টগুলো **Check-mark (`☑`)** দিয়ে সিলেক্ট করে পেমেন্ট/রিফান্ড সেভ করা যাবে।

---

## ২. ওয়ার্কফ্লো ডায়াগ্রাম

```mermaid
flowchart TD
    A["1. Select Supplier & Create PO"] --> B["Check-mark Products & Enter Variation Qty + Per-Product Costs (F-Z)"]
    B --> C["Save PO as 'Ordered' (MySQL Stock NOT added yet)"]
    C --> D["Purchase Orders Management (/purchases)"]
    C --> E["Product Purchase History Page (/product-history) — Read Only"]
    D --> F["Receive & Confirm Qty (Exact / Short / Excess) -> Add to MySQL Stock"]
    D --> G["Cancel Specific Product Item (Reverses Stock only if Received) + Refund"]
    D --> H["Supplier Payment / Ledger (/suppliers)"]
    H --> I["Check-mark Specific Products to Pay / Receive Refund"]
```

---

## ৩. ডাটাবেস ডিজাইন (SQLite + MySQL)

### ক) SQLite (`management_logs.sqlite`)
1. **নতুন টেবিল `purchase_orders` (PO Header):**
   - `id` (PK)
   - `po_code` (Order ID / PO Reference)
   - `supplier_name`
   - `purchase_date`
   - `status` (`ordered` | `partial` | `received` | `cancelled`)
   - `note`
   - `created_at`, `updated_at`

2. **`product_purchases` (PO Line Items + Per-Product History):**
   - বিদ্যমান কলামগুলোর সাথে যুক্ত হবে:
     - `po_id` (`INTEGER`, nullable — পুরোনো সিঙ্গেল ব্যাচের সাথে ব্যাকওয়ার্ড-কম্প্যাটিবল)
     - `order_status` (`ordered` | `received` | `cancelled`) — নতুন PO আইটেম শুরুতে `'ordered'` হিসেবে সেভ হবে (`synced_to_mysql = 0`); পুরোনো বিদ্যমান রো মাইগ্রেশনে `'received'` থাকবে।
     - `ordered_qty`, `ordered_items_json` (মূল অর্ডারকৃত Qty ও Variation সংরক্ষণ)
     - `qty`, `items_json` (প্রকৃত প্রাপ্ত Qty ও Variation)
     - `supplier_bill_amount`, `status`, `qty_adjustment_note`, `cancelled_at`, `cancel_reason`, `refund_amount`, `received_at`

3. **`purchase_qty_adjustments`:**
   - প্রতিটি প্রোডাক্টের Qty কম/বেশি হওয়ার তারিখ ও কারণসহ সম্পূর্ণ অডিট লগ।

4. **`supplier_payments`:**
   - `supplier_name`, `po_id`, `purchase_id` (নির্দিষ্ট প্রোডাক্ট আইটেম আইডি), `order_code`, `entry_type` (`payment` | `refund`), `amount`, `payment_method`, `payment_date`, `note`।
   - Check-mark দিয়ে একাধিক প্রোডাক্ট পেমেন্ট করলে প্রতিটি সিলেক্ট করা প্রোডাক্টের বিপরীতে সুনির্দিষ্ট অ্যালোকেশন রেকর্ড তৈরি হবে।

### খ) MySQL (Read/Write কেবল Stock Qty — Receive হওয়ার পর)
- **অর্ডার তৈরি করার সময় (`ordered`):** MySQL-এ কোনো স্টক যোগ হবে **না** (`synced_to_mysql = 0`)।
- **পণ্য হাতে পাওয়ার পর (`Receive / Qty Confirm`):** শুধুমাত্র প্রকৃত প্রাপ্ত (exact / short / excess) Qty অনুযায়ী MySQL `product_stocks.qty` ও `products.current_stock` বাড়বে (`synced_to_mysql = 1`)।
- **পরবর্তী সংশোধন বা বাতিল:** `received` হওয়ার পর Qty পরিবর্তন করলে পার্থক্য (`delta`) অনুযায়ী স্টক সমন্বয় হবে, আর `received` আইটেম Cancel করলে স্টক রিভার্স হবে (`ordered` অবস্থায় Cancel করলে MySQL স্টকে হাত দিতে হবে না)।
- সব PO, কস্ট, পেমেন্ট, রিফান্ড ও Qty হিস্ট্রি শুধুমাত্র **SQLite**-এ থাকবে।

---

## ৪. Backend API পরিকল্পনা (`src/server/api/`)

1. **`src/server/api/purchases.ts` & PO Endpoints:**
   - `GET /api/purchases/orders`: সব Supplier-wise Purchase Orders (`purchase_orders` + সংযুক্ত `product_purchases` আইটেম, স্ট্যাটাস সারসংক্ষেপ: Ordered / Received / Cancelled, মোট বিল, Paid, Due)।
   - `POST /api/purchases/orders`: Supplier-wise মাল্টি-প্রোডাক্ট Purchase Order তৈরি (`order_status = 'ordered'`, `synced_to_mysql = 0`) — প্রতিটি চেক-মার্ক করা প্রোডাক্টের নিজস্ব variation qty ও F–Z কস্টসহ আলাদা `product_purchases` রো সেভ হবে + অপশনাল initial payment।
   - `GET /api/purchases/by-product/:productId`: একটি নির্দিষ্ট প্রোডাক্টের সম্পূর্ণ আলাদা Purchase History (Read-Only ডেটা)।
   - `POST /api/purchases/:id/receive`: `ordered` অবস্থার নির্দিষ্ট প্রোডাক্ট আইটেম (অথবা পুরো PO)-এর প্রাপ্ত Variation Qty কনফার্ম করে (`exact` / `short` / `excess`), প্রথমবারের মতো **MySQL স্টকে যোগ করে** (`synced_to_mysql = 1`), F–Z কস্ট রিক্যালকুলেট করে এবং শর্ট হলে অপশনাল Refund রেকর্ড করে।
   - `POST /api/purchases/:id/adjust-qty`: আগে থেকেই `received` হওয়া প্রোডাক্ট আইটেমের Qty পরিবর্তন হলে (`delta = new - old`) MySQL স্টক ও কস্ট আপডেট এবং `purchase_qty_adjustments`-এ লগ রাখে।
   - `POST /api/purchases/:id/cancel`: PO-এর নির্দিষ্ট ১টি প্রোডাক্ট আইটেম বাতিল (`Cancelled`); `synced_to_mysql = 1` হলেই কেবল MySQL স্টক রিভার্স করবে (আর `ordered` অবস্থায় শুধু SQLite-এ বাতিল হবে) এবং রিফান্ড থাকলে `supplier_payments`-এ `'refund'` সেভ করবে।

2. **`src/server/api/suppliers.ts`:**
   - `GET /api/suppliers/:id/ledger`: সাপ্লায়ারের সব Purchase Order ও প্রোডাক্ট-ভিত্তিক Unpaid/Due এবং Refundable আইটেমের তালিকা + পেমেন্ট হিস্ট্রি।
   - `POST /api/suppliers/:id/payments/batch`: **Check-mark (`☑`)** করা একাধিক `purchase_id`-এর বিপরীতে একসাথে পেমেন্ট বা রিফান্ড ডিস্ট্রিবিউশন সেভ করা (`allocations: [{ purchase_id, amount }]`)।

---

## ৫. Frontend পেজ ও UI পরিবর্তন

| অংশ / পেজ | রুট | ভূমিকা ও মূল ফিচার |
|---|---|---|
| **Create Purchase Order / Product** | `/product-purchase` | Supplier বেছে ক্যাটালগ থেকে **Product Check-mark (`☑`)** দিয়ে এক বা একাধিক প্রোডাক্ট সিলেক্ট করা; প্রতিটি প্রোডাক্টের পাশে আলাদা **Variation Qty (G)** এবং নিজস্ব **Rate (F), Weight (J), Shipping Rate (K), BD Transport (O), Packaging (P), Platform (R), Demurrage (S), Final Price (Z)** ইনপুট (আগের ব্যাচের ভ্যালু অটো-সাজেশনসহ)। সেভ হবে **`Ordered`** হিসেবে (MySQL স্টক বাড়বে না)। |
| **Purchases & Purchase Orders** | `/purchases` | মূলত **Purchase Orders (PO-wise)** ও **Active/Ordered/Received/Cancelled ম্যানেজমেন্ট**। প্রতিটি PO খুলে নির্দিষ্ট প্রোডাক্টে **`Receive & Confirm Qty`** (এখানেই MySQL স্টকে যোগ হবে), **`Adjust Qty`**, ও **`Product Cancel & Refund`** করা যাবে। টেবিল থেকে অ্যাকশন জট কমানো হবে। |
| **Product Purchase History (নতুন পেজ)** | `/product-history` | সাইডবারে নতুন মেনু আইটেম। যেকোনো ১টি প্রোডাক্ট সিলেক্ট করলে শুধু ওই প্রোডাক্টের আলাদা Purchase History দেখাবে। **সম্পূর্ণ Read-Only (কোনো Action বাটন থাকবে না)**। |
| **Purchase Detail View Modal** | `PurchaseDetailModal.tsx` | সম্পূর্ণ **View-Only**। নিচের `Pay / Ledger`, `Adjust Qty`, `Cancel Purchase`, `Edit` বাটনগুলো সরিয়ে শুধু **`Close`** রাখা হবে। |
| **Suppliers & Payments** | `/suppliers` | `Pay / Ledger` মোডালে ওই সাপ্লায়ারের সব Due/Refundable প্রোডাক্ট চেকবক্সসহ দেখাবে — **Product Check-mark করে** পেমেন্ট বা রিফান্ড আপডেট করা যাবে। |

---

## ৬. চূড়ান্ত নিশ্চিতকৃত নিয়ম (Confirmed Decisions)

1. **Two-Step Stock Sync (`Ordered` → `Receive / Qty Confirm`):**
   - Supplier-wise Purchase Order তৈরি করলে প্রাথমিকভাবে **`Ordered`** স্ট্যাটাসে SQLite-এ সেভ হবে এবং তখন **MySQL স্টকে কিছু যোগ হবে না**।
   - পণ্য হাতে আসার পর PO ম্যানেজমেন্ট থেকে **`Receive & Qty Confirm`** করলে প্রকৃত প্রাপ্ত Qty (সঠিক / কম / বেশি) অনুযায়ী **MySQL variation stock (`product_stocks` ও `products.current_stock`) আপডেট হবে**।
2. **মাল্টি-প্রোডাক্ট PO-তে প্রতিটি প্রোডাক্টের আলাদা কস্ট ইনপুট:**
   - PO-তে প্রতিটি চেক-মার্ক করা প্রোডাক্টের পাশে তার নিজস্ব Variation Qty ও আলাদা **Rate (F), CN Courier (I), Weight (J), Shipping Rate (K), BD Transport (O), Packaging (P), Platform (R), Demurrage (S), Final Price (Z)** ইনপুট ফিল্ড থাকবে, যাতে প্রতি প্রোডাক্টের আলাদা Cost/Pc (`W`) এবং প্রোফিট মার্জিন নিখুঁতভাবে হিসাব হয়।
