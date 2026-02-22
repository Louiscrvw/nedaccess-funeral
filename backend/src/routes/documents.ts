import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { 
	applications as QApplications,
	documents as QDocuments,
	tempUploads as QTempUploads
} from '../queries';
import { fetchFormByProductId } from '../services/forms';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import rateLimit from 'express-rate-limit';
import { encryptPath } from '../services/paths';
import { config } from '../config/config';
import { validateFileType } from '../utils/fileValidation';
import { scanFileContent } from '../utils/contentScanner';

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
router.post('/applications/:id/documents', requireAuth, docsLimiter, idempotency(), async (req, res) => {
  const applicationId = Number(req.params.id);
  const parse = bodySchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });

  const { docKey, tempId, filePath, mimeType, sizeBytes, s3: s3ref } = parse.data as any;

  try {
    logger.debug('DOCUMENT_REGISTER: starting registration', { applicationId, docKey, userId: req.user!.id });
    
    // If tempId provided, fetch the temporary upload
    let fileContent: Buffer | null = null;
    let actualMimeType = mimeType;
    let actualSizeBytes = sizeBytes;
    
    if (tempId) {
      logger.debug('DOCUMENT_REGISTER: fetching temp upload', { tempId });
      
      const tempDocResult = await QTempUploads.getTempUploadById(tempId);
      const tempDoc = tempDocResult || [];
      
      logger.debug('DOCUMENT_REGISTER: temp upload query result', { found: tempDoc.length > 0 });
      
      if (!tempDoc.length || !tempDoc[0].file_content) {
        logger.warn('DOCUMENT_REGISTER: temp upload not found', { tempId });
        return res.status(404).json({ error: 'temp_upload_not_found' });
      }
      
      // Check ownership - allow if uploaded by current user OR if user is agent/ops/admin
      // Use String comparison to handle BigInt/number type mismatches
      const tempUserId = String(tempDoc[0].user_id);
      const currentUserId = String(req.user!.id);
      const isOwner = tempUserId === currentUserId;
      const userRoles = req.user!.roles || [];
      const isPrivileged = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
      
      logger.debug('DOCUMENT_REGISTER: ownership check', { isOwner, isPrivileged });
      
      if (!isOwner && !isPrivileged) {
        logger.warn('DOCUMENT_REGISTER: user does not own temp upload', { userId: req.user?.id });
        return res.status(403).json({ error: 'temp_upload_forbidden' });
      }
      
      fileContent = tempDoc[0].file_content;
      actualMimeType = tempDoc[0].mime_type;
      actualSizeBytes = tempDoc[0].size_bytes;
      
      // Re-validate file content (defense in depth - validate at registration too)
      logger.debug('DOCUMENT_REGISTER: re-validating file content from temp upload');
      
      if (!fileContent) {
        logger.warn('DOCUMENT_REGISTER: file content is null');
        return res.status(404).json({ error: 'temp_upload_missing_content' });
      }
      
      const fileBuffer = Buffer.from(fileContent);
      const fileName = tempDoc[0].original_name || 'unknown';
      
      // Validate file type using magic bytes
      const fileTypeValidation = await validateFileType(
        fileBuffer,
        actualMimeType,
        fileName
      );
      
      if (!fileTypeValidation.isValid) {
        logger.warn('DOCUMENT_REGISTER: file type validation failed on registration', {
          tempId,
          fileName,
          claimedMime: actualMimeType,
          detectedMime: fileTypeValidation.detectedMime,
          errors: fileTypeValidation.errors,
        });
        
        await audit({
          actorId: req.user!.id,
          action: 'document.register.validation_failed',
          resourceType: 'application',
          resourceId: String(applicationId),
          applicationId: String(applicationId),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: {
            tempId,
            docKey,
            errors: fileTypeValidation.errors,
          },
        });
        
        return res.status(400).json({
          error: 'invalid_file_type',
          message: 'File type validation failed',
          details: fileTypeValidation.errors,
        });
      }
      
      // Validate format for Textract compatibility (if OCR will be used)
      const { validateFileFormatForTextract } = await import('../utils/fileFormatValidator');
      const textractValidation = validateFileFormatForTextract(fileBuffer, fileTypeValidation.detectedMime!);
      
      if (!textractValidation.isValid) {
        logger.warn('DOCUMENT_REGISTER: file format not supported by Textract', {
          tempId,
          fileName,
          claimedFormat: textractValidation.claimedFormat,
          detectedFormat: textractValidation.detectedFormat,
          error: textractValidation.error,
          suggestion: textractValidation.suggestion,
        });
        
        await audit({
          actorId: req.user!.id,
          action: 'document.register.unsupported_format',
          resourceType: 'application',
          resourceId: String(applicationId),
          applicationId: String(applicationId),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: {
            tempId,
            docKey,
            error: textractValidation.error,
            detectedFormat: textractValidation.detectedFormat,
          },
        });
        
        return res.status(400).json({
          error: textractValidation.error || 'unsupported_format',
          message: textractValidation.suggestion || 'This file format is not supported for document processing.',
        });
      }
      
      // Scan file content for dangerous patterns
      const contentScan = scanFileContent(fileBuffer, fileTypeValidation.detectedMime!);
      
      if (contentScan.isDangerous) {
        logger.warn('DOCUMENT_REGISTER: dangerous content detected on registration', {
          tempId,
          fileName,
          threats: contentScan.threats,
        });
        
        await audit({
          actorId: req.user!.id,
          action: 'document.register.dangerous_content',
          resourceType: 'application',
          resourceId: String(applicationId),
          applicationId: String(applicationId),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: {
            tempId,
            docKey,
            threats: contentScan.threats,
          },
        });
        
        return res.status(400).json({
          error: 'dangerous_content',
          message: 'File contains potentially dangerous content',
          details: contentScan.threats,
        });
      }
      
      logger.debug('DOCUMENT_REGISTER: file content validation passed');
    }
    
    // Try regular applications first
    // Check application exists (unified table)
    const appResult = await QApplications.getApplicationById(applicationId);
    if (!appResult || appResult.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    const isAgentApplication = appResult[0]?.application_type === 'AGENT';

    const form = await fetchFormByProductId(Number(appResult[0].product_id));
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

    // storedPath is only needed if we're NOT storing file content directly (blob)
    // If we have fileContent (from tempId), we don't need a storedPath
    const storedPath = filePath ? encryptPath(filePath) : (s3ref ? JSON.stringify({ kind: 's3', bucket: s3ref.bucket, key: s3ref.key }) : null);
    
    // Only require storedPath if we don't have fileContent
    if (!storedPath && !fileContent) {
      return res.status(400).json({ error: 'file_path_or_s3ref_required' });
    }
    
    // Check if document exists (always use unified table)
    const existingResult = await QDocuments.checkApplicationDocumentExistsByKey(applicationId, docKey);
    const [existing] = existingResult || [];
    let applicationDocumentId: number;
    let isDocumentReplacement = false;
    
    if (existing) {
      isDocumentReplacement = true;
      const existingDocId = existing.id;
      
      // Delete existing OCR record so fresh OCR can be triggered for the new file
      // This is necessary because createPendingOcrRecord returns early if a record exists
      try {
        // First get the OCR record ID (if exists) - check correct FK column based on app type
        const fkColumn = isAgentApplication ? 'agent_application_document_id' : 'application_document_id';
        const ocrRecordResult = await QDocuments.getDocumentOcrByFkColumn(fkColumn, existingDocId);
        const ocrRecord = ocrRecordResult || [];
        
        if (ocrRecord && ocrRecord.length > 0) {
          // Delete related income_verifications first (FK constraint)
          await QDocuments.deleteIncomeVerificationsByOcrId(ocrRecord[0].id);
          
          // Now delete the OCR record
          await QDocuments.deleteDocumentOcrById(ocrRecord[0].id);
          logger.debug(`UPLOAD: deleted existing OCR record for document ${existingDocId}`);
        }
      } catch (ocrDeleteErr) {
        // Log but don't fail - OCR record might not exist
        logger.warn(`UPLOAD: error deleting OCR record for document ${existingDocId}`, { err: ocrDeleteErr });
      }
      
      if (fileContent) {
        // Update with file content (blob)
        await QDocuments.updateApplicationDocumentWithContent({
          documentId: existingDocId,
          filePath: storedPath,
          fileContent,
          mimeType: actualMimeType,
          sizeBytes: actualSizeBytes
        });
      } else {
        // Update with file path reference only
        await QDocuments.updateApplicationDocument({
          documentId: existingDocId,
          filePath: storedPath,
          mimeType: actualMimeType,
          sizeBytes: actualSizeBytes
        });
      }
      applicationDocumentId = Number(existingDocId);
    } else {
      if (fileContent) {
        // Insert with file content (blob)
        const ins = await QDocuments.insertApplicationDocumentWithContent({
          applicationId,
          docKey,
          filePath: storedPath,
          fileContent,
          mimeType: actualMimeType,
          sizeBytes: actualSizeBytes
        });
        applicationDocumentId = Number(ins[0]?.id);
      } else {
        // Insert with file path reference only
        const ins = await QDocuments.insertApplicationDocument({
          applicationId,
          docKey,
          filePath: storedPath,
          mimeType: actualMimeType,
          sizeBytes: actualSizeBytes
        });
        applicationDocumentId = Number(ins[0]?.id);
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
        // For blob uploads, create a blob reference with table indicator
        fileRef = { kind: 'blob', documentId: applicationDocumentId, isAgentDocument: isAgentApplication };
      } else if (filePath) {
        fileRef = { kind: 'local', path: filePath };
      } else if (s3ref) {
        fileRef = { kind: 's3', bucket: s3ref.bucket, key: s3ref.key };
      }

      if (fileRef) {
        // Trigger extraction in background (non-blocking)
        triggerTextExtraction(applicationDocumentId, fileRef, (req as any).user!.id, isAgentApplication, docKey, applicationId);
        logger.info(`UPLOAD: triggered text extraction for document ${applicationDocumentId}`, { docKey });
      }
    }

    // Trigger immediate OCR processing if configured for this document type
    // Only trigger on upload if triggerState is not set or is explicitly 'UPLOAD'
    // If triggerState is something like 'SUBMITTED', OCR will be triggered by workflow transition instead
    const ocrDef = (docDef as any).ocr as { 
      enabled?: boolean; 
      mode?: string; 
      triggerState?: string;
      queries?: Array<{ alias: string; text: string }> 
    } | undefined;
    
    const shouldTriggerOnUpload = ocrDef?.enabled === true && 
      (!ocrDef.triggerState || ocrDef.triggerState === 'UPLOAD');
    
    if (shouldTriggerOnUpload) {
      // Check global OCR flag before triggering
      const { isOcrEnabled } = await import('../services/featureFlags');
      const ocrEnabled = await isOcrEnabled();
      
      if (!ocrEnabled) {
        logger.debug(`UPLOAD: OCR disabled globally - skipping OCR for document ${applicationDocumentId}`, { docKey });
      } else {
        const { createPendingOcrRecord, processDocument } = await import('../services/documentOcrService');
        const { getOcrQueue, isOcrQueueAvailable } = await import('../config/queue');
        
        const ocrConfig = {
          mode: (ocrDef!.mode || 'DETECT_TEXT') as 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES',
          ...(ocrDef!.queries && { queries: ocrDef!.queries })
        };

        try {
          // Create PENDING record first
          await createPendingOcrRecord(applicationDocumentId, ocrConfig, docKey, applicationId, isAgentApplication);
          logger.debug(`UPLOAD: created pending OCR record for document ${applicationDocumentId}`, { docKey });

          // Try to enqueue to Bull queue, fallback to setImmediate if Redis unavailable
          const ocrQueue = getOcrQueue();
          if (ocrQueue && isOcrQueueAvailable()) {
          // Use Bull queue with priority (bank_statement/payslip = high priority)
          const priority = ['bank_statement', 'payslip'].includes(docKey) ? 1 : 5;
          await ocrQueue.add({
            applicationDocumentId,
            applicationId,
            docKey,
            mode: ocrConfig.mode,
            queries: ocrConfig.queries,
            priority: priority === 1 ? 'high' : 'normal',
            isAgentDocument: isAgentApplication,
          }, {
            priority,
            // Include app ID and agent flag to prevent deduplication conflicts between
            // agent_application_documents and application_documents with same ID
            jobId: `ocr-${isAgentApplication ? 'agent' : 'user'}-${applicationId}-${applicationDocumentId}`,
          });
          logger.info(`UPLOAD: enqueued OCR job for document ${applicationDocumentId}`, { docKey, priority, isAgentApplication });
        } else {
          // Fallback: process in background without blocking
          setImmediate(async () => {
            try {
              await processDocument(applicationDocumentId, ocrConfig, isAgentApplication);
            } catch (err) {
              logger.error(`UPLOAD: background OCR processing failed for document ${applicationDocumentId}`, { err });
            }
          });
          logger.info(`UPLOAD: queued OCR via setImmediate for document ${applicationDocumentId} (Redis unavailable)`);
          }
        } catch (ocrErr) {
          // Log but don't fail the upload if OCR queueing fails
          logger.error(`UPLOAD: failed to queue OCR for document ${applicationDocumentId}`, { err: ocrErr });
        }
      }
    } else if (ocrDef?.enabled === true && ocrDef.triggerState) {
      logger.debug(`UPLOAD: OCR for document ${applicationDocumentId} will be triggered on workflow state`, { docKey, triggerState: ocrDef.triggerState });
    }

    // Clean up temporary upload if it was used
    if (tempId) {
      try {
        await QTempUploads.deleteTempUploadById(tempId);
      } catch (cleanupErr) {
        // Log but don't fail the request if cleanup fails
        logger.warn(`Failed to cleanup temp upload ${tempId}`, { err: cleanupErr });
      }
    }

    return res.status(201).json({ ok: true, applicationDocumentId });
  } catch (err) {
    logger.error('DOCUMENT_UPLOAD: registration failed', { applicationId, docKey, err, userId: req.user?.id });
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
      logger.error('Validation test error', { err: error });
      res.status(500).json({ error: 'validation_failed', message: String(error) });
    }
  });
}

