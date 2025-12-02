import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchFormByProductId } from '../services/forms';
import { audit } from '../services/audit';
import rateLimit from 'express-rate-limit';
import { encryptPath } from '../services/paths';
import { config } from '../config/config';

const router = Router();

const bodySchema = z.object({
  docKey: z.string().min(1),
  tempId: z.number().int().positive().optional(), // ID from POST /uploads
  filePath: z.string().min(1).optional(),
  s3: z.object({ bucket: z.string(), key: z.string() }).optional(),
  mimeType: z.string().min(1).optional(), // Optional if tempId provided
  sizeBytes: z.number().int().nonnegative().optional(), // Optional if tempId provided
}).refine((v) => !!(v.tempId || v.filePath || v.s3), { message: 'tempId_filePath_or_s3_required' });

const docsLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false });
router.post('/applications/:id/documents', requireAuth, requireOwnerOrRole(), docsLimiter, idempotency(), async (req, res) => {
  const applicationId = Number(req.params.id);
  const parse = bodySchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });

  const { docKey, tempId, filePath, mimeType, sizeBytes, s3: s3ref } = parse.data as any;

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    console.log('[DOCUMENT_REGISTER] Starting registration:', {
      applicationId,
      docKey,
      tempId,
      userId: req.user!.id,
      userRoles: req.user!.roles
    });
    
    // If tempId provided, fetch the temporary upload
    let fileContent: Buffer | null = null;
    let actualMimeType = mimeType;
    let actualSizeBytes = sizeBytes;
    
    if (tempId) {
      console.log('[DOCUMENT_REGISTER] Fetching temp upload:', { tempId, userId: req.user!.id });
      
      const tempDoc = await AppDataSource.query(
        'SELECT file_content, mime_type, size_bytes, user_id FROM temporary_uploads WHERE id = @0',
        [tempId]
      );
      
      console.log('[DOCUMENT_REGISTER] Temp upload query result:', {
        found: tempDoc.length > 0,
        tempUserId: tempDoc[0]?.user_id,
        requestUserId: req.user!.id
      });
      
      if (!tempDoc.length || !tempDoc[0].file_content) {
        console.log('[DOCUMENT_REGISTER] Temp upload not found');
        return res.status(404).json({ error: 'temp_upload_not_found' });
      }
      
      // Check ownership - allow if uploaded by current user OR if user is agent/ops/admin
      const tempUserId = tempDoc[0].user_id;
      const isOwner = tempUserId === req.user!.id;
      const userRoles = req.user!.roles || [];
      const isPrivileged = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
      
      if (!isOwner && !isPrivileged) {
        console.log('[DOCUMENT_REGISTER] User does not own temp upload:', { tempUserId, userId: req.user!.id });
        return res.status(403).json({ error: 'temp_upload_forbidden' });
      }
      
      fileContent = tempDoc[0].file_content;
      actualMimeType = tempDoc[0].mime_type;
      actualSizeBytes = tempDoc[0].size_bytes;
    }
    
    // Try regular applications first
    let apps = await AppDataSource.query('SELECT TOP 1 id, product_id FROM applications WHERE id=@0', [applicationId]);
    let isAgentApplication = false;
    
    // Fallback to agent_applications if not found
    if (!apps.length) {
      apps = await AppDataSource.query('SELECT TOP 1 id, product_id FROM agent_applications WHERE id=@0', [applicationId]);
      isAgentApplication = true;
    }
    
    if (!apps.length) return res.status(404).json({ error: 'application_not_found' });

    const form = await fetchFormByProductId(Number(apps[0].product_id));
    if (!form || !Array.isArray(form.documents)) return res.status(400).json({ error: 'form_documents_not_configured' });

    const docDef = form.documents.find((d) => d.key === docKey);
    if (!docDef) return res.status(400).json({ error: 'unknown_document_key' });

    if (Array.isArray(docDef.accept) && docDef.accept.length > 0 && !docDef.accept.includes(actualMimeType)) {
      return res.status(400).json({ error: 'invalid_mime' });
    }
    if (typeof docDef.maxSizeMB === 'number') {
      const maxBytes = docDef.maxSizeMB * 1024 * 1024;
      if (actualSizeBytes > maxBytes) return res.status(400).json({ error: 'too_large' });
    }

    // No content validation at upload time; defer to KYC run

    const storedPath = filePath ? encryptPath(filePath) : (s3ref ? JSON.stringify({ kind: 's3', bucket: s3ref.bucket, key: s3ref.key }) : null);
    
    // Use correct documents table based on application type
    const docsTable = isAgentApplication ? 'agent_application_documents' : 'application_documents';
    
    // Insert always; if doc for same key exists, update instead and return its id
    const existing = await AppDataSource.query(`SELECT TOP 1 id FROM ${docsTable} WHERE application_id=@0 AND doc_key=@1`, [applicationId, docKey]);
    let applicationDocumentId: number;
    if (existing && existing.length) {
      if (fileContent) {
        // Update with file content (blob)
        await AppDataSource.query(
          `UPDATE ${docsTable} SET file_path=@1, file_content=@2, mime_type=@3, size_bytes=@4 WHERE id=@0`,
          [existing[0].id, storedPath, fileContent, actualMimeType, actualSizeBytes]
        );
      } else {
        // Update with file path reference only
        await AppDataSource.query(
          `UPDATE ${docsTable} SET file_path=@1, mime_type=@2, size_bytes=@3 WHERE id=@0`,
          [existing[0].id, storedPath, actualMimeType, actualSizeBytes]
        );
      }
      applicationDocumentId = Number(existing[0].id);
    } else {
      if (fileContent) {
        // Insert with file content (blob)
        const ins = await AppDataSource.query(
          `INSERT INTO ${docsTable} (application_id, doc_key, file_path, file_content, mime_type, size_bytes) OUTPUT INSERTED.id
           VALUES (@0, @1, @2, @3, @4, @5)`,
          [applicationId, docKey, storedPath, fileContent, actualMimeType, actualSizeBytes]
        );
        applicationDocumentId = Number((ins as any)[0]?.id);
      } else {
        // Insert with file path reference only
        const ins = await AppDataSource.query(
          `INSERT INTO ${docsTable} (application_id, doc_key, file_path, mime_type, size_bytes) OUTPUT INSERTED.id
           VALUES (@0, @1, @2, @3, @4)`,
          [applicationId, docKey, storedPath, actualMimeType, actualSizeBytes]
        );
        applicationDocumentId = Number((ins as any)[0]?.id);
      }
    }

    await audit({
      actorId: req.user!.id,
      action: 'document.register',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { docKey, mimeType: actualMimeType, sizeBytes: actualSizeBytes, tempId: tempId || undefined },
    });

    // Trigger immediate text extraction if configured
    if ('extractText' in docDef && docDef.extractText === true) {
      const { triggerTextExtraction } = await import('../services/documentTextExtractor');
      
      // Build FileRef for the document
      let fileRef: any;
      if (fileContent) {
        // For blob uploads, create a blob reference
        fileRef = { kind: 'blob', documentId: applicationDocumentId };
      } else if (filePath) {
        fileRef = { kind: 'local', path: filePath };
      } else if (s3ref) {
        fileRef = { kind: 's3', bucket: s3ref.bucket, key: s3ref.key };
      }

      if (fileRef) {
        // Trigger extraction in background (non-blocking)
        triggerTextExtraction(applicationDocumentId, fileRef, (req as any).user!.id);
        console.log(`[UPLOAD] Triggered text extraction for document ${applicationDocumentId} (${docKey})`);
      }
    }

    // Clean up temporary upload if it was used
    if (tempId) {
      try {
        await AppDataSource.query('DELETE FROM temporary_uploads WHERE id = @0', [tempId]);
      } catch (cleanupErr) {
        // Log but don't fail the request if cleanup fails
        console.warn(`Failed to cleanup temp upload ${tempId}:`, cleanupErr);
      }
    }

    return res.status(201).json({ ok: true, applicationDocumentId });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[DOCUMENT_UPLOAD] Registration failed:', {
      applicationId,
      docKey,
      tempId,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined
    });
    return res.status(500).json({ 
      error: 'register_failed',
      details: err instanceof Error ? err.message : 'Unknown error',
      tempId: tempId || undefined
    });
  }
});

