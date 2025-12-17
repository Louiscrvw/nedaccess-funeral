import { AppDataSource } from '../config/typeorm.ops';
import { getFileSource } from '../storage';
import type { FileRef } from '../storage/FileSource';
import { detectText, analyzeDocument, analyzeIdSmart, type OcrResult } from './textract';
import { startDocumentTextDetection, startDocumentAnalysis, getDocumentTextDetection, getDocumentAnalysis } from './textractAsync';
import { startQueriesAnalysis, pollQueriesResult, extractQueryAnswers } from './textractQueries';
import { uploadForTextractProcessing, cleanupProcessedDocument, type S3Reference } from './s3Lifecycle';
import { audit } from './audit';
import { config } from '../config/config';
import { env } from '../config/env';

export interface OcrConfig {
  mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';
  queries?: Array<{ alias: string; text: string }>;
  async?: boolean; // Force async processing
  features?: ('FORMS' | 'TABLES')[]; // For ANALYZE_DOCUMENT mode
  confidence?: number; // Minimum confidence threshold
}

export interface DocumentOcrResult {
  id: number;
  applicationDocumentId: number;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  textractMode: string;
  pageCount: number | null;
  text: string | null;
  kvPairs: Record<string, unknown> | null;
  queryResults: Record<string, { text: string; confidence?: number }> | null;
  errorMessage: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Process a document with AWS Textract based on OCR configuration
 */
export async function processDocument(
  applicationDocumentId: number,
  ocrConfig: OcrConfig,
  isAgentDocument?: boolean
): Promise<void> {
  const t0 = Date.now();
  console.log(`[OCR] Starting processing for document ${applicationDocumentId} with mode ${ocrConfig.mode}`);

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Determine document type if not provided by checking which FK column is populated in OCR record
  let isAgent = isAgentDocument;
  if (isAgent === undefined) {
    const ocrCheck = await AppDataSource.query(
      'SELECT agent_application_document_id, application_document_id FROM document_ocr WHERE agent_application_document_id=@0 OR application_document_id=@0',
      [applicationDocumentId]
    );
    if (ocrCheck && ocrCheck.length > 0) {
      isAgent = ocrCheck[0].agent_application_document_id !== null;
    } else {
      isAgent = false; // Default to regular if OCR record not found yet
    }
  }

  const fkColumn = isAgent ? 'agent_application_document_id' : 'application_document_id';
  const docsTable = isAgent ? 'agent_application_documents' : 'application_documents';

  try {

    // Update status to PROCESSING
    await AppDataSource.query(
      `UPDATE document_ocr SET status=@0, updated_at=GETUTCDATE() WHERE ${fkColumn}=@1 AND status=@2`,
      ['PROCESSING', applicationDocumentId, 'PENDING']
    );

    // Get document from correct table
    const docs = await AppDataSource.query(
      `SELECT id, doc_key, file_path, file_content, mime_type, application_id FROM ${docsTable} WHERE id=@0`,
      [applicationDocumentId]
    );

    if (!docs || docs.length === 0) {
      throw new Error(`Document ${applicationDocumentId} not found in ${docsTable}`);
    }

    const doc = docs[0];
    
    // Build FileRef for the document
    let fileRef: FileRef;
    if (doc.file_content) {
      // Document stored as blob - convert to Buffer
      const buffer = Buffer.from(doc.file_content);
      // For blob data, we'll upload to S3 temporarily for processing
      const uploadResult = await uploadToS3ForProcessing(applicationDocumentId, buffer, doc.mime_type);
      fileRef = { kind: 's3', bucket: uploadResult.bucket, key: uploadResult.key };
    } else if (doc.file_path) {
      // Document stored as file path or S3
      try {
        const pathData = JSON.parse(doc.file_path);
        if (pathData.kind === 's3') {
          fileRef = { kind: 's3', bucket: pathData.bucket, key: pathData.key };
        } else {
          throw new Error('Unknown file_path format');
        }
      } catch {
        // Assume encrypted file path
        fileRef = { kind: 'local', path: doc.file_path };
      }
    } else {
      throw new Error('Document has no file_content or file_path');
    }

    // Determine if we should use async processing
    // AWS recommends async for all production workloads
    const useAsync = ocrConfig.async !== false; // Default to true

    // Process based on mode
    let result: any = null;
    let queryResults: Record<string, { text: string; confidence?: number }> | null = null;
    let s3Ref: S3Reference | null = null;

    // For async processing, ensure document is in S3
    if (useAsync && (ocrConfig.mode === 'DETECT_TEXT' || ocrConfig.mode === 'ANALYZE_DOCUMENT')) {
      if (fileRef.kind !== 's3') {
        // Upload to S3 for async processing
        const bytes = await getFileSource().getBytes(fileRef);
        const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
        s3Ref = await uploadForTextractProcessing(buffer, applicationDocumentId, doc.mime_type);
      } else {
        s3Ref = { bucket: fileRef.bucket, key: fileRef.key };
      }

      // Store S3 reference in database
      await AppDataSource.query(
        `UPDATE document_ocr SET s3_bucket=@0, s3_key=@1 WHERE ${fkColumn}=@2`,
        [s3Ref.bucket, s3Ref.key, applicationDocumentId]
      );
    }

    switch (ocrConfig.mode) {
      case 'DETECT_TEXT': {
        if (useAsync && s3Ref) {
          // Use async Textract API (recommended)
          const jobId = await startDocumentTextDetection(s3Ref);
          
          // Update job_id in database
          await AppDataSource.query(
            `UPDATE document_ocr SET job_id=@0 WHERE ${fkColumn}=@1`,
            [jobId, applicationDocumentId]
          );

          console.log(`[OCR] Started async text detection job ${jobId}, will be processed by background worker`);
          
          // Job will be completed by background worker
          return;
        } else {
          // Fallback to sync (for small documents or when async disabled)
          const ocrResult = await detectText(fileRef);
          result = ocrResult;
        }
        break;
      }

      case 'ANALYZE_DOCUMENT': {
        if (useAsync && s3Ref) {
          // Use async Textract API (recommended)
          const features = ocrConfig.features || ['FORMS', 'TABLES'];
          const jobId = await startDocumentAnalysis(s3Ref, features);
          
          // Update job_id in database
          await AppDataSource.query(
            `UPDATE document_ocr SET job_id=@0 WHERE ${fkColumn}=@1`,
            [jobId, applicationDocumentId]
          );

          console.log(`[OCR] Started async document analysis job ${jobId}, will be processed by background worker`);
          
          // Job will be completed by background worker
          return;
        } else {
          // Fallback to sync
          const ocrResult = await analyzeDocument(fileRef);
          result = ocrResult;
        }
        break;
      }

      case 'ANALYZE_ID': {
        const idResult = await analyzeIdSmart(fileRef);
        result = {
          text: Object.entries(idResult.fields).map(([k, v]) => `${k}: ${v}`).join('\n'),
          pages: 1,
          kv: idResult.fields,
          raw: idResult.raw
        };
        break;
      }

      case 'QUERIES': {
        if (!ocrConfig.queries || ocrConfig.queries.length === 0) {
          throw new Error('QUERIES mode requires queries array');
        }

        // For QUERIES mode, we need S3 bucket/key (async API requirement)
        // If document is not in S3, we need to upload it first
        let s3Bucket: string;
        let s3Key: string;

        if (fileRef.kind === 's3') {
          s3Bucket = fileRef.bucket;
          s3Key = fileRef.key;
        } else {
          // Upload to S3 for async processing
          const bytes = await getFileSource().getBytes(fileRef);
          const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
          const uploadResult = await uploadToS3ForProcessing(applicationDocumentId, buffer, doc.mime_type);
          s3Bucket = uploadResult.bucket;
          s3Key = uploadResult.key;
        }

        // Start async Textract job
        const jobId = await startQueriesAnalysis(s3Bucket, s3Key, ocrConfig.queries);
        
        // Update job_id in database
        await AppDataSource.query(
          `UPDATE document_ocr SET job_id=@0 WHERE ${fkColumn}=@1`,
          [jobId, applicationDocumentId]
        );

        console.log(`[OCR] Started Textract job ${jobId} for document ${applicationDocumentId}`);

        // Poll for results (with timeout)
        const jobResult = await pollQueriesResult(jobId, 120000); // 2 minute timeout

        if (jobResult.status === 'FAILED') {
          throw new Error('Textract job failed');
        }

        // Extract query answers
        queryResults = extractQueryAnswers(jobResult.blocks);
        
        result = {
          text: Object.entries(queryResults).map(([k, v]) => `${k}: ${v.text}`).join('\n'),
          pages: 1,
          kv: queryResults,
          raw: jobResult
        };
        break;
      }

      default:
        throw new Error(`Unsupported OCR mode: ${ocrConfig.mode}`);
    }

    // Update document_ocr with results
    // Store raw blocks in features column for table extraction
    const features = result.raw?.blocks ? { blocks: result.raw.blocks } : null;
    
    await AppDataSource.query(
      `UPDATE document_ocr 
       SET status=@0, 
           page_count=@1, 
           text=@2, 
           kv_pairs=@3, 
           query_results=@4,
           features=@5,
           processed_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE ${fkColumn}=@6`,
      [
        'COMPLETED',
        result.pages ?? null,
        result.text ?? null,
        JSON.stringify(result.kv || {}),
        queryResults ? JSON.stringify(queryResults) : null,
        features ? JSON.stringify(features) : null,
        applicationDocumentId
      ]
    );

    const dt = Date.now() - t0;
    console.log(`[OCR] Completed processing for document ${applicationDocumentId} in ${dt}ms`);

    // Audit log
    await audit({
      actorId: 'system',
      action: 'document.ocr.completed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { mode: ocrConfig.mode, durationMs: dt }
    });

    // Check confidence and create review if needed (non-blocking)
    if (ocrConfig.mode === 'QUERIES' && queryResults) {
      setImmediate(async () => {
        try {
          await checkAndCreateOcrReview(applicationDocumentId, queryResults);
        } catch (err) {
          console.error(`[OCR] Failed to create review check for document ${applicationDocumentId}:`, err);
        }
      });
    }

    // Trigger income verification for bank_statement documents (QUERIES mode is synchronous)
    // OCR results are already stored at this point, so verifyIncome can fetch them
    // Only trigger for specific products that require income verification
    const INCOME_VERIFICATION_PRODUCTS = ['personal_loan', 'test_income_verification'];
    
    if (ocrConfig.mode === 'QUERIES' && doc.doc_key === 'bank_statement' && doc.application_id) {
      setImmediate(async () => {
        try {
          // Check product before triggering income verification
          const { lookupApplication } = await import('../utils/applicationLookup');
          const appLookup = await lookupApplication(doc.application_id, 'product_id');
          
          if (!appLookup) {
            console.log(`[OCR] Skipping income verification - application ${doc.application_id} not found`);
            return;
          }
          
          // Get product key
          const productRows = await AppDataSource.query(
            'SELECT key_slug FROM products WHERE id=@0',
            [appLookup.app.product_id]
          );
          
          const productKey = productRows[0]?.key_slug;
          
          if (!INCOME_VERIFICATION_PRODUCTS.includes(productKey)) {
            console.log(`[OCR] Skipping income verification for product "${productKey}" (not in allowed list: ${INCOME_VERIFICATION_PRODUCTS.join(', ')})`);
            return;
          }
          
          console.log(`[OCR] Product "${productKey}" requires income verification - proceeding for application ${doc.application_id}`);
          
          const { verifyIncomeFromOcrResults } = await import('./incomeVerification');
          
          // Get the OCR record ID
          const ocrRecord = await AppDataSource.query(
            `SELECT id FROM document_ocr WHERE ${fkColumn}=@0`,
            [applicationDocumentId]
          );
          
          if (ocrRecord && ocrRecord.length > 0) {
            // Pass ALL blocks (TABLE, CELL, WORD) - parser needs them all to extract text
            // The parser will filter to find TABLE blocks but needs WORD blocks in the map
            const allBlocks = result.raw?.blocks || [];
            
            await verifyIncomeFromOcrResults(
              doc.application_id,
              ocrRecord[0].id,
              queryResults || {},
              allBlocks
            );
            console.log(`[OCR] Income verification triggered for application ${doc.application_id}`);
          }
        } catch (err) {
          console.error(`[OCR] Income verification failed for application ${doc.application_id}:`, err);
        }
      });
    }

  } catch (error: any) {
    console.error(`[OCR] Failed processing document ${applicationDocumentId}:`, error);

    // Update status to FAILED
    await AppDataSource.query(
      `UPDATE document_ocr 
       SET status=@0, 
           error_message=@1,
           processed_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE ${fkColumn}=@2`,
      ['FAILED', error.message || 'Unknown error', applicationDocumentId]
    );

    // Audit log
    await audit({
      actorId: 'system',
      action: 'document.ocr.failed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { mode: ocrConfig.mode, error: error.message }
    });

    throw error;
  }
}

/**
 * Get OCR results for a document
 */
export async function getOcrResults(applicationDocumentId: number): Promise<DocumentOcrResult | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const rows = await AppDataSource.query(
    `SELECT id, application_document_id, textract_mode, status, job_id, 
            page_count, text, kv_pairs, query_results, error_message, 
            processed_at, created_at, updated_at
     FROM document_ocr 
     WHERE application_document_id=@0`,
    [applicationDocumentId]
  );

