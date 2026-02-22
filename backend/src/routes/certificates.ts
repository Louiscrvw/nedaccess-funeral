import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { config } from '../config/config';
import { certificates as QCertificates } from '../queries';
import { requireAuth } from '../middleware/auth';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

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
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'invalid_certificate_signature',
        metadata: { certificateId },
      });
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
    logger.error('Certificate verification failed', { err: error, certificateId, path: req.path });
    return res.status(500).json({ 
      error: 'verification_failed',
      message: 'Failed to verify certificate'
    });
  }
});

/**
 * GET /api/certificates/download/:userId
 * Download user's KYC certificate PDF from database
 * Requires authentication - user can only download their own certificate
 */
router.get('/download/:userId', requireAuth, async (req: Request, res: Response) => {
  const userIdParam = req.params.userId;
  const userId = Number(userIdParam);
  
  if (!Number.isFinite(userId) || userId <= 0) {
    return res.status(400).json({ error: 'invalid_user_id' });
  }
  
  // Security check: user can only download their own certificate
  const currentUserId = req.user?.id ? Number(req.user.id) : undefined;
  if (currentUserId !== userId && req.user?.roles?.includes('admin') === false) {
    await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
      userId: String(req.user?.id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip,
      path: req.path,
      reason: 'unauthorized_certificate_download',
      metadata: { requestedUserId: userId, currentUserId },
    });
    return res.status(403).json({ 
      error: 'forbidden',
      message: 'You can only download your own certificate'
    });
  }
  
  try {
    // Fetch certificate from database
    const certs = await QCertificates.getKycCertificateDocument(userId);
    
    if (certs.length === 0 || !certs[0].file_content) {
      return res.status(404).json({ 
        error: 'certificate_not_found',
        message: 'No certificate found for this user'
      });
    }
    
    const cert = certs[0];
    
    // Set headers for PDF download
    res.setHeader('Content-Type', cert.mime_type || 'application/pdf');
    res.setHeader('Content-Length', cert.size_bytes);
    res.setHeader('Content-Disposition', `inline; filename="kyc_certificate_${userId}.pdf"`);
    
    // Send PDF buffer
    return res.send(cert.file_content);
  } catch (error: any) {
    logger.error('Certificate download failed', { err: error, userId: String(userId), path: req.path });
    return res.status(500).json({ 
      error: 'download_failed',
      message: 'Failed to download certificate'
    });
  }
});

export default router;
