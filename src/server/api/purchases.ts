import express from 'express';
import pool from '../db.js';
import { getDb } from '../sqlite.js';
import { buildUploadUrl, getCurrentDateTime, getLocalDateString } from '../utils/orderParsers.js';

const router = express.Router();

// GET all purchases from SQLite + product catalog options from read-only MySQL
router.get('/', async (req, res) => {
  try {
    const db = getDb();
    const purchases = db
      .prepare('SELECT * FROM product_purchases ORDER BY purchase_date DESC, id DESC')
      .all() as any[];

    const summaryMap = new Map<string, any>();
    for (const p of purchases) {
      const key = `${p.product_id}::${p.product_name}`;
      const existing = summaryMap.get(key);
      if (existing) {
        existing.count += 1;
        existing.totalQty += Number(p.qty) || 0;
        existing.totalCost += Number(p.total_cost) || 0;
        if (p.purchase_date >= existing.lastDate) {
          existing.lastDate = p.purchase_date;
          existing.lastCost = Number(p.unit_cost) || 0;
        }
      } else {
        summaryMap.set(key, {
          product_id: p.product_id,
          name: p.product_name,
          count: 1,
          totalQty: Number(p.qty) || 0,
          totalCost: Number(p.total_cost) || 0,
          lastDate: p.purchase_date,
          lastCost: Number(p.unit_cost) || 0,
        });
      }
    }

    let catalogProducts: any[] = [];
    const thumbByProductId = new Map<number, string | null>();
    try {
      const [rows]: any = await pool.query(
        `SELECT p.id, p.name, p.unit_price, p.purchase_price, p.current_stock, u.file_name AS thumbnail_file_name
         FROM \`products\` p
         LEFT JOIN \`uploads\` u ON u.id = COALESCE(NULLIF(p.thumbnail_img, ''), SUBSTRING_INDEX(p.photos, ',', 1))
         ORDER BY p.name ASC`
      );
      catalogProducts = rows.map((r: any) => {
        const thumbnail_url = buildUploadUrl(r.thumbnail_file_name);
        thumbByProductId.set(Number(r.id), thumbnail_url);
        return {
          id: r.id,
          name: r.name,
          unit_price: r.unit_price,
          purchase_price: r.purchase_price,
          current_stock: r.current_stock,
          thumbnail_url,
        };
      });
    } catch {
      catalogProducts = [];
    }

    const enrichedPurchases = purchases.map((p) => ({
      ...p,
      thumbnail_url: thumbByProductId.get(Number(p.product_id)) || null,
    }));
    const enrichedSummary = Array.from(summaryMap.values()).map((s) => ({
      ...s,
      thumbnail_url: thumbByProductId.get(Number(s.product_id)) || null,
    }));

    res.json({
      success: true,
      purchases: enrichedPurchases,
      summary: enrichedSummary,
      catalog_products: catalogProducts,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST record a product purchase in SQLite and optionally update MySQL `products.current_stock` & `purchase_price`
router.post('/', async (req, res) => {
  try {
    const {
      product_id,
      product_name,
      variation = '',
      supplier = '',
      qty = 1,
      unit_cost = 0,
      purchase_date,
      sync_mysql_stock = true,
      update_purchase_price = true,
      note = '',
    } = req.body;

    const pid = Number(product_id);
    const qtyNum = Math.max(1, Number(qty) || 1);
    const unitCostNum = Math.max(0, Number(unit_cost) || 0);
    const totalCost = qtyNum * unitCostNum;
    const dateStr = purchase_date || getLocalDateString();

    if (!pid || !product_name) {
      return res.status(400).json({ error: 'Product selection is required.' });
    }

    if (sync_mysql_stock) {
      const now = getCurrentDateTime();
      if (update_purchase_price && unitCostNum > 0) {
        await pool.query(
          'UPDATE `products` SET `current_stock` = `current_stock` + ?, `purchase_price` = ?, `updated_at` = ? WHERE `id` = ?',
          [qtyNum, unitCostNum, now, pid]
        );
      } else {
        await pool.query(
          'UPDATE `products` SET `current_stock` = `current_stock` + ?, `updated_at` = ? WHERE `id` = ?',
          [qtyNum, now, pid]
        );
      }

      const variationStr = String(variation || '').trim();
      if (variationStr && variationStr !== 'Standard') {
        await pool.query(
          'UPDATE `product_stocks` SET `qty` = `qty` + ?, `updated_at` = ? WHERE `product_id` = ? AND `variant` = ?',
          [qtyNum, now, pid, variationStr]
        );
      } else {
        await pool.query(
          "UPDATE `product_stocks` SET `qty` = `qty` + ?, `updated_at` = ? WHERE `product_id` = ? AND (`variant` = '' OR `variant` IS NULL)",
          [qtyNum, now, pid]
        );
      }
    }

    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO product_purchases (product_id, product_name, variation, supplier, qty, unit_cost, total_cost, purchase_date, synced_to_mysql, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        pid,
        String(product_name),
        String(variation),
        String(supplier || 'Direct Supplier'),
        qtyNum,
        unitCostNum,
        totalCost,
        dateStr,
        sync_mysql_stock ? 1 : 0,
        String(note)
      );

    const created = db.prepare('SELECT * FROM product_purchases WHERE id = ?').get(info.lastInsertRowid);
    res.json({ success: true, purchase: created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM product_purchases WHERE id = ?').run(Number(req.params.id));
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