  if (!rows || rows.length === 0) {
    return null;
  }

  const row = rows[0];
  return {
    id: row.id,
    applicationDocumentId: row.application_document_id,
    status: row.status,
    textractMode: row.textract_mode,
    pageCount: row.page_count,
    text: row.text,
    kvPairs: row.kv_pairs ? JSON.parse(row.kv_pairs) : null,
    queryResults: row.query_results ? JSON.parse(row.query_results) : null,
    errorMessage: row.error_message,
    processedAt: row.processed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

/**
 * Retry failed OCR processing
 */
export async function retryFailedOcr(ocrId: number): Promise<void> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Get OCR record
  const rows = await AppDataSource.query(
    'SELECT id, application_document_id, textract_mode, queries FROM document_ocr WHERE id=@0',
    [ocrId]
  );

  if (!rows || rows.length === 0) {
    throw new Error('OCR record not found');
  }

  const ocr = rows[0];

  // Reset to PENDING
  await AppDataSource.query(
    `UPDATE document_ocr 
     SET status=@0, error_message=NULL, job_id=NULL, updated_at=GETUTCDATE()
     WHERE id=@1`,
    ['PENDING', ocrId]
  );

  // Re-trigger processing
  const ocrConfig: OcrConfig = {
    mode: ocr.textract_mode,
    queries: ocr.queries ? JSON.parse(ocr.queries) : undefined
  };

  // Process in background
  setImmediate(async () => {
    try {
      await processDocument(ocr.application_document_id, ocrConfig);
    } catch (err) {
      console.error(`[OCR] Retry failed for document ${ocr.application_document_id}:`, err);
    }
  });
}

/**
 * Helper: Upload document to S3 for async Textract processing
 */
async function uploadToS3ForProcessing(
  documentId: number,
  bytes: Buffer,
  mimeType: string
): Promise<{ bucket: string; key: string }> {
  // Use existing S3 upload functionality
  const { s3 } = await import('../config/aws');
  const { env } = await import('../config/env');
  const { PutObjectCommand } = await import('@aws-sdk/client-s3');

  if (!s3) {
    throw new Error('S3 client not initialized');
  }

  const bucket = env.AWS_TEXTRACT_S3_BUCKET || 'nedaccess-bucket-v2';
  const key = `ocr-processing/${Date.now()}-${documentId}`;

  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: bytes,
    ContentType: mimeType
  }));

  return { bucket, key };
}

