import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { validateFormJson } from '../services/validation/formSchema';
import { rateLimit } from '../middleware/rateLimit';
import { audit } from '../services/audit';

const router = Router();

// Create product
router.post(
  '/products',
  requireAuth,
  requireRole('admin'),
  rateLimit({ windowMs: 60_000, max: 20 }),
  async (req, res) => {
  try {
    const { key_slug, name, listed } = req.body || {};
    if (!key_slug || !name) return res.status(400).json({ error: 'invalid_body' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const exists = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [key_slug]);
    if (exists.length) return res.status(409).json({ error: 'product_exists' });
    const [ins] = await AppDataSource.query(
      'INSERT INTO products (key_slug, name, is_listed) OUTPUT INSERTED.id VALUES (@0,@1,@2)',
      [key_slug, name, listed ? 1 : 0]
    );
    // Audit (avoid PII)
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'product.create',
      resourceType: 'product',
      resourceId: String(ins.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { key_slug }
    });
    return res.status(201).json({ id: ins.id });
  } catch (err) {
    console.error('[ADMIN/FORMS] create product failed:', err);
    return res.status(500).json({ error: 'create_product_failed' });
  }
});

// List products
router.get('/products', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT id, key_slug, name, is_listed FROM products ORDER BY created_at DESC');
    return res.json({ items: rows });
  } catch (err) {
    console.error('[ADMIN/FORMS] list products failed:', err);
    return res.status(500).json({ error: 'list_products_failed' });
  }
});

// Create new form draft
router.post(
  '/forms',
  requireAuth,
  requireRole('admin'),
  rateLimit({ windowMs: 60_000, max: 30 }),
  async (req, res) => {
  try {
    const { productKey, productId, json_schema } = req.body || {};
    if (!json_schema || (!productKey && !productId)) return res.status(400).json({ error: 'invalid_body' });
    const parsed = typeof json_schema === 'string' ? JSON.parse(json_schema) : json_schema;
    const v = validateFormJson(parsed);
    if (!v.valid) return res.status(400).json({ error: 'invalid_schema', details: v.issues });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    let pid = productId;
    if (!pid) {
      const rows = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
      if (!rows.length) return res.status(404).json({ error: 'product_not_found' });
      pid = rows[0].id;
    }
    const [ver] = await AppDataSource.query('SELECT TOP 1 COALESCE(MAX(version),0)+1 AS v FROM form_definitions WHERE product_id=@0', [pid]);
    const [ins] = await AppDataSource.query(
      'INSERT INTO form_definitions (product_id, version, json_schema, is_active) OUTPUT INSERTED.id VALUES (@0,@1,@2,0)',
      [pid, ver.v, JSON.stringify(parsed)]
    );
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.create',
      resourceType: 'form_definition',
      resourceId: String(ins.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { product_id: pid, version: ver.v }
    });
    return res.status(201).json({ id: ins.id, version: ver.v });
  } catch (err) {
    console.error('[ADMIN/FORMS] create form failed:', err);
    return res.status(500).json({ error: 'create_form_failed' });
  }
});

// Update draft form
router.put(
  '/forms/:id',
  requireAuth,
  requireRole('admin'),
  rateLimit({ windowMs: 60_000, max: 60 }),
  async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { json_schema } = req.body || {};
    if (!Number.isFinite(id) || !json_schema) return res.status(400).json({ error: 'invalid_body' });
    const parsed = typeof json_schema === 'string' ? JSON.parse(json_schema) : json_schema;
    const v = validateFormJson(parsed);
    if (!v.valid) return res.status(400).json({ error: 'invalid_schema', details: v.issues });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 id, is_active FROM form_definitions WHERE id=@0', [id]);
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    if (rows[0].is_active) return res.status(409).json({ error: 'cannot_edit_active_form' });
    await AppDataSource.query('UPDATE form_definitions SET json_schema=@1, updated_at=GETUTCDATE() WHERE id=@0', [id, JSON.stringify(parsed)]);
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.update',
      resourceType: 'form_definition',
      resourceId: String(id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { size_bytes: JSON.stringify(parsed).length }
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[ADMIN/FORMS] update form failed:', err);
    return res.status(500).json({ error: 'update_form_failed' });
  }
});

// Validate form JSON
router.post(
  '/forms/:id/validate',
  requireAuth,
  requireRole('admin'),
  rateLimit({ windowMs: 60_000, max: 120 }),
  async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 json_schema FROM form_definitions WHERE id=@0', [id]);
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    const schema = JSON.parse(rows[0].json_schema);
    const v = validateFormJson(schema);
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.validate',
      resourceType: 'form_definition',
      resourceId: String(id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { valid: v.valid }
    });
    return res.json({ valid: v.valid, details: v.valid ? null : v.issues });
  } catch (err) {
    console.error('[ADMIN/FORMS] validate form failed:', err);
    return res.status(500).json({ error: 'validate_form_failed' });
  }
});

