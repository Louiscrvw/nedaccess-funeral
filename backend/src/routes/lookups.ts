import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { DropdownValue } from '../entities/ops/DropdownValue';
import { FindOptionsWhere } from 'typeorm';

type CacheEntry = { data: Array<{ value: string; label: string }>; expiresAt: number };
const cache = new Map<string, CacheEntry>();
const TEN_MIN = 10 * 60 * 1000;

const router = Router();

/**
 * GET /lookups/:category
 * 
 * Query params:
 *   - q: search string to filter by value or label
 *   - parentValue: filter by parent value (for dependent/cascading dropdowns)
 * 
 * Examples:
 *   GET /lookups/bank_name -> all banks
 *   GET /lookups/bank_branch?parentValue=Nedbank -> only Nedbank branches
 */
router.get('/:category', requireAuth, async (req, res) => {
  const category = String(req.params.category || '').trim();
  const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase() : '';
  const parentValue = typeof req.query.parentValue === 'string' ? req.query.parentValue.trim() : null;
  
  if (!category) return res.status(400).json({ error: 'category_required' });

  // Include parentValue in cache key for dependent dropdowns
  const cacheKey = parentValue ? `${category}:parent:${parentValue}` : category;
  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    const filtered = q
      ? cached.data.filter((i) => i.label.toLowerCase().includes(q) || i.value.toLowerCase().includes(q))
      : cached.data;
    if (!filtered.length) return res.status(404).json([]);
    return res.json(filtered);
  }

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const repo = AppDataSource.getRepository(DropdownValue);
  
  // Build where conditions
  const where: FindOptionsWhere<DropdownValue> = { category, isActive: true };
  if (parentValue) {
    where.parentValue = parentValue;
  }
  
  const rows = await repo.find({
    where,
    order: { sortOrder: 'ASC' as const },
    select: { value: true, label: true },
  });

  // Deduplicate by value (keep first occurrence) to prevent duplicate dropdown options
  // This handles cases where duplicate entries exist in the database despite unique constraint
  const seen = new Set<string>();
  const data: Array<{ value: string; label: string }> = [];
  for (const row of rows) {
    if (!seen.has(row.value)) {
      seen.add(row.value);
      data.push({ value: row.value, label: row.label });
    }
  }
  
  cache.set(cacheKey, { data, expiresAt: now + TEN_MIN });

  const filtered = q ? data.filter((i) => i.label.toLowerCase().includes(q) || i.value.toLowerCase().includes(q)) : data;
  if (!filtered.length) return res.status(404).json([]);
  return res.json(filtered);
});

export default router;