/**
 * Create a pending OCR record
 */
export async function createPendingOcrRecord(
  applicationDocumentId: number,
  ocrConfig: OcrConfig,
  docKey?: string,
  applicationId?: number,
  isAgentDocument?: boolean
): Promise<number> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Use passed isAgentDocument flag or fall back to detection
  let isAgent = isAgentDocument;
  if (isAgent === undefined && applicationId) {
    // Fallback detection only if not provided
    const { lookupApplication } = await import('../utils/applicationLookup');
    const appLookup = await lookupApplication(applicationId, 'id');
    isAgent = appLookup?.isAgentApplication || false;
  }
  isAgent = isAgent || false;

  // Check if record already exists using correct FK column
  const fkColumn = isAgent ? 'agent_application_document_id' : 'application_document_id';
  const existing = await AppDataSource.query(
    `SELECT id FROM document_ocr WHERE ${fkColumn}=@0`,
    [applicationDocumentId]
  );

  if (existing && existing.length > 0) {
    return existing[0].id;
  }

  // Create new record with correct FK column
  const insertQuery = isAgent
    ? `INSERT INTO document_ocr 
       (agent_application_document_id, textract_mode, status, queries, doc_key, application_id, created_at, updated_at)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, GETUTCDATE(), GETUTCDATE())`
    : `INSERT INTO document_ocr 
       (application_document_id, textract_mode, status, queries, doc_key, application_id, created_at, updated_at)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, GETUTCDATE(), GETUTCDATE())`;

  const result = await AppDataSource.query(insertQuery, [
    applicationDocumentId,
    ocrConfig.mode,
    'PENDING',
    ocrConfig.queries ? JSON.stringify(ocrConfig.queries) : null,
    docKey || null,
    applicationId || null
  ]);

  return result[0].id;
}

