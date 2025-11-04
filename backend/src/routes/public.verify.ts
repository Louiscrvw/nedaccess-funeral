import { Router } from 'express';
import crypto from 'node:crypto';

export const router = Router();

router.get('/cert/:certificateId', async (req, res) => {
  const appId = String((req.query as any).a || '');
  const sig = String((req.query as any).sig || '');
  if (!appId || !sig) return res.status(400).send('Missing parameters');
  const { config } = await import('../config/config');
  const expected = crypto.createHmac('sha256', config.certificates.signingSecret || 'changeme')
    .update(`${req.params.certificateId}.${appId}`)
    .digest('hex');
  if (sig !== expected) return res.status(400).send('Invalid signature');
  return res.status(200).send('✔ Certificate is valid');
});

export default router;