export default router;

// Test endpoint for document validation (dev only)
if (config.server.nodeEnv !== 'production') {
  router.post('/test/validate-document', requireAuth, async (req, res) => {
    const { filePath, docKey, mimeType } = req.body;
    
    if (!filePath || !docKey || !mimeType) {
      return res.status(400).json({ error: 'missing_parameters' });
    }

    try {
      const { validateDocument } = await import('../services/documentValidation');
      const validation = await validateDocument(filePath, docKey, mimeType);
      res.json({
        validation,
        summary: {
          isValid: validation.isValid,
          documentType: validation.documentType,
          confidence: validation.confidence,
          errorCount: validation.errors.length,
          warningCount: validation.warnings.length
        }
      });
    } catch (error) {
      console.error('Validation test error:', error);
      res.status(500).json({ error: 'validation_failed', message: String(error) });
    }
  });
}

// POST /applications/:id/documents/:docId/link — owner-scoped signed download link
router.post('/applications/:id/documents/:docId/link', requireAuth, requireOwnerOrRole(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    const docId = Number(req.params.docId);
    const ttlSec = Math.max(30, Math.min(86400, Number((req.body?.ttlSec as number) || 600)));

    const exists = await AppDataSource.query(
      'SELECT TOP 1 id FROM application_documents WHERE id=@0 AND application_id=@1',
      [docId, id]
    );
    if (!exists.length) return res.status(404).json({ error: 'document_not_found' });

    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const payload = `kind=appdoc&id=${docId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const url = `/downloads/${token}`;
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// GET /applications/:id/documents/:docId/ocr — Get OCR results for a specific document
router.get('/applications/:id/documents/:docId/ocr', requireAuth, async (req, res) => {
  // Check if user has admin/ops role
  const userRoles = (req as any).user?.roles || [];
  if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
    return res.status(403).json({ error: 'forbidden' });
  }
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);
    const docId = Number(req.params.docId);

    // Verify document belongs to application
    const docExists = await AppDataSource.query(
      'SELECT TOP 1 id, doc_key FROM application_documents WHERE id=@0 AND application_id=@1',
      [docId, applicationId]
    );
    
    if (!docExists.length) {
      return res.status(404).json({ error: 'document_not_found' });
    }

    // Get OCR results
    const { getOcrResults } = await import('../services/documentOcrService');
    const ocrResult = await getOcrResults(docId);

    if (!ocrResult) {
      return res.status(404).json({ error: 'ocr_not_found', message: 'No OCR processing found for this document' });
    }

    return res.json({
      id: ocrResult.id,
      documentId: docId,
      documentKey: docExists[0].doc_key,
      status: ocrResult.status,
      mode: ocrResult.textractMode,
      pageCount: ocrResult.pageCount,
      text: ocrResult.text,
      kvPairs: ocrResult.kvPairs,
      queryResults: ocrResult.queryResults,
      errorMessage: ocrResult.errorMessage,
      processedAt: ocrResult.processedAt,
      createdAt: ocrResult.createdAt,
      updatedAt: ocrResult.updatedAt
    });
  } catch (err) {
    console.error('[OCR] Get OCR results failed:', err);
    return res.status(500).json({ error: 'get_ocr_failed' });
  }
});

// GET /applications/:id/ocr — Get all OCR results for an application
router.get('/applications/:id/ocr', requireAuth, async (req, res) => {
  // Check if user has admin/ops role
  const userRoles = (req as any).user?.roles || [];
  if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
    return res.status(403).json({ error: 'forbidden' });
  }
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);

    // Get all documents with OCR results
    const rows = await AppDataSource.query(
      `SELECT 
         ad.id as document_id,
         ad.doc_key,
         ad.mime_type,
         ad.created_at as uploaded_at,
         ocr.id as ocr_id,
         ocr.textract_mode,
         ocr.status,
         ocr.page_count,
         ocr.text,
         ocr.kv_pairs,
         ocr.query_results,
         ocr.error_message,
         ocr.processed_at,
         ocr.created_at as ocr_created_at
       FROM application_documents ad
       LEFT JOIN document_ocr ocr ON ocr.application_document_id = ad.id
       WHERE ad.application_id=@0
       ORDER BY ad.created_at DESC`,
      [applicationId]
    );

    const results = rows.map((row: any) => ({
      documentId: row.document_id,
      documentKey: row.doc_key,
      mimeType: row.mime_type,
      uploadedAt: row.uploaded_at,
      ocr: row.ocr_id ? {
        id: row.ocr_id,
        status: row.status,
        mode: row.textract_mode,
        pageCount: row.page_count,
        text: row.text,
        kvPairs: row.kv_pairs ? JSON.parse(row.kv_pairs) : null,
        queryResults: row.query_results ? JSON.parse(row.query_results) : null,
        errorMessage: row.error_message,
        processedAt: row.processed_at,
        createdAt: row.ocr_created_at
      } : null
    }));

    return res.json({
      applicationId,
      documents: results,
      totalDocuments: results.length,
      processedDocuments: results.filter((r: any) => r.ocr?.status === 'COMPLETED').length,
      pendingDocuments: results.filter((r: any) => r.ocr?.status === 'PENDING').length,
      failedDocuments: results.filter((r: any) => r.ocr?.status === 'FAILED').length
    });
  } catch (err) {
    console.error('[OCR] Get all OCR results failed:', err);
    return res.status(500).json({ error: 'get_all_ocr_failed' });
  }
});

// POST /applications/:id/documents/:docId/ocr/retry — Retry failed OCR
router.post('/applications/:id/documents/:docId/ocr/retry', requireAuth, async (req, res) => {
  // Check if user has admin/ops role
  const userRoles = (req as any).user?.roles || [];
  if (!userRoles.includes('admin') && !userRoles.includes('ops')) {
    return res.status(403).json({ error: 'forbidden' });
  }
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);
    const docId = Number(req.params.docId);

    // Verify document belongs to application
    const docExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM application_documents WHERE id=@0 AND application_id=@1',
      [docId, applicationId]
    );
    
    if (!docExists.length) {
      return res.status(404).json({ error: 'document_not_found' });
    }

    // Get OCR record
    const ocrRows = await AppDataSource.query(
      'SELECT TOP 1 id, status FROM document_ocr WHERE application_document_id=@0',
      [docId]
    );

    if (!ocrRows.length) {
      return res.status(404).json({ error: 'ocr_not_found' });
    }

    const ocrId = ocrRows[0].id;

    // Retry OCR
    const { retryFailedOcr } = await import('../services/documentOcrService');
    await retryFailedOcr(ocrId);

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'document.ocr.retry',
      resourceType: 'application_document',
      resourceId: String(docId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { ocrId }
    });

    return res.json({ 
      ok: true, 
      message: 'OCR processing has been queued for retry',
      ocrId 
    });
  } catch (err) {
    console.error('[OCR] Retry OCR failed:', err);
    return res.status(500).json({ error: 'retry_ocr_failed', message: String(err) });
  }
});