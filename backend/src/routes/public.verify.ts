import { Router } from 'express';
import crypto from 'node:crypto';

export const router = Router();

router.get('/cert/:certificateId', async (req, res) => {
  const sig = String((req.query as any).sig || '');
  if (!sig) {
    return res.status(400).json({ 
      error: 'missing_signature',
      message: 'Signature parameter required. Use: /cert/:id?sig=...'
    });
  }
  
  // Redirect to the correct API endpoint for verification
  return res.redirect(`/api/certificates/verify/${req.params.certificateId}?sig=${sig}`);
});

export default router;


