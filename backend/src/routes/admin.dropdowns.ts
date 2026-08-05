import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { dropdownCategories as QDropdownCategories, dropdownValues as QDropdownValues } from '../queries';
import { invalidateLookupCategory } from '../services/lookupsCache';
import { parseBulkImportFile, diffBulkImportRows, applyBulkImportRows } from '../services/dropdownBulkImport';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

function actorIp(req: any): string | null {
  return (req.headers['x-forwarded-for'] as string) || req.ip || null;
}

// ============================================================================
// DROPDOWN CATEGORIES
// ============================================================================

/**
 * GET /admin/dropdown-categories
 * List all dropdown categories.
 */
router.get('/dropdown-categories', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const categories = await QDropdownCategories.listCategories();
    return res.json({ categories });
  } catch (err) {
    logger.error('Failed to list dropdown categories', { err });
    return res.status(500).json({ error: 'list_categories_failed' });
  }
});

const createCategorySchema = z.object({
  category_key: z.string().min(1).max(120).regex(/^[a-z][a-z0-9_]*$/, 'category_key must be lowercase with underscores'),
  label: z.string().min(1).max(200),
  description: z.string().max(500).nullable().optional(),
  parent_category: z.string().max(120).nullable().optional(),
});

/**
 * POST /admin/dropdown-categories
 * Create a new dropdown category, optionally declared as a cascading child of another.
 */
router.post('/dropdown-categories', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const parsed = createCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }
    const { category_key, label, description, parent_category } = parsed.data;

    const existing = await QDropdownCategories.getCategoryByKey(category_key);
    if (existing) {
      return res.status(409).json({ error: 'duplicate_category', message: `Category '${category_key}' already exists` });
    }

    if (parent_category) {
      const parent = await QDropdownCategories.getCategoryByKey(parent_category);
      if (!parent) {
        return res.status(400).json({ error: 'invalid_parent_category', message: `Parent category '${parent_category}' does not exist` });
      }
    }

    await QDropdownCategories.createCategory({
      category_key,
      label,
      description: description ?? null,
      parent_category: parent_category ?? null,
      created_by: String(req.user!.id),
    });

    await audit({
      actorId: String(req.user!.id),
      action: 'dropdown_category.create',
      resourceType: 'dropdown_category',
      resourceId: category_key,
      applicationId: null,
      ip: actorIp(req),
      meta: { category_key, parent_category: parent_category ?? null },
    });

    return res.status(201).json({ ok: true, category_key });
  } catch (err) {
    logger.error('Failed to create dropdown category', { err });
    return res.status(500).json({ error: 'create_category_failed' });
  }
});

// ============================================================================
// DROPDOWN VALUES
// ============================================================================

/**
 * GET /admin/dropdown-categories/:categoryKey/values
 * List every value (active and inactive) for a category.
 */
router.get('/dropdown-categories/:categoryKey/values', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const categoryKey = String(req.params.categoryKey || '').trim();
    const category = await QDropdownCategories.getCategoryByKey(categoryKey);
    if (!category) return res.status(404).json({ error: 'category_not_found' });

    const values = await QDropdownValues.getAllDropdownValuesForCategory(categoryKey);
    return res.json({ category, values });
  } catch (err) {
    logger.error('Failed to list dropdown values', { err });
    return res.status(500).json({ error: 'list_values_failed' });
  }
});

