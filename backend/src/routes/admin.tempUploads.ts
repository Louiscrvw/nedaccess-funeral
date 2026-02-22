import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { tempUploads as QTempUploads } from '../queries';

const router = Router();

/**
 * GET /admin/documents/temp-uploads
 * List all orphaned temporary uploads
 */
router.get('/documents/temp-uploads', requireAuth, async (req, res) => {
  try {
    // Only admins and ops can access this
    const userPermissions = req.user?.permissions || [];
    if (!userPermissions.includes('documents.view_all')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(req.user?.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'documents.view_all' },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    // Find temp uploads older than specified age (default: all)
    const ageHours = Number(req.query.ageHours) || 0;
    const limit = Number(req.query.limit) || 100;

    const listParams: { ageHours?: number; limit: number } = { limit };
    if (ageHours > 0) {
      listParams.ageHours = ageHours;
    }
    const tempUploads = await QTempUploads.listTempUploadsFromKycDocuments(listParams);

    // Get statistics
    const statsRows = await QTempUploads.getTempUploadStatsFromKycDocuments();
    const stats = statsRows[0] || {};

    return res.json({
      tempUploads,
      stats,
      filters: { ageHours, limit },
      message: `Found ${tempUploads.length} temp uploads (showing up to ${limit})`
    });
  } catch (err) {
    logger.error('Failed to list temp uploads', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'list_failed' });
  }
});

/**
 * POST /admin/documents/cleanup-temp
 * Clean up orphaned temporary uploads
 */
router.post('/documents/cleanup-temp', requireAuth, async (req, res) => {
  try {
    // Only admins can cleanup
    const userRoles = req.user?.roles || [];
    if (!userRoles.includes('admin')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(req.user?.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'admin', action: 'cleanup_temp_uploads' },
      });
      return res.status(403).json({ error: 'forbidden' });
    }

    // Get age threshold from request (default: 24 hours)
    const ageHours = Number(req.body.ageHours) || 24;
    const dryRun = req.body.dryRun === true;

    // Find temp uploads to clean
    const tempUploads = await QTempUploads.findTempUploadsToCleanupFromKycDocuments(ageHours);

    if (dryRun) {
      return res.json({
        dryRun: true,
        wouldDelete: tempUploads.length,
        totalSizeBytes: tempUploads.reduce((sum: number, doc: any) => sum + (doc.size_bytes || 0), 0),
        ageThresholdHours: ageHours,
        message: `Would delete ${tempUploads.length} temp uploads older than ${ageHours} hours`
      });
    }

    // Actually delete them
    await QTempUploads.deleteTempUploadsFromKycDocuments(ageHours);

    await audit({
      actorId: req.user!.id,
      action: 'admin.cleanup_temp_uploads',
      resourceType: 'system',
      resourceId: 'temp_uploads',
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { deletedCount: tempUploads.length, ageHours }
    });

    return res.json({
      success: true,
      deletedCount: tempUploads.length,
      totalSizeBytes: tempUploads.reduce((sum: number, doc: any) => sum + (doc.size_bytes || 0), 0),
      ageThresholdHours: ageHours,
      message: `Deleted ${tempUploads.length} temp uploads older than ${ageHours} hours`
    });
  } catch (err) {
    logger.error('Failed to cleanup temp uploads', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'cleanup_failed' });
  }
});

/**
 * GET /admin/documents/temp-uploads/:id
 * Get details of a specific temp upload
 */
router.get('/documents/temp-uploads/:id', requireAuth, async (req, res) => {
  try {
    // Only admins and ops can access this
    const userPermissions = req.user?.permissions || [];
    if (!userPermissions.includes('documents.view_all')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(req.user?.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'documents.view_all', tempId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const tempId = Number(req.params.id);

    const tempDocRows = await QTempUploads.getTempUploadDetailsFromKycDocuments(tempId);
    const tempDoc = tempDocRows[0];

    if (!tempDoc) {
      return res.status(404).json({ error: 'temp_upload_not_found' });
    }

    // Check if this temp upload was converted to an application document
    const appDocs = await QTempUploads.findPossibleMatchingApplicationDocuments(tempId);

    return res.json({
      tempUpload: tempDoc,
      possibleMatches: appDocs,
      message: appDocs.length > 0 
        ? `Found ${appDocs.length} possible application document(s) that might have used this temp upload`
        : 'No matching application documents found - this temp upload appears to be orphaned'
    });
  } catch (err) {
    logger.error('Failed to get temp upload details', { err, userId: req.user?.id, tempId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'get_details_failed' });
  }
});

export default router;
