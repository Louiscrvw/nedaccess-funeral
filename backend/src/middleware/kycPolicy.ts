import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { getKycValidityDays } from '../services/featureFlags';

// Enforce: user must have a PASSED KYC session within the configured validity period for this application
export async function requireRecentKyc(req: Request, res: Response, next: NextFunction) {
  try {
    const applicationId = Number(req.params.id || req.params.applicationId);
    if (!applicationId) return res.status(400).json({ error: 'applicationId_required' });
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    // Find the application owner, then check latest PASSED KYC by user (user- or app-scoped)
    const appRows = await AppDataSource.query('SELECT TOP 1 user_id FROM applications WHERE id=@0', [applicationId]);
    if (!appRows.length) return res.status(404).json({ error: 'application_not_found' });
    const userId = String(appRows[0].user_id);
    const rows = await AppDataSource.query(
      `SELECT TOP 1 ks.updated_at
       FROM kyc_sessions ks
       WHERE ks.user_id=@0 AND ks.status='PASSED'
       ORDER BY ks.updated_at DESC`,
      [userId]
    );
    if (!rows.length) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: req.user?.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'kyc_required',
        metadata: { applicationId },
      });
      return res.status(403).json({ error: 'kyc_required' });
    }
    const updatedAt = Date.parse(rows[0].updated_at);
    const validityDays = await getKycValidityDays();
    const maxAgeMs = validityDays * 24 * 60 * 60 * 1000;
    if (Date.now() - updatedAt > maxAgeMs) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: req.user?.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'kyc_expired',
        metadata: { applicationId },
      });
      return res.status(403).json({ error: 'kyc_expired' });
    }
    return next();
  } catch (err) {
    logger.error('requireRecentKyc check failed', {
      error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
      userId: req.user?.id,
      requestId: req.id,
      path: req.path,
      method: req.method,
      operation: 'requireRecentKyc',
    });
    return res.status(500).json({ error: 'kyc_policy_failed' });
  }
}