const createValueSchema = z.object({
  value: z.string().min(1).max(120),
  label: z.string().min(1).max(160),
  isActive: z.boolean().optional(),
  parentValue: z.string().max(120).nullable().optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * POST /admin/dropdown-categories/:categoryKey/values
 * Create a single value in a category. Rejects a duplicate (category, value) pair —
 * unlike bulk import, which upserts.
 */
router.post('/dropdown-categories/:categoryKey/values', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const categoryKey = String(req.params.categoryKey || '').trim();
    const category = await QDropdownCategories.getCategoryByKey(categoryKey);
    if (!category) return res.status(404).json({ error: 'category_not_found' });

    const parsed = createValueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }
    const { value, label, parentValue } = parsed.data;
    const isActive = parsed.data.isActive ?? true;

    const existing = await QDropdownValues.getDropdownValueByCategoryAndValue(categoryKey, value);
    if (Array.isArray(existing) && existing.length) {
      return res.status(409).json({ error: 'duplicate_value', message: `Value '${value}' already exists in category '${categoryKey}'` });
    }

    const sortOrder = parsed.data.sortOrder ?? (await QDropdownValues.getMaxSortOrderForCategory(categoryKey)) + 1;

    await QDropdownValues.bulkUpsertDropdownValues(
      categoryKey,
      [{ value, label, isActive, sortOrder, parentValue: parentValue ?? null }],
      category.parent_category
    );

    invalidateLookupCategory(categoryKey);

    await audit({
      actorId: String(req.user!.id),
      action: 'dropdown_value.create',
      resourceType: 'dropdown_value',
      resourceId: `${categoryKey}:${value}`,
      applicationId: null,
      ip: actorIp(req),
      meta: { category: categoryKey, value },
    });

    return res.status(201).json({ ok: true });
  } catch (err) {
    logger.error('Failed to create dropdown value', { err });
    return res.status(500).json({ error: 'create_value_failed' });
  }
});

const updateValueSchema = z.object({
  value: z.string().min(1).max(120).optional(),
  label: z.string().min(1).max(160).optional(),
  isActive: z.boolean().optional(),
  parentValue: z.string().max(120).nullable().optional(),
  sortOrder: z.number().int().optional(),
});

/**
 * PATCH /admin/dropdown-values/:id
 * Edit any column of a value by id, including its code (`value`) and is_active
 * (the only supported way to "deactivate" a value — no hard delete).
 */
router.patch('/dropdown-values/:id', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const id = req.params.id as string;
    const existing = await QDropdownValues.getDropdownValueById(id);
    if (!existing) return res.status(404).json({ error: 'dropdown_value_not_found' });

    const parsed = updateValueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }

    if (parsed.data.value !== undefined && parsed.data.value !== existing.value) {
      const dup = await QDropdownValues.getDropdownValueByCategoryAndValue(existing.category, parsed.data.value);
      const dupRows = Array.isArray(dup) ? dup : [];
      if (dupRows.length && String(dupRows[0].id) !== String(id)) {
        return res.status(409).json({ error: 'duplicate_value', message: `Value '${parsed.data.value}' already exists in category '${existing.category}'` });
      }
    }

    // Filter out undefined values for exactOptionalPropertyTypes compliance
    const updateData: {
      value?: string;
      label?: string;
      isActive?: boolean;
      sortOrder?: number;
      parentValue?: string | null;
      categoryParentCategory?: string | null;
    } = {};
    if (parsed.data.value !== undefined) updateData.value = parsed.data.value;
    if (parsed.data.label !== undefined) updateData.label = parsed.data.label;
    if (parsed.data.isActive !== undefined) updateData.isActive = parsed.data.isActive;
    if (parsed.data.sortOrder !== undefined) updateData.sortOrder = parsed.data.sortOrder;
    if (parsed.data.parentValue !== undefined) {
      updateData.parentValue = parsed.data.parentValue;
      // parent_category must travel with parent_value (see updateDropdownValueFull's jsdoc).
      const owningCategory = await QDropdownCategories.getCategoryByKey(existing.category);
      updateData.categoryParentCategory = owningCategory?.parent_category ?? null;
    }

    await QDropdownValues.updateDropdownValueFull(id, updateData);
    invalidateLookupCategory(existing.category);

    await audit({
      actorId: String(req.user!.id),
      action: 'dropdown_value.update',
      resourceType: 'dropdown_value',
      resourceId: String(id),
      applicationId: null,
      ip: actorIp(req),
      meta: { category: existing.category, updatedFields: Object.keys(updateData) },
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to update dropdown value', { err });
    return res.status(500).json({ error: 'update_value_failed' });
  }
});

const reorderSchema = z.object({
  ids: z.array(z.union([z.string(), z.number()])).min(1),
});

