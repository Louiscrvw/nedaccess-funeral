import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';
import { idempotency } from '../middleware/idempotency';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchFormByProductId } from '../services/forms';
import { prefillFromKyc } from '../services/prefillFromKyc';

const router = Router();

router.post('/applications/:id/prefill-from-kyc', requireAuth, requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.update'), requireRecentKyc, idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const { lookupApplication } = await import('../queries/applications');
    const result = await lookupApplication(params.data.id, 'id, product_id');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const form = await fetchFormByProductId(Number(result.app.product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });
    const out = await prefillFromKyc(params.data.id, form as any);
    res.json(out);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'prefill_failed' });
  }
});

export default router;


