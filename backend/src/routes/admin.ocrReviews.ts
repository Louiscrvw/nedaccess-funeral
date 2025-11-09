import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';
import { applyOcrDataToApplication } from '../services/ocrFieldMapper';
import { z } from 'zod';

const router = Router();

// GET /admin/ocr-reviews - List applications needing OCR review
router.get('/ocr-reviews', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { status, limit, offset } = req.query;
    const statusFilter = (status as string) || 'PENDING';
    const limitNum = parseInt((limit as string) || '50');
    const offsetNum = parseInt((offset as string) || '0');
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get applications with low-confidence OCR
    const reviews = await AppDataSource.query(
      `SELECT 
         r.id as review_id,
         r.application_id,
         r.review_status,
         r.confidence_score,
         r.created_at,
         r.reviewed_at,
         r.reviewer_id,
         a.status as application_status,
         p.name as product_name,
         p.key_slug as product_key,
         u.email as user_email
       FROM application_ocr_reviews r
       JOIN applications a ON a.id = r.application_id
       JOIN products p ON p.id = a.product_id
       JOIN users u ON u.id = a.user_id
       WHERE r.review_status = @0
       ORDER BY r.created_at DESC
       OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY`,
      [statusFilter, offsetNum, limitNum]
    );
    
    // Get total count
    const countResult = await AppDataSource.query(
      'SELECT COUNT(*) as total FROM application_ocr_reviews WHERE review_status=@0',
      [statusFilter]
    );
    
    res.json({
      reviews,
      pagination: {
        total: countResult[0].total,
        limit: limitNum,
        offset: offsetNum
      }
    });
  } catch (err: any) {
    console.error('[Admin] List OCR reviews failed:', err);
    res.status(500).json({ error: 'list_reviews_failed', message: err.message });
  }
});

// GET /admin/applications/:id/ocr-review - Get OCR review details
router.get('/applications/:id/ocr-review', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get application details
    const app = await AppDataSource.query(
      `SELECT TOP 1
         a.id,
         a.user_id,
         a.product_id,
         a.status,
         p.name as product_name,
         p.key_slug as product_key,
         u.email as user_email
       FROM applications a
       JOIN products p ON p.id = a.product_id
       JOIN users u ON u.id = a.user_id
       WHERE a.id=@0`,
      [applicationId]
    );
    
    if (!app.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Get OCR review record
    const review = await AppDataSource.query(
      `SELECT TOP 1
         id,
         document_ocr_id,
         review_status,
         confidence_score,
         reviewer_id,
         review_notes,
         original_data,
         corrected_data,
         reviewed_at,
         created_at
       FROM application_ocr_reviews
       WHERE application_id=@0
       ORDER BY created_at DESC`,
      [applicationId]
    );
    
    // Get OCR documents with results
    const ocrDocs = await AppDataSource.query(
      `SELECT 
         ad.id as document_id,
         ad.doc_key,
         ad.file_path,
         ad.mime_type,
         ocr.id as ocr_id,
         ocr.query_results,
         ocr.textract_mode,
         ocr.status,
         ocr.processed_at
       FROM application_documents ad
       JOIN document_ocr ocr ON ocr.application_document_id = ad.id
       WHERE ad.application_id=@0 AND ocr.status='COMPLETED'`,
      [applicationId]
    );
    
    // Parse query results
    const documentsWithOcr = ocrDocs.map((doc: any) => ({
      ...doc,
      query_results: doc.query_results ? JSON.parse(doc.query_results) : null
    }));
    
    res.json({
      application: app[0],
      review: review.length > 0 ? {
        ...review[0],
        original_data: review[0].original_data ? JSON.parse(review[0].original_data) : null,
        corrected_data: review[0].corrected_data ? JSON.parse(review[0].corrected_data) : null
      } : null,
      documents: documentsWithOcr
    });
  } catch (err: any) {
    console.error('[Admin] Get OCR review details failed:', err);
    res.status(500).json({ error: 'get_review_failed', message: err.message });
  }
});

