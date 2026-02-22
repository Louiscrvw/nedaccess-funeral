import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';
import { applyOcrDataToApplication } from '../services/ocrFieldMapper';
import { z } from 'zod';
import { ocrReviews as QOcrReviews, applicationAnswers as QApplicationAnswers } from '../queries';

const router = Router();

// GET /admin/ocr-reviews - List applications needing OCR review
router.get('/ocr-reviews', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { status, limit, offset } = req.query;
    const statusFilter = (status as string) || 'PENDING';
    const limitNum = parseInt((limit as string) || '50');
    const offsetNum = parseInt((offset as string) || '0');
    
    // Get applications with low-confidence OCR
    const reviews = await QOcrReviews.listOcrReviews({
      status: statusFilter,
      limit: limitNum,
      offset: offsetNum
    });
    
    // Get total count
    const countResult = await QOcrReviews.countOcrReviewsByStatus(statusFilter);
    
    await audit({
      actorId: String(req.user!.id),
      action: 'ocr.reviews.list',
      resourceType: 'ocr_reviews',
      resourceId: 'list',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, status: statusFilter, count: reviews.length },
    });
    res.json({
      reviews,
      pagination: {
        total: countResult && countResult.length > 0 && countResult[0] ? countResult[0].total : 0,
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
    
    // Get application details
    const app = await QOcrReviews.getApplicationDetailsForOcrReview(applicationId);
    
    if (!app.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Get OCR review record
    const review = await QOcrReviews.getOcrReviewByApplicationId(applicationId);
    
    // Get OCR documents with results
    const ocrDocs = await QOcrReviews.getOcrDocumentsForApplication(applicationId);
    
    // Parse query results
    const documentsWithOcr = ocrDocs.map((doc: any) => ({
      ...doc,
      query_results: doc.query_results ? JSON.parse(doc.query_results) : null
    }));
    
    await audit({
      actorId: String(req.user!.id),
      action: 'ocr.review.view',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, applicationId },
    });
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
    
    // Get existing review record
    const existingReview = await QOcrReviews.getOcrReviewForUpdate(applicationId);
    
    if (!existingReview.length) {
      return res.status(404).json({ error: 'review_not_found' });
    }
    
    const reviewId = existingReview[0].id;
    
    // Update review record
    await QOcrReviews.updateOcrReview({
      reviewId,
      status,
      reviewerId: req.user!.id,
      notes: notes || null,
      correctedData: correctedData ? JSON.stringify(correctedData) : null
    });
    
    // If approved or corrected, apply data to application
    if (status === 'APPROVED' || status === 'CORRECTED') {
      try {
        // If corrected, apply corrected data
        if (status === 'CORRECTED' && correctedData) {
          // Apply corrected fields manually
          for (const [fieldKey, value] of Object.entries(correctedData)) {
            const existing = await QApplicationAnswers.getApplicationAnswerById(applicationId, fieldKey);
            
            if (existing && existing.length > 0 && existing[0]) {
              await QApplicationAnswers.updateApplicationAnswerById(existing[0].id, value as string);
            } else {
              await QApplicationAnswers.insertApplicationAnswer(applicationId, fieldKey, value as string);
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
    const stats = await QOcrReviews.getOcrReviewStats();
    
    // Get average review time
    const avgTime = await QOcrReviews.getOcrReviewAverageTime();
    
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