/**
 * POST /admin/dropdown-categories/:categoryKey/values/reorder
 * Persist a new drag-and-drop order: `ids` is the full list of value ids in their
 * new display order.
 */
router.post('/dropdown-categories/:categoryKey/values/reorder', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  try {
    const categoryKey = String(req.params.categoryKey || '').trim();
    const category = await QDropdownCategories.getCategoryByKey(categoryKey);
    if (!category) return res.status(404).json({ error: 'category_not_found' });

    const parsed = reorderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }

    await QDropdownValues.reorderDropdownValues(categoryKey, parsed.data.ids);
    invalidateLookupCategory(categoryKey);

    await audit({
      actorId: String(req.user!.id),
      action: 'dropdown_value.reorder',
      resourceType: 'dropdown_category',
      resourceId: categoryKey,
      applicationId: null,
      ip: actorIp(req),
      meta: { category: categoryKey, count: parsed.data.ids.length },
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to reorder dropdown values', { err });
    return res.status(500).json({ error: 'reorder_failed' });
  }
});

// ============================================================================
// BULK IMPORT (preview -> commit)
// ============================================================================

/**
 * POST /admin/dropdown-categories/:categoryKey/values/bulk-import/preview
 * Parses the uploaded CSV/JSON file and diffs it against existing rows without
 * writing anything, so the admin can catch mistakes before committing.
 */
router.post(
  '/dropdown-categories/:categoryKey/values/bulk-import/preview',
  requireAuth,
  requireRole('admin'),
  upload.single('file'),
  async (req, res) => {
    try {
      const categoryKey = String(req.params.categoryKey || '').trim();
      const category = await QDropdownCategories.getCategoryByKey(categoryKey);
      if (!category) return res.status(404).json({ error: 'category_not_found' });

      if (!req.file) return res.status(400).json({ error: 'file_required' });

      const parsedRows = parseBulkImportFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      const summary = await diffBulkImportRows(categoryKey, parsedRows);
      return res.json({ summary });
    } catch (err: any) {
      if (err?.message === 'invalid_json' || err?.message === 'json_must_be_array') {
        return res.status(400).json({ error: err.message });
      }
      logger.error('Failed to preview dropdown bulk import', { err });
      return res.status(500).json({ error: 'bulk_import_preview_failed' });
    }
  }
);

/**
 * POST /admin/dropdown-categories/:categoryKey/values/bulk-import/commit
 * Re-parses and re-applies the same uploaded file via the shared bulk-upsert query
 * (update existing rows matching by category+code, insert new ones).
 */
router.post(
  '/dropdown-categories/:categoryKey/values/bulk-import/commit',
  requireAuth,
  requireRole('admin'),
  idempotency(),
  upload.single('file'),
  async (req, res) => {
    try {
      const categoryKey = String(req.params.categoryKey || '').trim();
      const category = await QDropdownCategories.getCategoryByKey(categoryKey);
      if (!category) return res.status(404).json({ error: 'category_not_found' });

      if (!req.file) return res.status(400).json({ error: 'file_required' });

      const parsedRows = parseBulkImportFile(req.file.buffer, req.file.originalname, req.file.mimetype);
      const result = await applyBulkImportRows(categoryKey, parsedRows, category.parent_category);

      invalidateLookupCategory(categoryKey);

      await audit({
        actorId: String(req.user!.id),
        action: 'dropdown_value.bulk_import',
        resourceType: 'dropdown_category',
        resourceId: categoryKey,
        applicationId: null,
        ip: actorIp(req),
        meta: { category: categoryKey, inserted: result.inserted, updated: result.updated, skipped: result.skipped },
      });

      return res.json({ ok: true, inserted: result.inserted, updated: result.updated, skipped: result.skipped, summary: result.summary });
    } catch (err: any) {
      if (err?.message === 'invalid_json' || err?.message === 'json_must_be_array') {
        return res.status(400).json({ error: err.message });
      }
      logger.error('Failed to commit dropdown bulk import', { err });
      return res.status(500).json({ error: 'bulk_import_commit_failed' });
    }
  }
);

export default router;
