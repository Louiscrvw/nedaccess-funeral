import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';

// Enforce: user must have a PASSED KYC session updated within last 90 days for this application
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
    if (!rows.length) return res.status(403).json({ error: 'kyc_required' });
    const updatedAt = Date.parse(rows[0].updated_at);
    const maxAgeMs = 90 * 24 * 60 * 60 * 1000; // 90 days
    if (Date.now() - updatedAt > maxAgeMs) return res.status(403).json({ error: 'kyc_expired' });
    return next();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_policy_failed' });
  }
}


