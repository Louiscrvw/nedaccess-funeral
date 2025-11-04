import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchForm } from '../services/forms';
import { requireAuth } from '../middleware/auth';

const router = Router();

// List products (active + show_in_listing by default)
router.get('/', requireAuth, async (req, res) => {
  const qs = z.object({ active: z.coerce.boolean().default(true), listed: z.coerce.boolean().default(true) }).safeParse(req.query);
  const active = qs.success ? qs.data.active : true;
  const listed = qs.success ? qs.data.listed : true;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    let sql = 'SELECT id, key_slug as product_key, name, short_description, is_active, show_in_listing FROM products';
    const where: string[] = [];
    if (active) where.push('is_active=1');
    if (listed) where.push('show_in_listing=1');
    if (where.length) sql += ' WHERE ' + where.join(' AND ');
    sql += ' ORDER BY name';
    const rows = await AppDataSource.query(sql);
    res.json({ products: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'products_fetch_failed' });
  }
});

// Get active form by product key
router.get('/:key/form', requireAuth, async (req, res) => {
  const productKey = String(req.params.key || '').trim();
  const version = req.query.version ? Number(req.query.version) : undefined;
  if (!productKey) return res.status(400).json({ error: 'productKey_required' });
  try {
    const form = await fetchForm(productKey, version);
    if (!form) return res.status(404).json({ error: 'form_not_found' });
    res.json(form);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'form_fetch_failed' });
  }
});

export default router;


