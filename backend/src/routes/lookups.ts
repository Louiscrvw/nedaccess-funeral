import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { dropdownValues as QDropdownValues } from '../queries';
import { getCachedLookup, setCachedLookup } from '../services/lookupsCache';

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

  const cached = getCachedLookup(category, parentValue);
  // Never serve cached empty parent-filtered results — allows branch seeding to take effect immediately
  if (cached && !(parentValue && cached.data.length === 0)) {
    const filtered = q
      ? cached.data.filter((i) => i.label.toLowerCase().includes(q) || i.value.toLowerCase().includes(q))
      : cached.data;
    return res.json(filtered);
  }

  const rows = await QDropdownValues.getDropdownValuesByCategory(category, parentValue);

  // Deduplicate by value (keep first occurrence) to prevent duplicate dropdown options
  const seen = new Set<string>();
  const data: Array<{ value: string; label: string }> = [];
  for (const row of rows) {
    if (!seen.has(row.value)) {
      seen.add(row.value);
      data.push({ value: row.value, label: row.label });
    }
  }

  if (!(parentValue && data.length === 0)) {
    setCachedLookup(category, parentValue, data);
  }

  const filtered = q ? data.filter((i) => i.label.toLowerCase().includes(q) || i.value.toLowerCase().includes(q)) : data;
  return res.json(filtered);
});

export default router;
