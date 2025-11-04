import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';

const router = Router();

/**
 * GET /admin/documents/temp-uploads
 * List all orphaned temporary uploads
 */
router.get('/documents/temp-uploads', requireAuth, async (req, res) => {
  try {
    // Only admins and ops can access this
    const userRoles = req.user?.roles || [];
    if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
      return res.status(403).json({ error: 'forbidden' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Find temp uploads older than specified age (default: all)
    const ageHours = Number(req.query.ageHours) || 0;
    const limit = Number(req.query.limit) || 100;

    let query = `
      SELECT 
        id, 
        user_id, 
        doc_key,
        mime_type,
        size_bytes,
        created_at,
        DATEDIFF(HOUR, created_at, GETUTCDATE()) as age_hours
      FROM kyc_documents
      WHERE doc_key = 'temp_upload'
    `;

    if (ageHours > 0) {
      query += ` AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= ${ageHours}`;
    }

    query += ` ORDER BY created_at DESC`;
    query = `SELECT TOP ${limit} * FROM (${query}) as temp_results`;

    const tempUploads = await AppDataSource.query(query);

    // Get statistics
    const stats = await AppDataSource.query(`
      SELECT 
        COUNT(*) as total_count,
        SUM(size_bytes) as total_size_bytes,
        MIN(created_at) as oldest_upload,
        MAX(created_at) as newest_upload,
        AVG(DATEDIFF(HOUR, created_at, GETUTCDATE())) as avg_age_hours
      FROM kyc_documents
      WHERE doc_key = 'temp_upload'
    `);

    return res.json({
      tempUploads,
      stats: stats[0] || {},
      filters: { ageHours, limit },
      message: `Found ${tempUploads.length} temp uploads (showing up to ${limit})`
    });
  } catch (err) {
    console.error('[ADMIN] Failed to list temp uploads:', err);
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
      return res.status(403).json({ error: 'forbidden' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Get age threshold from request (default: 24 hours)
    const ageHours = Number(req.body.ageHours) || 24;
    const dryRun = req.body.dryRun === true;

    // Find temp uploads to clean
    const tempUploads = await AppDataSource.query(`
      SELECT id, user_id, created_at, size_bytes
      FROM kyc_documents
      WHERE doc_key = 'temp_upload'
      AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= @0
    `, [ageHours]);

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
    const result = await AppDataSource.query(`
      DELETE FROM kyc_documents
      WHERE doc_key = 'temp_upload'
      AND DATEDIFF(HOUR, created_at, GETUTCDATE()) >= @0
    `, [ageHours]);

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
    console.error('[ADMIN] Failed to cleanup temp uploads:', err);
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
    const userRoles = req.user?.roles || [];
    if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
      return res.status(403).json({ error: 'forbidden' });
    }

    const tempId = Number(req.params.id);
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const tempDoc = await AppDataSource.query(`
      SELECT 
        id, 
        user_id, 
        doc_key,
        mime_type,
        size_bytes,
        created_at,
        DATEDIFF(HOUR, created_at, GETUTCDATE()) as age_hours,
        CASE WHEN file_content IS NULL THEN 0 ELSE 1 END as has_content
      FROM kyc_documents
      WHERE id = @0
    `, [tempId]);

    if (!tempDoc.length) {
      return res.status(404).json({ error: 'temp_upload_not_found' });
    }

    // Check if this temp upload was converted to an application document
    const appDocs = await AppDataSource.query(`
      SELECT id, application_id, doc_key, created_at
      FROM application_documents
      WHERE created_at >= (SELECT created_at FROM kyc_documents WHERE id = @0)
      AND size_bytes = (SELECT size_bytes FROM kyc_documents WHERE id = @0)
      AND mime_type = (SELECT mime_type FROM kyc_documents WHERE id = @0)
    `, [tempId]);

    return res.json({
      tempUpload: tempDoc[0],
      possibleMatches: appDocs,
      message: appDocs.length > 0 
        ? `Found ${appDocs.length} possible application document(s) that might have used this temp upload`
        : 'No matching application documents found - this temp upload appears to be orphaned'
    });
  } catch (err) {
    console.error('[ADMIN] Failed to get temp upload details:', err);
    return res.status(500).json({ error: 'get_details_failed' });
  }
});

export default router;

