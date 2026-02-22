import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { generateUserDataExport, getExportMetadata, storeExportMetadata } from '../services/dataExportService';
import { readFile } from 'fs/promises';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { sendMail } from '../services/mailer';
import { env } from '../config/env';
import { config } from '../config/config';
import { audit } from '../services/audit';
import { userConsents as QUserConsents, users as QUsers } from '../queries';
import { softDeleteUser, verifyPasswordForDeletion, canDeleteUser } from '../services/dataDeletionService';
import bcrypt from 'bcryptjs';

const router = Router();

/**
 * POST /data-subject-rights/export
 * Request a data export for the current user
 */
router.post('/data-subject-rights/export', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.user!.id);

    logger.info(`[DataSubjectRights] Export requested by user ${userId}`);

    // Generate export
    const { exportId, filePath, fileSize, expiresAt } = await generateUserDataExport(userId);

    // Store metadata
    await storeExportMetadata({
      exportId,
      userId,
      filePath,
      fileSize,
      expiresAt,
    });

    // Send email notification
    try {
      const { users: QUsers } = await import('../queries');
      const userResult = await QUsers.getUserEmail(String(userId));
      const [user] = userResult || [];
      const userEmail = user?.email;

      if (userEmail) {
        const baseUrl = env.FRONTEND_ORIGIN || 'http://localhost:3000';
        const downloadUrl = `${baseUrl}/data-export/${exportId}`;
        
        const { renderDataExportReady } = await import('../services/emailTemplates');
        const emailContent = await renderDataExportReady({
          exportId,
          fileSize: `${(fileSize / 1024).toFixed(2)} KB`,
          expiresAt: expiresAt.toLocaleString('en-US', { 
            dateStyle: 'medium', 
            timeStyle: 'short',
            timeZone: 'Africa/Windhoek' 
          }),
          downloadUrl,
        });

        await sendMail({
          to: userEmail,
          subject: emailContent.subject,
          html: emailContent.html,
          text: emailContent.text,
          from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
        });
      }
    } catch (emailError) {
      logger.warn(`[DataSubjectRights] Failed to send export email for user ${userId}`, { error: emailError });
      // Don't fail the request if email fails
    }

    // Log audit
    await audit({
      actorId: String(userId),
      action: 'data_subject_rights.export_requested',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { exportId },
    });

    return res.json({
      success: true,
      exportId,
      message: 'Data export generated successfully. You will receive an email with download instructions.',
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to generate export', { error, userId: req.user!.id });
    return res.status(500).json({
      error: 'export_failed',
      message: 'Failed to generate data export. Please try again later.',
    });
  }
});

/**
 * GET /data-subject-rights/export/:exportId
 * Download a data export
 */
