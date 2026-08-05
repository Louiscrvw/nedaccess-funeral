/**
 * Tests for the Dropdown Values Maintenance admin routes (routes/admin.dropdowns.ts).
 *
 * Follows the seam established by agent-client-email-id-guard.test.ts: mount a single
 * route module in a bare Express app, mock the queries module and auth middleware, and
 * assert on HTTP responses (status codes, bodies, and which query functions were called
 * with what arguments) rather than internals.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ── Mutable "current user" so tests can flip roles for role-enforcement cases ──────

let currentUser: { id: number; roles: string[] } | null = { id: 1, roles: ['admin'] };

vi.mock('../middleware/auth', () => ({
  requireAuth: (req: any, res: any, next: any) => {
    if (!currentUser) return res.status(401).json({ error: 'unauthorized' });
    req.user = currentUser;
    next();
  },
  requireRole:
    (...roles: string[]) =>
    (req: any, res: any, next: any) => {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' });
      const userRoles: string[] = req.user.roles || [];
      if (!roles.some((r) => userRoles.includes(r))) return res.status(403).json({ error: 'forbidden' });
      next();
    },
}));

vi.mock('../services/audit', () => ({ audit: vi.fn().mockResolvedValue(undefined) }));

vi.mock('../services/lookupsCache', () => ({ invalidateLookupCategory: vi.fn() }));

vi.mock('../services/dropdownBulkImport', () => ({
  parseBulkImportFile: vi.fn(),
  diffBulkImportRows: vi.fn(),
  applyBulkImportRows: vi.fn(),
}));

vi.mock('../queries', async () => {
  const QDropdownCategories = {
    listCategories: vi.fn().mockResolvedValue([]),
    getCategoryByKey: vi.fn(),
    createCategory: vi.fn().mockResolvedValue(undefined),
  };
  const QDropdownValues = {
    getDropdownValueByCategoryAndValue: vi.fn().mockResolvedValue([]),
    getAllDropdownValuesForCategory: vi.fn().mockResolvedValue([]),
    getDropdownValueById: vi.fn(),
    updateDropdownValueFull: vi.fn().mockResolvedValue(undefined),
    bulkUpsertDropdownValues: vi.fn().mockResolvedValue({ inserted: 1, updated: 0 }),
    reorderDropdownValues: vi.fn().mockResolvedValue(undefined),
    getMaxSortOrderForCategory: vi.fn().mockResolvedValue(-1),
  };
  return { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues };
});

// ── Test app setup ────────────────────────────────────────────────────────────

async function buildApp() {
  const { default: adminDropdowns } = await import('../routes/admin.dropdowns');
  const app = express();
  app.use(express.json());
  app.use('/admin', adminDropdowns);
  return app;
}

describe('admin.dropdowns routes', () => {
  let app: express.Express;

  beforeEach(async () => {
    vi.clearAllMocks();
    currentUser = { id: 1, roles: ['admin'] };
    app = await buildApp();
  });

  describe('POST /admin/dropdown-categories', () => {
    it('201 — creates a category', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(undefined);

      const res = await request(app)
        .post('/admin/dropdown-categories')
        .send({ category_key: 'loan_purpose', label: 'Loan Purpose' });

      expect(res.status).toBe(201);
      expect(res.body.category_key).toBe('loan_purpose');
      expect(vi.mocked(QDropdownCategories.createCategory)).toHaveBeenCalledWith(
        expect.objectContaining({ category_key: 'loan_purpose', label: 'Loan Purpose', created_by: '1' })
      );
    });

    it('409 duplicate_category — rejects an existing category key', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({
        category_key: 'loan_purpose',
        label: 'Loan Purpose',
        description: null,
        parent_category: null,
        created_at: '',
        updated_at: '',
        created_by: null,
        updated_by: null,
      });

      const res = await request(app)
        .post('/admin/dropdown-categories')
        .send({ category_key: 'loan_purpose', label: 'Loan Purpose' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('duplicate_category');
      expect(vi.mocked(QDropdownCategories.createCategory)).not.toHaveBeenCalled();
    });

    it('400 invalid_parent_category — rejects an unknown parent category', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(undefined);

      const res = await request(app)
        .post('/admin/dropdown-categories')
        .send({ category_key: 'bank_branch', label: 'Bank Branch', parent_category: 'nonexistent_category' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('invalid_parent_category');
    });

    it('403 forbidden — non-admin user is rejected', async () => {
      currentUser = { id: 2, roles: ['ops'] };
      const res = await request(app)
        .post('/admin/dropdown-categories')
        .send({ category_key: 'loan_purpose', label: 'Loan Purpose' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('forbidden');
    });
  });

  describe('POST /admin/dropdown-categories/:categoryKey/values', () => {
    const category = {
      category_key: 'loan_purpose',
      label: 'Loan Purpose',
      description: null,
      parent_category: null,
      created_at: '',
      updated_at: '',
      created_by: null,
      updated_by: null,
    };

    it('201 — creates a value', async () => {
      const { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(category);
      vi.mocked(QDropdownValues.getDropdownValueByCategoryAndValue).mockResolvedValue([]);
      vi.mocked(QDropdownValues.getMaxSortOrderForCategory).mockResolvedValue(2);

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values')
        .send({ value: 'home_renovation', label: 'Home Renovation' });

      expect(res.status).toBe(201);
      expect(vi.mocked(QDropdownValues.bulkUpsertDropdownValues)).toHaveBeenCalledWith(
        'loan_purpose',
        [expect.objectContaining({ value: 'home_renovation', label: 'Home Renovation', isActive: true, sortOrder: 3 })],
        null
      );
    });

    it('201 — passes the owning category\'s parent_category through for a cascading category', async () => {
      const { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({ ...category, category_key: 'bank_branch', parent_category: 'bank_name' });
      vi.mocked(QDropdownValues.getDropdownValueByCategoryAndValue).mockResolvedValue([]);
      vi.mocked(QDropdownValues.getMaxSortOrderForCategory).mockResolvedValue(-1);

      const res = await request(app)
        .post('/admin/dropdown-categories/bank_branch/values')
        .send({ value: 'sandton', label: 'Sandton', parentValue: 'nedbank' });

      expect(res.status).toBe(201);
      expect(vi.mocked(QDropdownValues.bulkUpsertDropdownValues)).toHaveBeenCalledWith(
        'bank_branch',
        [expect.objectContaining({ value: 'sandton', label: 'Sandton', parentValue: 'nedbank' })],
        'bank_name'
      );
    });

    it('404 category_not_found — rejects a value for an unknown category', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(undefined);

      const res = await request(app)
        .post('/admin/dropdown-categories/nonexistent/values')
        .send({ value: 'x', label: 'X' });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('category_not_found');
    });

    it('409 duplicate_value — rejects an existing (category, value) pair outside bulk import', async () => {
      const { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(category);
      vi.mocked(QDropdownValues.getDropdownValueByCategoryAndValue).mockResolvedValue([{ id: 5 }] as any);

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values')
        .send({ value: 'home_renovation', label: 'Home Renovation' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('duplicate_value');
      expect(vi.mocked(QDropdownValues.bulkUpsertDropdownValues)).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /admin/dropdown-values/:id', () => {
    const existingValue = {
      id: 10,
      category: 'loan_purpose',
      value: 'home_renovation',
      label: 'Home Renovation',
      is_active: 1,
      sort_order: 1,
      parent_category: null,
      parent_value: null,
    };

    it('200 — edits a value label', async () => {
      const { dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownValues.getDropdownValueById).mockResolvedValue(existingValue as any);

      const res = await request(app)
        .patch('/admin/dropdown-values/10')
        .send({ label: 'Home Improvement' });

      expect(res.status).toBe(200);
      expect(vi.mocked(QDropdownValues.updateDropdownValueFull)).toHaveBeenCalledWith('10', { label: 'Home Improvement' });
    });

    it('200 — deactivates a value', async () => {
      const { dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownValues.getDropdownValueById).mockResolvedValue(existingValue as any);

      const res = await request(app)
        .patch('/admin/dropdown-values/10')
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(vi.mocked(QDropdownValues.updateDropdownValueFull)).toHaveBeenCalledWith('10', { isActive: false });
    });

    it('404 dropdown_value_not_found — unknown id', async () => {
      const { dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownValues.getDropdownValueById).mockResolvedValue(undefined);

      const res = await request(app).patch('/admin/dropdown-values/999').send({ label: 'X' });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('dropdown_value_not_found');
    });

    it('200 — updating parentValue also syncs parent_category from the owning category', async () => {
      const { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues } = await import('../queries');
      const branchValue = { ...existingValue, category: 'bank_branch', parent_category: 'bank_name', parent_value: 'nedbank' };
      vi.mocked(QDropdownValues.getDropdownValueById).mockResolvedValue(branchValue as any);
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({
        category_key: 'bank_branch',
        label: 'Bank Branch',
        description: null,
        parent_category: 'bank_name',
        created_at: '',
        updated_at: '',
        created_by: null,
        updated_by: null,
      });

      const res = await request(app)
        .patch('/admin/dropdown-values/10')
        .send({ parentValue: 'absa' });

      expect(res.status).toBe(200);
      expect(vi.mocked(QDropdownValues.updateDropdownValueFull)).toHaveBeenCalledWith('10', {
        parentValue: 'absa',
        categoryParentCategory: 'bank_name',
      });
    });

    it('409 duplicate_value — renaming the code to one already used in the category', async () => {
      const { dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownValues.getDropdownValueById).mockResolvedValue(existingValue as any);
      vi.mocked(QDropdownValues.getDropdownValueByCategoryAndValue).mockResolvedValue([{ id: 99 }] as any);

      const res = await request(app)
        .patch('/admin/dropdown-values/10')
        .send({ value: 'debt_consolidation' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('duplicate_value');
      expect(vi.mocked(QDropdownValues.updateDropdownValueFull)).not.toHaveBeenCalled();
    });
  });

  describe('POST /admin/dropdown-categories/:categoryKey/values/reorder', () => {
    it('200 — persists the new order', async () => {
      const { dropdownCategories: QDropdownCategories, dropdownValues: QDropdownValues } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({
        category_key: 'loan_purpose',
        label: 'Loan Purpose',
        description: null,
        parent_category: null,
        created_at: '',
        updated_at: '',
        created_by: null,
        updated_by: null,
      });

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values/reorder')
        .send({ ids: [30, 10, 20] });

      expect(res.status).toBe(200);
      expect(vi.mocked(QDropdownValues.reorderDropdownValues)).toHaveBeenCalledWith('loan_purpose', [30, 10, 20]);
    });
  });

  describe('POST /admin/dropdown-categories/:categoryKey/values/bulk-import/preview', () => {
    it('200 — reports new/updated/unchanged/error counts for the uploaded file', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      const { parseBulkImportFile, diffBulkImportRows } = await import('../services/dropdownBulkImport');

      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({
        category_key: 'loan_purpose',
        label: 'Loan Purpose',
        description: null,
        parent_category: null,
        created_at: '',
        updated_at: '',
        created_by: null,
        updated_by: null,
      });
      vi.mocked(parseBulkImportFile).mockReturnValue([
        { rowNumber: 1, value: 'a', label: 'A', isActive: true, sortOrder: null, parentValue: null },
      ]);
      vi.mocked(diffBulkImportRows).mockResolvedValue({
        totalRows: 4,
        newCount: 1,
        updatedCount: 1,
        unchangedCount: 1,
        errorCount: 1,
        rows: [],
      });

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values/bulk-import/preview')
        .attach('file', Buffer.from('value,label\na,A'), 'values.csv');

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual(
        expect.objectContaining({ totalRows: 4, newCount: 1, updatedCount: 1, unchangedCount: 1, errorCount: 1 })
      );
    });

    it('400 file_required — no file attached', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue({
        category_key: 'loan_purpose',
        label: 'Loan Purpose',
        description: null,
        parent_category: null,
        created_at: '',
        updated_at: '',
        created_by: null,
        updated_by: null,
      });

      const res = await request(app).post('/admin/dropdown-categories/loan_purpose/values/bulk-import/preview');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('file_required');
    });
  });

  describe('POST /admin/dropdown-categories/:categoryKey/values/bulk-import/commit', () => {
    const category = {
      category_key: 'loan_purpose',
      label: 'Loan Purpose',
      description: null,
      parent_category: null,
      created_at: '',
      updated_at: '',
      created_by: null,
      updated_by: null,
    };

    it('200 — applies the upload via applyBulkImportRows and audits the result', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      const { audit } = await import('../services/audit');
      const { parseBulkImportFile, applyBulkImportRows } = await import('../services/dropdownBulkImport');

      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(category);
      vi.mocked(parseBulkImportFile).mockReturnValue([
        { rowNumber: 1, value: 'a', label: 'A', isActive: true, sortOrder: null, parentValue: null },
      ]);
      vi.mocked(applyBulkImportRows).mockResolvedValue({
        inserted: 2,
        updated: 1,
        skipped: 1,
        summary: { totalRows: 4, newCount: 2, updatedCount: 1, unchangedCount: 0, errorCount: 1, rows: [] },
      });

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values/bulk-import/commit')
        .attach('file', Buffer.from('value,label\na,A'), 'values.csv');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(expect.objectContaining({ ok: true, inserted: 2, updated: 1, skipped: 1 }));
      expect(vi.mocked(applyBulkImportRows)).toHaveBeenCalledWith('loan_purpose', expect.any(Array), null);
      expect(vi.mocked(audit)).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'dropdown_value.bulk_import', meta: expect.objectContaining({ inserted: 2, updated: 1, skipped: 1 }) })
      );
    });

    it('404 category_not_found — rejects an unknown category', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(undefined);

      const res = await request(app)
        .post('/admin/dropdown-categories/nonexistent/values/bulk-import/commit')
        .attach('file', Buffer.from('value,label\na,A'), 'values.csv');

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('category_not_found');
    });

    it('400 file_required — no file attached', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(category);

      const res = await request(app).post('/admin/dropdown-categories/loan_purpose/values/bulk-import/commit');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('file_required');
    });

    it('400 invalid_json — malformed JSON upload surfaces the parser error', async () => {
      const { dropdownCategories: QDropdownCategories } = await import('../queries');
      const { parseBulkImportFile } = await import('../services/dropdownBulkImport');
      vi.mocked(QDropdownCategories.getCategoryByKey).mockResolvedValue(category);
      vi.mocked(parseBulkImportFile).mockImplementation(() => {
        throw new Error('invalid_json');
      });

      const res = await request(app)
        .post('/admin/dropdown-categories/loan_purpose/values/bulk-import/commit')
        .attach('file', Buffer.from('{not json'), 'values.json');

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('invalid_json');
    });
  });
});
