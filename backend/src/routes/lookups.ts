import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { DropdownValue } from '../entities/ops/DropdownValue';

type CacheEntry = { data: Array<{ value: string; label: string }>; expiresAt: number };
const cache = new Map<string, CacheEntry>();
const TEN_MIN = 10 * 60 * 1000;

const router = Router();

router.get('/:category', requireAuth, async (req, res) => {
  const category = String(req.params.category || '').trim();
  const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase() : '';
  if (!category) return res.status(400).json({ error: 'category_required' });

  const cacheKey = `${category}`;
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
  const rows = await repo.find({
    where: { category, isActive: true },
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


