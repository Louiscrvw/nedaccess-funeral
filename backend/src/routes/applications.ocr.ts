import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { getAvailableOcrData, mapOcrToFormFields, applyOcrDataToApplication } from '../services/ocrFieldMapper';
import { audit } from '../services/audit';
import { z } from 'zod';

const router = Router();

/**
 * Middleware to check if user owns the application
 */
async function requireApplicationOwner(req: any, res: any, next: any) {
  try {
    const applicationId = Number(req.params.id);
    const userId = req.user!.id;
    
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, user_id');
    
    if (!result || result.app.user_id !== userId) {
      return res.status(403).json({ error: 'forbidden', message: 'You do not own this application' });
    }
    
    next();
  } catch (err) {
    console.error('[OCR] Application ownership check failed:', err);
    res.status(500).json({ error: 'ownership_check_failed' });
  }
}

// GET /applications/:id/ocr-available - Check if OCR data is ready
router.get('/applications/:id/ocr-available', requireAuth, requireApplicationOwner, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    const available = await getAvailableOcrData(applicationId);
    
    res.json({
      available: available.length > 0,
      documents: available,
      canApply: available.every(d => !d.needsReview),
      needsReview: available.some(d => d.needsReview),
      totalFields: available.reduce((sum, d) => sum + d.fields.length, 0)
    });
  } catch (err: any) {
    console.error('[OCR] Check OCR available failed:', err);
    res.status(500).json({ error: 'check_ocr_failed', message: err.message });
  }
});

// GET /applications/:id/ocr-preview - Preview what would be applied
router.get('/applications/:id/ocr-preview', requireAuth, requireApplicationOwner, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const { documentKey } = req.query;
    
    if (!documentKey) {
      // Get all available OCR data
      const available = await getAvailableOcrData(applicationId);
      
      // Combine all fields
      const allFields: Record<string, any> = {};
      const allConfidence: Record<string, number> = {};
      const allLowConfidence: string[] = [];
      
      for (const doc of available) {
        for (const field of doc.fields) {
          allFields[field.path] = field.value;
          allConfidence[field.path] = field.confidence;
          
          if (doc.needsReview) {
            allLowConfidence.push(field.path);
          }
        }
      }
      
      return res.json({
        fields: allFields,
        confidence: allConfidence,
        warnings: allLowConfidence.length > 0 
          ? [`${allLowConfidence.length} field(s) have confidence below threshold`]
          : [],
        lowConfidenceFields: allLowConfidence
      });
    }
    
    // Get specific document OCR preview
    const preview = await mapOcrToFormFields(applicationId, documentKey as string);
    
    res.json({
      ...preview,
      warnings: preview.lowConfidenceFields.length > 0
        ? [`${preview.lowConfidenceFields.length} field(s) have confidence below threshold`]
        : []
    });
  } catch (err: any) {
    console.error('[OCR] Preview OCR failed:', err);
    res.status(500).json({ error: 'preview_failed', message: err.message });
  }
});

// POST /applications/:id/apply-ocr - Apply OCR data to form
router.post('/applications/:id/apply-ocr', requireAuth, requireApplicationOwner, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    const schema = z.object({
      documentKeys: z.array(z.string()).optional(),
      fields: z.array(z.string()).optional()
    });
    
    const body = schema.safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: 'invalid_request', details: body.error });
    }
    
    const { fields } = body.data;
    
    // Check if OCR needs review
    const available = await getAvailableOcrData(applicationId);
    const needsReview = available.some(d => d.needsReview);
    
    if (needsReview) {
      // Create review record if not exists
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      
      const existingReview = await AppDataSource.query(
        'SELECT TOP 1 id FROM application_ocr_reviews WHERE application_id=@0',
        [applicationId]
      );
      
      if (existingReview.length === 0) {
        // Get document_ocr_id (use first available document)
        const firstDoc = available[0];
        const doc = await AppDataSource.query(
          'SELECT TOP 1 id FROM document_ocr WHERE application_document_id=@0',
          [firstDoc.documentId]
        );
        
        if (doc.length > 0) {
          // Calculate average confidence
          const avgConfidence = available.reduce((sum, d) => sum + d.avgConfidence, 0) / available.length;
          
          // Collect all OCR data
          const originalData: Record<string, any> = {};
          for (const docData of available) {
            for (const field of docData.fields) {
              originalData[field.path] = {
                value: field.value,
                confidence: field.confidence
              };
            }
          }
          
          await AppDataSource.query(
            `INSERT INTO application_ocr_reviews 
             (application_id, document_ocr_id, review_status, confidence_score, original_data, created_at, updated_at)
             VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
            [
              applicationId,
              doc[0].id,
              'PENDING',
              avgConfidence,
              JSON.stringify(originalData)
            ]
          );
          
          console.log(`[OCR] Created review record for application ${applicationId} (low confidence)`);
        }
      }
      
      return res.status(202).json({
        ok: true,
        message: 'OCR data has low confidence and requires manual review',
        needsReview: true,
        appliedCount: 0
      });
    }
    
    // Apply OCR data
    const result = await applyOcrDataToApplication(applicationId, req.user!.id, fields);
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'application.ocr.apply',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: { 
        appliedCount: result.appliedCount,
        skippedCount: result.skippedCount,
        selectedFields: fields?.length || 'all'
      },
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null
    });
    
    res.json({
      ok: true,
      message: `${result.appliedCount} field(s) pre-filled from extracted data`,
      appliedCount: result.appliedCount,
      skippedCount: result.skippedCount
    });
  } catch (err: any) {
    console.error('[OCR] Apply OCR failed:', err);
    res.status(500).json({ error: 'apply_ocr_failed', message: err.message });
  }
});

// GET /applications/:id/ocr-status - Get OCR processing status
router.get('/applications/:id/ocr-status', requireAuth, requireApplicationOwner, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get all document OCR statuses
    const statuses = await AppDataSource.query(
      `SELECT 
         ad.doc_key,
         ocr.status,
         ocr.textract_mode,
         ocr.processed_at,
         ocr.error_message
       FROM application_documents ad
       LEFT JOIN document_ocr ocr ON ocr.application_document_id = ad.id
       WHERE ad.application_id=@0`,
      [applicationId]
    );
    
    const processing = statuses.filter((s: any) => s.status === 'PROCESSING' || s.status === 'PENDING').length;
    const completed = statuses.filter((s: any) => s.status === 'COMPLETED').length;
    const failed = statuses.filter((s: any) => s.status === 'FAILED').length;
    const total = statuses.length;
    
    res.json({
      statuses,
      summary: {
        total,
        processing,
        completed,
        failed,
        allCompleted: processing === 0 && completed === total && total > 0
      }
    });
  } catch (err: any) {
    console.error('[OCR] Get OCR status failed:', err);
    res.status(500).json({ error: 'get_status_failed', message: err.message });
  }
});

export default router;