// POST /admin/applications/:id/ocr-review - Submit review decision
router.post('/applications/:id/ocr-review', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    const schema = z.object({
      status: z.enum(['APPROVED', 'REJECTED', 'CORRECTED']),
      notes: z.string().optional(),
      correctedData: z.record(z.string(), z.any()).optional()
    });
    
    const body = schema.safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: 'invalid_request', details: body.error });
    }
    
    const { status, notes, correctedData } = body.data;
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get existing review record
    const existingReview = await AppDataSource.query(
      'SELECT TOP 1 id, document_ocr_id FROM application_ocr_reviews WHERE application_id=@0 ORDER BY created_at DESC',
      [applicationId]
    );
    
    if (!existingReview.length) {
      return res.status(404).json({ error: 'review_not_found' });
    }
    
    const reviewId = existingReview[0].id;
    
    // Update review record
    await AppDataSource.query(
      `UPDATE application_ocr_reviews
       SET review_status=@0,
           reviewer_id=@1,
           review_notes=@2,
           corrected_data=@3,
           reviewed_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE id=@4`,
      [
        status,
        req.user!.id,
        notes || null,
        correctedData ? JSON.stringify(correctedData) : null,
        reviewId
      ]
    );
    
    // If approved or corrected, apply data to application
    if (status === 'APPROVED' || status === 'CORRECTED') {
      try {
        // If corrected, apply corrected data
        if (status === 'CORRECTED' && correctedData) {
          // Apply corrected fields manually
          for (const [fieldKey, value] of Object.entries(correctedData)) {
            const existing = await AppDataSource.query(
              'SELECT TOP 1 id FROM application_answers WHERE application_id=@0 AND field_key=@1',
              [applicationId, fieldKey]
            );
            
            if (existing.length > 0) {
              await AppDataSource.query(
                'UPDATE application_answers SET field_value=@0 WHERE id=@1',
                [value, existing[0].id]
              );
            } else {
              await AppDataSource.query(
                `INSERT INTO application_answers (application_id, field_key, field_value, created_at, updated_at)
                 VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE())`,
                [applicationId, fieldKey, value]
              );
            }
          }
        } else {
          // Apply original OCR data
          await applyOcrDataToApplication(applicationId, req.user!.id);
        }
      } catch (applyErr) {
        console.error('[Admin] Failed to apply OCR data:', applyErr);
        // Don't fail the review submission if data application fails
      }
    }
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'ocr_review.submit',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: { reviewId, status, hasCorrectedData: !!correctedData },
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null
    });
    
    res.json({
      ok: true,
      message: `Review ${status.toLowerCase()} successfully`,
      reviewId
    });
  } catch (err: any) {
    console.error('[Admin] Submit OCR review failed:', err);
    res.status(500).json({ error: 'submit_review_failed', message: err.message });
  }
});

// GET /admin/ocr-reviews/stats - Get OCR review statistics
router.get('/ocr-reviews/stats', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const stats = await AppDataSource.query(`
      SELECT 
        review_status,
        COUNT(*) as count,
        AVG(confidence_score) as avg_confidence
      FROM application_ocr_reviews
      GROUP BY review_status
    `);
    
    // Get average review time
    const avgTime = await AppDataSource.query(`
      SELECT AVG(DATEDIFF(MINUTE, created_at, reviewed_at)) as avg_minutes
      FROM application_ocr_reviews
      WHERE reviewed_at IS NOT NULL
    `);
    
    res.json({
      stats,
      avgReviewTimeMinutes: avgTime[0]?.avg_minutes || 0
    });
  } catch (err: any) {
    console.error('[Admin] Get OCR stats failed:', err);
    res.status(500).json({ error: 'get_stats_failed', message: err.message });
  }
});

export default router;

