import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { z } from 'zod';
import { processIdentity } from '../services/kyc';
import { audit } from '../services/audit';

const router = Router();

const bodySchema = z.object({
  applicationId: z.coerce.number().int().positive().optional(),
  userId: z.string().min(1).optional(),
  source: z.enum(['application','kyc']).default('application'),
  kycSessionId: z.coerce.number().int().positive(),
  idFrontDocId: z.coerce.number().int().positive().optional(),
  idBackDocId: z.coerce.number().int().positive().optional(),
  selfieDocId: z.coerce.number().int().positive().optional(),
}).refine((v) => (v.source === 'application' ? !!v.applicationId : !!v.userId), { message: 'scope_mismatch' });

router.post('/kyc/identity/parse', requireAuth, async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  try {
    const out = await processIdentity({
      applicationId: parsed.data.applicationId ?? null,
      userId: parsed.data.userId ?? null,
      docSource: parsed.data.source,
      kycSessionId: parsed.data.kycSessionId,
      idFrontDocId: parsed.data.idFrontDocId ?? undefined,
      idBackDocId: parsed.data.idBackDocId ?? undefined,
      selfieDocId: parsed.data.selfieDocId ?? undefined,
    });
    await audit({
      actorId: req.user!.id,
      action: 'kyc.identity.parse',
      resourceType: parsed.data.source === 'application' ? 'application' : 'user',
      resourceId: parsed.data.source === 'application' ? String(parsed.data.applicationId) : String(parsed.data.userId),
      applicationId: parsed.data.source === 'application' ? String(parsed.data.applicationId) : null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { kycSessionId: parsed.data.kycSessionId },
    });
    res.json(out);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'kyc_identity_failed' });
  }
});

export default router;


