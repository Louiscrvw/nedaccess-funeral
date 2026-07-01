import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { env } from '../config/env';
import { kycReset as QKycReset } from '../queries';
import { audit } from '../services/audit';

const router = Router();
router.use(requireAuth);

router.post('/users/:userId/kyc-reset', async (req, res) => {
  if (!env.ALLOW_KYC_RESET) {
    return res.status(403).json({ error: 'kyc_reset_not_enabled' });
  }

  if (!req.user?.roles?.includes('super_admin')) {
    return res.status(403).json({ error: 'forbidden' });
  }

  const { userId } = req.params;
  if (!userId || isNaN(Number(userId))) {
    return res.status(400).json({ error: 'invalid_user_id' });
  }

  try {
    await QKycReset.resetUserKyc(userId);
    await audit({
      actorId: String(req.user.id),
      action: 'kyc.reset',
      resourceType: 'user',
      resourceId: userId,
      ip: req.ip ?? null,
      meta: null,
    });
    return res.json({ ok: true, message: 'KYC reset complete', userId });
  } catch (err) {
    console.error('[admin.kycReset] resetUserKyc failed:', err);
    return res.status(500).json({ error: 'kyc_reset_failed' });
  }
});

export default router;