// Activate form version
router.post(
  '/forms/:id/activate',
  requireAuth,
  requireRole('admin'),
  rateLimit({ windowMs: 60_000, max: 20 }),
  async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 id, product_id FROM form_definitions WHERE id=@0', [id]);
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    const pid = rows[0].product_id;
    await AppDataSource.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [pid]);
    await AppDataSource.query('UPDATE form_definitions SET is_active=1, updated_at=GETUTCDATE() WHERE id=@0', [id]);
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.activate',
      resourceType: 'form_definition',
      resourceId: String(id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { product_id: pid }
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[ADMIN/FORMS] activate form failed:', err);
    return res.status(500).json({ error: 'activate_form_failed' });
  }
});

// Get form
router.get('/forms/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 id, product_id, version, json_schema, is_active FROM form_definitions WHERE id=@0', [id]);
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    return res.json(rows[0]);
  } catch (err) {
    console.error('[ADMIN/FORMS] get form failed:', err);
    return res.status(500).json({ error: 'get_form_failed' });
  }
});

// Get latest form by productKey
router.get('/forms', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const productKey = String(req.query.productKey || '');
    if (!productKey) return res.status(400).json({ error: 'productKey_required' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query(
      `SELECT TOP 1 fd.id, fd.product_id, fd.version, fd.json_schema, fd.is_active
       FROM form_definitions fd
       JOIN products p ON p.id = fd.product_id
       WHERE p.key_slug=@0
       ORDER BY fd.created_at DESC`,
      [productKey]
    );
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    return res.json(rows[0]);
  } catch (err) {
    console.error('[ADMIN/FORMS] get latest form failed:', err);
    return res.status(500).json({ error: 'get_form_failed' });
  }
});

// Fetch active form by productKey explicitly
router.get('/forms/active', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const productKey = String(req.query.productKey || '');
    if (!productKey) return res.status(400).json({ error: 'productKey_required' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query(
      `SELECT TOP 1 fd.id, fd.product_id, fd.version, fd.json_schema, fd.is_active
       FROM form_definitions fd
       JOIN products p ON p.id = fd.product_id
       WHERE p.key_slug=@0 AND fd.is_active=1
       ORDER BY fd.updated_at DESC`,
      [productKey]
    );
    if (!rows.length) return res.status(404).json({ error: 'active_form_not_found' });
    return res.json(rows[0]);
  } catch (err) {
    console.error('[ADMIN/FORMS] get active form failed:', err);
    return res.status(500).json({ error: 'get_active_form_failed' });
  }
});

// Clone active → new draft version for a productKey
router.post('/forms/:productKey/clone-active-to-draft', requireAuth, requireRole('admin'), rateLimit({ windowMs: 60_000, max: 20 }), async (req, res) => {
  try {
    const productKey = String(req.params.productKey || '');
    if (!productKey) return res.status(400).json({ error: 'productKey_required' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const pid = prod[0].id;
    const act = await AppDataSource.query('SELECT TOP 1 id, json_schema FROM form_definitions WHERE product_id=@0 AND is_active=1 ORDER BY updated_at DESC', [pid]);
    if (!act.length) return res.status(404).json({ error: 'active_form_not_found' });
    const [ver] = await AppDataSource.query('SELECT TOP 1 COALESCE(MAX(version),0)+1 AS v FROM form_definitions WHERE product_id=@0', [pid]);
    const [ins] = await AppDataSource.query(
      'INSERT INTO form_definitions (product_id, version, json_schema, is_active) OUTPUT INSERTED.id VALUES (@0,@1,@2,0)',
      [pid, ver.v, act[0].json_schema]
    );
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.clone',
      resourceType: 'form_definition',
      resourceId: String(ins.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { product_id: pid, from_form_id: act[0].id, version: ver.v }
    });
    return res.status(201).json({ id: ins.id, version: ver.v });
  } catch (err) {
    console.error('[ADMIN/FORMS] clone active failed:', err);
    return res.status(500).json({ error: 'clone_active_failed' });
  }
});

// Preview: validate a JSON (not persisted)
router.post('/forms/preview', requireAuth, requireRole('admin'), rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
  try {
    const { json_schema } = req.body || {};
    if (!json_schema) return res.status(400).json({ error: 'invalid_body' });
    const parsed = typeof json_schema === 'string' ? JSON.parse(json_schema) : json_schema;
    const v = validateFormJson(parsed);
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.preview',
      resourceType: 'form_definition',
      resourceId: 'preview',
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { valid: v.valid }
    });
    return res.json({ valid: v.valid, details: v.valid ? null : v.issues });
  } catch (err) {
    console.error('[ADMIN/FORMS] preview failed:', err);
    return res.status(500).json({ error: 'preview_failed' });
  }
});

// Export form definition by id
router.get('/forms/:id/export', requireAuth, requireRole('admin'), rateLimit({ windowMs: 60_000, max: 30 }), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid_id' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 id, version, json_schema FROM form_definitions WHERE id=@0', [id]);
    if (!rows.length) return res.status(404).json({ error: 'form_not_found' });
    const { version, json_schema } = rows[0];
    const buf = Buffer.from(json_schema, 'utf8');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="form_${id}_v${version}.json"`);
    await audit({
      actorId: String(req.user?.id || 'unknown'),
      action: 'form.export',
      resourceType: 'form_definition',
      resourceId: String(id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { version }
    });
    return res.status(200).send(buf);
  } catch (err) {
    console.error('[ADMIN/FORMS] export failed:', err);
    return res.status(500).json({ error: 'export_failed' });
  }
});

export default router;


