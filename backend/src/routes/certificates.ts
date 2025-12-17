import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { config } from '../config/config';
import { certificates as QCertificates } from '../queries';
import { AppDataSource } from '../config/typeorm.ops';

const router = Router();

/**
 * GET /api/certificates/verify/:certificateId?sig=xxx
 * Public endpoint to verify certificate authenticity
 * Requires signature parameter from QR code for security
 */
router.get('/verify/:certificateId', async (req: Request, res: Response) => {
  const { certificateId } = req.params;
  const { sig } = req.query;
  
  if (!certificateId) {
    return res.status(400).json({ 
      error: 'missing_certificate_id',
      message: 'Certificate ID is required'
    });
  }
  
  if (!sig || typeof sig !== 'string') {
    return res.status(400).json({ 
      error: 'missing_signature',
      message: 'Signature parameter required for verification'
    });
  }
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Lookup certificate
    const certs = await QCertificates.getCertificateForVerification(certificateId);
    
    if (certs.length === 0) {
      return res.status(404).json({ 
        valid: false,
        message: 'Certificate not found'
      });
    }
    
    const cert = certs[0];
    
    // Recompute signature to verify authenticity
    const secret = config.certificates.signingSecret || 'changeme';
    const expectedSig = crypto.createHmac('sha256', secret)
      .update(`${certificateId}.${cert.kyc_session_id}.${cert.user_id}`)
      .digest('hex');
    
    if (sig !== expectedSig) {
      return res.status(403).json({ 
        valid: false,
        message: 'Invalid signature - certificate may have been tampered with'
      });
    }
    
    // Check if revoked
    if (cert.revoked_at) {
      return res.status(200).json({
        valid: false,
        message: 'Certificate has been revoked',
        revoked_at: cert.revoked_at,
        revoked_reason: cert.revoked_reason
      });
    }
    
    // Check if expired
    const now = new Date();
    const validUntil = cert.valid_until ? new Date(cert.valid_until) : null;
    if (validUntil && now > validUntil) {
      return res.status(200).json({
        valid: false,
        message: 'Certificate has expired',
        issued_at: cert.issued_at,
        expired_at: cert.valid_until
      });
    }
    
    // Valid certificate - return minimal info (as per plan requirements)
    return res.status(200).json({
      valid: true,
      issued_at: cert.issued_at,
      expires_at: cert.valid_until,
      issuer: 'Nedbank Namibia'
    });
  } catch (error: any) {
    console.error('[CERTIFICATE_VERIFY] Error:', error);
    return res.status(500).json({ 
      error: 'verification_failed',
      message: 'Failed to verify certificate'
    });
  }
});

export default router;