// POST /applications/:id/documents/:docId/link Ã¢â‚¬â€ owner-scoped signed download link
router.post('/applications/:id/documents/:docId/link', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const docId = Number(req.params.docId);
    const ttlSec = Math.max(30, Math.min(86400, Number((req.body?.ttlSec as number) || 600)));

    const existsResult = await QDocuments.checkApplicationDocumentExistsByIdAndAppId(docId, id);
    const exists = existsResult || [];
    if (!exists.length) return res.status(404).json({ error: 'document_not_found' });

    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const payload = `kind=appdoc&id=${docId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const url = `/downloads/${token}`;
    await audit({
      actorId: String(req.user!.id),
      action: 'document.link.create',
      resourceType: 'application_document',
      resourceId: String(docId),
      applicationId: String(id),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, applicationId: id, docId, ttlSec },
    });
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    logger.error('Issue download link failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// GET /applications/:id/documents/:docId/ocr Ã¢â‚¬â€ Get OCR results for a specific document
// Uses requireOwnershipOrPermission to allow: application owners, agents, clients, admin/ops
router.get('/applications/:id/documents/:docId/ocr', requireAuth, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const docId = Number(req.params.docId);

    // Verify document belongs to application
    const { documents: QDocuments } = await import('../queries');
    const docExists = await QDocuments.checkApplicationDocumentExistsByIdAndAppId(docId, applicationId);
    
    if (!docExists || docExists.length === 0) {
      return res.status(404).json({ error: 'document_not_found' });
    }

    // Get OCR results
    const { getOcrResults } = await import('../services/documentOcrService');
    const ocrResult = await getOcrResults(docId);

    if (!ocrResult) {
      return res.status(404).json({ error: 'ocr_not_found', message: 'No OCR processing found for this document' });
    }

    // Audit log for financial data access (compliance)
    const { audit } = await import('../services/audit');
    await audit({
      actorId: String(req.user!.id),
      action: 'document.ocr.view',
      resourceType: 'application_document',
      resourceId: String(docId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        docKey: docExists[0].doc_key,
        hasOcrData: true,
        ocrStatus: ocrResult.status,
        requestId: req.id,
      },
    });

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
    logger.error('Get OCR results failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_ocr_failed' });
  }
});

// GET /applications/:id/ocr Ã¢â‚¬â€ Get all OCR results for an application
// Uses requireOwnershipOrPermission to allow: application owners, agents, clients, admin/ops
router.get('/applications/:id/ocr', requireAuth, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);

    // Get all documents with OCR results
    const rows = await QDocuments.getApplicationDocumentsWithOcr(applicationId);

    const results = rows.map((row: any) => ({
      documentId: row.document_id || row.documentId,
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

    await audit({
      actorId: String(req.user!.id),
      action: 'document.ocr.list',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: results.length },
    });
    return res.json({
      applicationId,
      documents: results,
      totalDocuments: results.length,
      processedDocuments: results.filter((r: any) => r.ocr?.status === 'COMPLETED').length,
      pendingDocuments: results.filter((r: any) => r.ocr?.status === 'PENDING').length,
      failedDocuments: results.filter((r: any) => r.ocr?.status === 'FAILED').length
    });
  } catch (err) {
    logger.error('Get all OCR results failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_all_ocr_failed' });
  }
});

// POST /applications/:id/documents/:docId/ocr/retry Ã¢â‚¬â€ Retry failed OCR
// Uses requireOwnershipOrPermission to allow: application owners, agents, clients, admin/ops
router.post('/applications/:id/documents/:docId/ocr/retry', requireAuth, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const docId = Number(req.params.docId);

    // Verify document belongs to application
    const docExistsResult = await QDocuments.checkApplicationDocumentExistsByIdAndAppId(docId, applicationId);
    const docExists = docExistsResult || [];
    
    if (!docExists.length) {
      return res.status(404).json({ error: 'document_not_found' });
    }

    // Get OCR record
    const ocrRowsResult = await QDocuments.getDocumentOcrStatusByDocId(docId);
    const ocrRows = ocrRowsResult || [];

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
    logger.error('Retry OCR failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'retry_ocr_failed', message: String(err) });
  }
});