router.get('/data-subject-rights/export/:exportId', requireAuth, async (req, res) => {
  try {
    const exportId = req.params.exportId;
    
    if (!exportId) {
      return res.status(400).json({ error: 'missing_export_id' });
    }
    
    const userId = Number(req.user!.id);

    // Get export metadata
    const metadata = await getExportMetadata(exportId);

    if (!metadata) {
      return res.status(404).json({ error: 'export_not_found' });
    }

    // Verify ownership
    if (metadata.userId !== userId) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(userId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'data_export_access_denied',
        metadata: { exportId },
      });
      return res.status(403).json({ error: 'access_denied' });
    }

    // Check if expired
    if (metadata.status === 'EXPIRED' || new Date(metadata.expiresAt) < new Date()) {
      return res.status(410).json({
        error: 'export_expired',
        message: 'This export has expired. Please request a new export.',
      });
    }

    // Read and send file
    const fileContent = await readFile(metadata.filePath, 'utf-8');

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="nedaccess_data_export_${userId}_${exportId}.json"`);
    res.setHeader('Content-Length', metadata.fileSize.toString());

    // Log download
    await audit({
      actorId: String(userId),
      action: 'data_subject_rights.export_downloaded',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { exportId },
    });

    return res.send(fileContent);
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to download export', { error, exportId: req.params.exportId });
    return res.status(500).json({ error: 'download_failed' });
  }
});

/**
 * GET /data-subject-rights/consents
 * Get user's consent history
 */
router.get('/data-subject-rights/consents', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const consents = await QUserConsents.getUserConsents(userId);

    return res.json({
      consents: consents.map((c) => ({
        id: c.id,
        consent_type: c.consent_type,
        consent_given: c.consent_given,
        consent_version: c.consent_version,
        consented_at: c.consented_at,
        withdrawn_at: c.withdrawn_at,
        ip_address: c.ip_address, // Include for transparency
        user_agent: c.user_agent, // Include for transparency
      })),
    });
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to get consents', { error, userId: req.user!.id });
    return res.status(500).json({ error: 'consents_fetch_failed' });
  }
});

/**
 * POST /data-subject-rights/consents
 * Create a new consent
 */
const createConsentSchema = z.object({
  consentType: z.string().min(1),
  consentVersion: z.string().optional(),
});

router.post('/data-subject-rights/consents', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const parse = createConsentSchema.safeParse(req.body);

    if (!parse.success) {
      return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
    }

    const { consentType, consentVersion } = parse.data;
    const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || null;
    const userAgent = req.headers['user-agent'] || null;

    // Create consent
    await QUserConsents.createConsent({
      userId,
      consentType,
      consentGiven: true,
      consentVersion: consentVersion || '2025-01-29',
      ipAddress: clientIp,
      userAgent: userAgent,
    });

    // Log consent creation
    await audit({
      actorId: userId,
      action: 'data_subject_rights.consent_given',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: clientIp,
      meta: { consentType, consentVersion },
    });

    return res.json({
      success: true,
      message: `Consent for ${consentType} has been recorded.`,
    });
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to create consent', { error, userId: req.user!.id });
    return res.status(500).json({ error: 'consent_creation_failed' });
  }
});

/**
 * POST /data-subject-rights/consents/:type/withdraw
 * Withdraw a specific consent
 */
router.post('/data-subject-rights/consents/:type/withdraw', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const consentType = req.params.type;
    
    if (!consentType) {
      return res.status(400).json({ error: 'missing_consent_type' });
    }

    // Check if consent exists
    const activeConsent = await QUserConsents.getActiveConsent(userId, consentType);

    if (!activeConsent) {
      return res.status(404).json({
        error: 'consent_not_found',
        message: 'No active consent found for this type.',
      });
    }

    // Withdraw consent
    await QUserConsents.withdrawConsent(userId, consentType);

    // Log withdrawal
    await audit({
      actorId: userId,
      action: 'data_subject_rights.consent_withdrawn',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { consentType },
    });

    return res.json({
      success: true,
      message: `Consent for ${consentType} has been withdrawn.`,
    });
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to withdraw consent', { error, userId: req.user!.id });
    return res.status(500).json({ error: 'withdrawal_failed' });
  }
});

/**
 * GET /data-subject-rights/delete/check
 * Check if user can delete their account
 */
router.get('/data-subject-rights/delete/check', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.user!.id);
    const checkResult = await canDeleteUser(userId);

    return res.json(checkResult);
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to check deletion eligibility', { error, userId: req.user!.id });
    return res.status(500).json({ error: 'check_failed' });
  }
});

/**
 * POST /data-subject-rights/delete
 * Delete user account (soft delete)
 */
const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password is required'),
  confirmDelete: z.boolean().refine(val => val === true, { message: 'You must confirm account deletion' }),
});

router.post('/data-subject-rights/delete', requireAuth, async (req, res) => {
  try {
    const userId = Number(req.user!.id);
    const parse = deleteAccountSchema.safeParse(req.body);

    if (!parse.success) {
      return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
    }

    const { password, confirmDelete } = parse.data;

    if (!confirmDelete) {
      return res.status(400).json({
        error: 'confirmation_required',
        message: 'You must confirm account deletion.',
      });
    }

    // Check if user can be deleted
    const canDelete = await canDeleteUser(userId);
    if (!canDelete.canDelete) {
      return res.status(400).json({
        error: 'deletion_blocked',
        message: canDelete.reason,
        activeApplications: canDelete.activeApplications,
      });
    }

    // Verify password
    const passwordValid = await verifyPasswordForDeletion(userId, password);
    if (!passwordValid) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        userId: String(userId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'invalid_password_for_account_deletion',
      });
      return res.status(401).json({
        error: 'invalid_password',
        message: 'Invalid password. Please try again.',
      });
    }

    // Get user email before deletion (for notification)
    const userResult = await QUsers.getUserEmail(String(userId));
    const [user] = userResult || [];
    const userEmail = user?.email;

    // Perform soft delete
    await softDeleteUser({
      userId,
      passwordHash: '', // Not needed after password verification
      ipAddress: (req.headers['x-forwarded-for'] as string) || req.ip || null,
    });

    // Send confirmation email
    if (userEmail) {
      try {
        await sendMail({
          to: userEmail,
          subject: 'Your Account Has Been Deleted',
          html: `
            <h2>Account Deletion Confirmation</h2>
            <p>Your NedAccess account has been successfully deleted.</p>
            <p><strong>What was deleted:</strong></p>
            <ul>
              <li>Personal information (anonymized)</li>
              <li>Contact details</li>
              <li>Biometric data and KYC documents</li>
              <li>Account access</li>
            </ul>
            <p><strong>What was retained (anonymized):</strong></p>
            <ul>
              <li>Application records (for compliance)</li>
              <li>Audit trail (anonymized)</li>
              <li>Workflow history (anonymized)</li>
            </ul>
            <p>If you have any questions, please contact support@nedbank.com.na</p>
          `,
          text: 'Your NedAccess account has been successfully deleted.',
          from: config.email.sendgrid.fromEmail || env.EMAIL_FROM_ADDRESS,
        });
      } catch (emailError) {
        logger.warn(`[DataSubjectRights] Failed to send deletion email for user ${userId}`, { error: emailError });
        // Don't fail the request if email fails
      }
    }

    // Clear cookies and return success
    res.cookie('accessToken', '', { expires: new Date(0), maxAge: 0, httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
    res.cookie('refreshToken', '', { expires: new Date(0), maxAge: 0, httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
    res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');

    return res.json({
      success: true,
      message: 'Your account has been successfully deleted.',
    });
  } catch (error: any) {
    logger.error('[DataSubjectRights] Failed to delete account', { error, userId: req.user!.id });
    
    if (error.message?.includes('active applications')) {
      return res.status(400).json({
        error: 'deletion_blocked',
        message: error.message,
      });
    }

    return res.status(500).json({
      error: 'deletion_failed',
      message: 'Failed to delete account. Please try again later.',
    });
  }
});

export default router;