/**
 * Check OCR confidence and create review record if needed
 * 
 * @param applicationDocumentId - Document ID
 * @param queryResults - OCR query results with confidence scores
 */
async function checkAndCreateOcrReview(
  applicationDocumentId: number,
  queryResults: Record<string, { text: string; confidence?: number }>
): Promise<void> {
  const { getAwsConfig } = await import('./awsConfig');
  const confidenceThreshold = await getAwsConfig('OCR_CONFIDENCE_THRESHOLD', 90);

  // Calculate average confidence
  const confidences = Object.values(queryResults)
    .map(r => r.confidence || 0)
    .filter(c => c > 0);

  if (confidences.length === 0) {
    return; // No confidence scores available
  }

  const avgConfidence = confidences.reduce((sum, c) => sum + c, 0) / confidences.length;

  // Only create review if below threshold
  if (avgConfidence >= confidenceThreshold) {
    return;
  }

  console.log(`[OCR] Document ${applicationDocumentId} has low confidence (${avgConfidence.toFixed(1)}%), creating review record`);

  // Get application_id from document
  const doc = await AppDataSource.query(
    'SELECT TOP 1 application_id FROM application_documents WHERE id=@0',
    [applicationDocumentId]
  );

  if (!doc.length) {
    return;
  }

  const applicationId = doc[0].application_id;

  // Check if review already exists
  const existingReview = await AppDataSource.query(
    'SELECT TOP 1 id FROM application_ocr_reviews WHERE application_id=@0',
    [applicationId]
  );

  if (existingReview.length > 0) {
    console.log(`[OCR] Review record already exists for application ${applicationId}`);
    return;
  }

  // Get document_ocr_id
  const ocrRecord = await AppDataSource.query(
    'SELECT TOP 1 id FROM document_ocr WHERE application_document_id=@0',
    [applicationDocumentId]
  );

  if (!ocrRecord.length) {
    return;
  }

  // Create review record
  await AppDataSource.query(
    `INSERT INTO application_ocr_reviews 
     (application_id, document_ocr_id, review_status, confidence_score, original_data, created_at, updated_at)
     VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
    [
      applicationId,
      ocrRecord[0].id,
      'PENDING',
      avgConfidence,
      JSON.stringify(queryResults)
    ]
  );

  console.log(`[OCR] Created review record for application ${applicationId} (avg confidence: ${avgConfidence.toFixed(1)}%)`);

  // TODO: Send notification to ops team
  // await sendOcrReviewNotification(applicationId, avgConfidence);
}

