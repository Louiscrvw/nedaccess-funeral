import { getFileSource } from '../storage';
import type { FileRef } from '../storage/FileSource';
import { detectText, analyzeDocument, analyzeIdSmart, type OcrResult } from './textract';
import { startDocumentTextDetection, startDocumentAnalysis, getDocumentTextDetection, getDocumentAnalysis } from './textractAsync';
import { startQueriesAnalysis, extractQueryAnswers, type QueryResultsV2 } from './textractQueries';

/** Flatten V2 query results to the legacy { text, confidence } shape used by non-invoice consumers. */
function flattenQueryResults(v2: QueryResultsV2 | null): Record<string, { text: string; confidence?: number }> {
  if (!v2) return {};
  return Object.fromEntries(
    Object.entries(v2).map(([alias, r]) => {
      const hit: { text: string; confidence?: number } = { text: r.winner.text };
      if (r.winner.confidence !== undefined) hit.confidence = r.winner.confidence;
      return [alias, hit];
    })
  );
}
import { uploadForTextractProcessing, cleanupProcessedDocument, type S3Reference } from './s3Lifecycle';
import { audit } from './audit';
import { config } from '../config/config';
import { env } from '../config/env';
import { buildDemoBankStatementOcr } from './ocrDemoBankStatement';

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
 * DEMO/LOCAL: complete OCR without AWS and trigger the same downstream
 * income-verification path as production Textract completion.
 */
async function processDocumentDemo(
  applicationDocumentId: number,
  ocrConfig: OcrConfig,
  isAgent: boolean,
  fkColumn: string,
  docsTable: string
): Promise<void> {
  const t0 = Date.now();
  const { documents: QDocs, applicationAnswers: QAnswers, identities: QIdentities, applications: QApps } =
    await import('../queries');

  console.log(
    `[OCR_DEMO] Processing document ${applicationDocumentId} in demo mode (mode=${ocrConfig.mode}) — AWS Textract skipped`
  );

  await QDocs.updateOcrStatusToProcessing(fkColumn, applicationDocumentId);

  const docs = await QDocs.getDocumentForOcrProcessing(docsTable, applicationDocumentId);
  if (!docs || docs.length === 0) {
    throw new Error(`Document ${applicationDocumentId} not found in ${docsTable}`);
  }
  const doc = docs[0];
  const applicationId = Number(doc.application_id);
  const docKey = String(doc.doc_key || '');

  let queryResults: QueryResultsV2 | null = null;
  let features: { blocks: any[] } | null = null;
  let text = `[OCR_DEMO] Synthetic result for ${docKey || 'document'}`;

  if (docKey === 'bank_statement' && applicationId) {
    const answerRows = await QAnswers.getApplicationScalarAnswers(applicationId);
    const answers: Record<string, unknown> = {};
    for (const row of answerRows) {
      try {
        answers[row.field_key] = JSON.parse(row.field_value);
      } catch {
        answers[row.field_key] = row.field_value;
      }
    }

    const appRows = await QApps.getApplicationById(applicationId);
    const userId = appRows?.[0]?.user_id ? Number(appRows[0].user_id) : null;
    let holder = '';
    if (userId) {
      const idRows = await QIdentities.getIdentityByUserId(userId);
      if (Array.isArray(idRows) && idRows[0]) {
        holder = `${idRows[0].first_name || ''} ${idRows[0].last_name || ''}`.trim();
      }
    }
    if (!holder) {
      holder = String(
        answers['personal_details.full_name'] ||
          answers['life_assured.full_name'] ||
          'Demo Account Holder'
      );
    }

    const bankName = String(
      answers['bank.bank_name'] ||
        answers['debit_order.bank'] ||
        answers['debit_order.bank_name'] ||
        'Unknown Bank'
    );
    const accountNumber = String(answers['bank.account_number'] || '11001234567');
    const declaredIncome = Number(answers['income.net_salary'] || 15000);

    const demo = buildDemoBankStatementOcr({
      bankName,
      accountHolder: holder,
      accountNumber,
      declaredIncome: Number.isFinite(declaredIncome) ? declaredIncome : 15000,
    });
    queryResults = demo.queryResults;
    features = { blocks: demo.blocks };
    text = demo.text;
    console.log(
      `[OCR_DEMO] Synthetic bank statement for app ${applicationId}: bank="${bankName}", income=${declaredIncome}`
    );
  } else {
    // Non-bank docs: mark complete with empty payload so workflow is not blocked
    queryResults = {};
    features = { blocks: [] };
  }

  await QDocs.updateOcrExtractionResults(
    fkColumn,
    applicationDocumentId,
    'COMPLETED',
    1,
    text,
    JSON.stringify({ demo: true }),
    queryResults ? JSON.stringify(queryResults) : null,
    features ? JSON.stringify(features) : null
  );

  const ocrRows = await QDocs.checkOcrRecordExists(fkColumn, applicationDocumentId);
  const ocrRecordId = ocrRows?.[0]?.id ? Number(ocrRows[0].id) : 0;

  const dt = Date.now() - t0;
  console.log(`[OCR_DEMO] Completed document ${applicationDocumentId} in ${dt}ms (ocrId=${ocrRecordId})`);

  await audit({
    actorId: 'system',
    action: 'document.ocr.completed',
    resourceType: 'application_document',
    resourceId: String(applicationDocumentId),
    meta: { mode: ocrConfig.mode, demo: true, durationMs: dt },
  });

  if (docKey === 'bank_statement' && applicationId && ocrRecordId && queryResults) {
    await finalizeQueriesOcrResult({
      applicationDocumentId,
      applicationId,
      docKey,
      ocrRecordId,
      queryResults,
      blocks: features?.blocks || [],
    });
  }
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

  // Determine document type if not provided by checking which FK column is populated in OCR record
  const { documents: QDocs, products: QProducts } = await import('../queries');
  let isAgent = isAgentDocument;
  if (isAgent === undefined) {
    const ocrCheck = await QDocs.checkOcrDocumentType(applicationDocumentId);
    if (ocrCheck && ocrCheck.length > 0) {
      isAgent = ocrCheck[0].agent_application_document_id !== null;
    } else {
      isAgent = false; // Default to regular if OCR record not found yet
    }
  }

  const fkColumn = isAgent ? 'agent_application_document_id' : 'application_document_id';
  const docsTable = isAgent ? 'agent_application_documents' : 'application_documents';

  let s3Ref: S3Reference | null = null;

  try {

    // ── Local demo OCR (no AWS) ─────────────────────────────────────────────
    if (env.OCR_DEMO_MODE) {
      await processDocumentDemo(applicationDocumentId, ocrConfig, isAgent, fkColumn, docsTable);
      return;
    }

    // Update status to PROCESSING
    await QDocs.updateOcrStatusToProcessing(fkColumn, applicationDocumentId);

    // Get document from correct table
    const docs = await QDocs.getDocumentForOcrProcessing(docsTable, applicationDocumentId);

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
    let queryResults: QueryResultsV2 | null = null;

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
      await QDocs.updateOcrS3Reference(fkColumn, applicationDocumentId, s3Ref.bucket, s3Ref.key);
    }

    switch (ocrConfig.mode) {
      case 'DETECT_TEXT': {
        if (useAsync && s3Ref) {
          // Use async Textract API (recommended)
          const jobId = await startDocumentTextDetection(s3Ref);
          
          // Update job_id in database
          await QDocs.updateOcrJobId(fkColumn, applicationDocumentId, jobId);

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
          await QDocs.updateOcrJobId(fkColumn, applicationDocumentId, jobId);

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

        // Ensure document is in S3 (required for async Textract API)
        let s3Bucket: string;
        let s3Key: string;

        if (fileRef.kind === 's3') {
          s3Bucket = fileRef.bucket;
          s3Key = fileRef.key;
        } else {
          const bytes = await getFileSource().getBytes(fileRef);
          const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
          const uploadResult = await uploadToS3ForProcessing(applicationDocumentId, buffer, doc.mime_type);
          s3Bucket = uploadResult.bucket;
          s3Key = uploadResult.key;
          s3Ref = { bucket: s3Bucket, key: s3Key };
        }

        // Persist S3 reference so the polling worker can clean up after completion
        await QDocs.updateOcrS3Reference(fkColumn, applicationDocumentId, s3Bucket, s3Key);

        // Start async Textract job
        const jobId = await startQueriesAnalysis(s3Bucket, s3Key, ocrConfig.queries);

        // Update job_id in database
        await QDocs.updateOcrJobId(fkColumn, applicationDocumentId, jobId);

        console.log(`[OCR] Started Textract job ${jobId} for document ${applicationDocumentId}, will be completed by background polling worker`);

        // Job will be completed by textract-polling-worker (same pattern as DETECT_TEXT/ANALYZE_DOCUMENT)
        return;
      }

      default:
        throw new Error(`Unsupported OCR mode: ${ocrConfig.mode}`);
    }

    // Update document_ocr with results
    // Store raw blocks in features column for table extraction
    const features = result.raw?.blocks ? { blocks: result.raw.blocks } : null;
    
    await QDocs.updateOcrExtractionResults(
      fkColumn,
      applicationDocumentId,
      'COMPLETED',
      result.pages ?? null,
      result.text ?? null,
      JSON.stringify(result.kv || {}),
      queryResults ? JSON.stringify(queryResults) : null,
      features ? JSON.stringify(features) : null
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

    if (s3Ref) {
      cleanupProcessedDocument(s3Ref)
        .catch(err => console.warn(`[OCR] S3 cleanup failed for document ${applicationDocumentId}:`, err.message));
    }

  } catch (error: any) {
    console.error(`[OCR] Failed processing document ${applicationDocumentId}:`, error);

    // Update status to FAILED
    await QDocs.updateOcrStatusToFailed(fkColumn, applicationDocumentId, error.message || 'Unknown error');

    // Audit log
    await audit({
      actorId: 'system',
      action: 'document.ocr.failed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { mode: ocrConfig.mode, error: error.message }
    });

    if (s3Ref) {
      cleanupProcessedDocument(s3Ref)
        .catch(err => console.warn(`[OCR] S3 cleanup failed for document ${applicationDocumentId}:`, err.message));
    }

    throw error;
  }
}

/**
 * Get OCR results for a document
 */
export async function getOcrResults(applicationDocumentId: number): Promise<DocumentOcrResult | null> {
  const { documents: QDocs } = await import('../queries');

  const rows = await QDocs.getOcrRecordsByDocumentId(applicationDocumentId);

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
  const { documents: QDocs } = await import('../queries');

  // Get OCR record
  const rows = await QDocs.getOcrRecordWithQueries(ocrId);

  if (!rows || rows.length === 0) {
    throw new Error('OCR record not found');
  }

  const ocr = rows[0];

  // Reset to PENDING
  await QDocs.resetOcrToPending(ocrId);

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
 * Uses uploadForTextractProcessing from s3Lifecycle (reads bucket from DB config)
 */
async function uploadToS3ForProcessing(
  documentId: number,
  bytes: Buffer,
  mimeType: string
): Promise<{ bucket: string; key: string }> {
  const ref = await uploadForTextractProcessing(bytes, documentId, mimeType);
  return { bucket: ref.bucket, key: ref.key };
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
  // Use passed isAgentDocument flag or fall back to false (post-migration: unified table)
  let isAgent = isAgentDocument;
  if (isAgent === undefined) {
    // Post-migration: all applications use unified table
    isAgent = false;
  }

  // Check if record already exists using correct FK column
  const { documents: QDocs } = await import('../queries');
  const fkColumn = isAgent ? 'agent_application_document_id' : 'application_document_id';
  const existing = await QDocs.checkOcrRecordExists(fkColumn, applicationDocumentId);

  if (existing && existing.length > 0 && existing[0]) {
    const existingStatus = existing[0].status;
    // If OCR is still in-flight, reuse the existing record to avoid duplicates
    if (existingStatus === 'PENDING' || existingStatus === 'PROCESSING') {
      return existing[0].id;
    }
    // COMPLETED or FAILED — fall through to insert a fresh record for resubmission
  }

  // Create new record with correct FK column
  const result = await QDocs.insertOcrRecord(
    applicationDocumentId,
    ocrConfig.mode,
    'PENDING',
    ocrConfig.queries ? JSON.stringify(ocrConfig.queries) : null,
    docKey || null,
    isAgent,
    applicationId ?? null
  );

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
  const { documents: QDocs } = await import('../queries');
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
  const doc = await QDocs.getApplicationIdFromDocument(applicationDocumentId);

  if (!doc.length) {
    return;
  }

  const applicationId = doc[0].application_id;

  // Check if review already exists
  const existingReview = await QDocs.checkOcrReviewExists(applicationId);

  if (existingReview.length > 0) {
    console.log(`[OCR] Review record already exists for application ${applicationId}`);
    return;
  }

  // Get document_ocr_id
  const ocrRecord = await QDocs.getDocumentOcrIdByDocId(applicationDocumentId);

  if (!ocrRecord.length) {
    return;
  }

  // Create review record
  await QDocs.createOcrReview(
    applicationId,
    ocrRecord[0].id,
    'PENDING',
    avgConfidence,
    JSON.stringify(queryResults)
  );

  console.log(`[OCR] Created review record for application ${applicationId} (avg confidence: ${avgConfidence.toFixed(1)}%)`);

  // TODO: Send notification to ops team
  // await sendOcrReviewNotification(applicationId, avgConfidence);
}

/**
 * Clear existing OCR results for an application (for retry)
 * Marks OCR records as SUPERSEDED and deletes income verifications
 * 
 * @param applicationId - Application ID
 * @param docKeys - Optional array of doc_keys to filter (only clear specific documents)
 * @returns Stats about records cleared
 */
export async function clearExistingOcrResults(
  applicationId: number,
  docKeys?: string[]
): Promise<{ ocrCleared: number; verificationsCleared: number }> {
  const { documents: QDocs } = await import('../queries');
  
  console.log(`[OCR_CLEAR] Clearing OCR results for application ${applicationId}${docKeys ? ` (docKeys: ${docKeys.join(', ')})` : ''}`);
  
  // Delete OCR records and reviews to allow retry
  const ocrResult = await QDocs.supersedeOcrRecords(applicationId, docKeys);
  console.log(`[OCR_CLEAR] Deleted ${ocrResult.rowsAffected} OCR records (and dependent reviews)`);
  
  // Delete income verifications (only if not filtering by doc_key, or if bank_statement is included)
  let verificationResult = { rowsAffected: 0 };
  if (!docKeys || docKeys.includes('bank_statement')) {
    verificationResult = await QDocs.deleteIncomeVerifications(applicationId);
    console.log(`[OCR_CLEAR] Deleted ${verificationResult.rowsAffected} income verification records`);
  }

  // Delete invoice verifications (only if vehicle_quote is included)
  if (!docKeys || docKeys.includes('vehicle_quote')) {
    try {
      const { invoiceVerifications: QInvoiceVerifications } = await import('../queries');
      await QInvoiceVerifications.deleteInvoiceVerificationsByApplicationId(applicationId);
      console.log(`[OCR_CLEAR] Deleted invoice verification records`);
    } catch (err) {
      // Table may not exist yet (pre-migration) — log and continue
      console.warn(`[OCR_CLEAR] Could not delete invoice_verifications (table may not exist yet):`, err);
    }
  }

  return {
    ocrCleared: ocrResult.rowsAffected,
    verificationsCleared: verificationResult.rowsAffected
  };
}

/**
 * Finalize QUERIES-mode OCR after the Textract analysis job completes.
 * Called by textract-polling-worker once it detects job completion and has
 * already persisted the raw results to document_ocr. Triggers the same
 * downstream processing (confidence review, income verification, invoice
 * verification) that previously ran inline in the synchronous poll path.
 */
export async function finalizeQueriesOcrResult(params: {
  applicationDocumentId: number;
  applicationId: number;
  docKey: string;
  ocrRecordId: number;
  queryResults: QueryResultsV2;
  blocks: any[];
}): Promise<void> {
  const { applicationDocumentId, applicationId, docKey, ocrRecordId, queryResults, blocks } = params;
  const { products: QProducts } = await import('../queries');

  const INCOME_VERIFICATION_PRODUCTS = ['personal_loan', 'vehicle_finance', 'overdraft', 'test_income_verification'];

  // Confidence review check (non-blocking)
  setImmediate(async () => {
    try {
      await checkAndCreateOcrReview(applicationDocumentId, flattenQueryResults(queryResults));
    } catch (err) {
      console.error(`[OCR] Failed to create review check for document ${applicationDocumentId}:`, err);
    }
  });

  // Income verification for bank_statement
  if (docKey === 'bank_statement' && applicationId) {
    setImmediate(async () => {
      try {
        const { applications: QApps } = await import('../queries');
        const productId = await QApps.getApplicationProductIdOnly(applicationId);

        if (!productId) {
          console.log(`[OCR] Skipping income verification - application ${applicationId} not found`);
          return;
        }

        const productRows = await QProducts.getProductKeyById(productId);
        const productKey = productRows[0]?.key_slug;

        if (!INCOME_VERIFICATION_PRODUCTS.includes(productKey)) {
          console.log(`[OCR] Skipping income verification for product "${productKey}" (not in allowed list: ${INCOME_VERIFICATION_PRODUCTS.join(', ')})`);
          return;
        }

        console.log(`[OCR] Product "${productKey}" requires income verification - proceeding for application ${applicationId}`);

        const { verifyIncomeFromOcrResults } = await import('./incomeVerification');
        // Pass ALL blocks (TABLE, CELL, WORD) - parser needs them all to extract text
        await verifyIncomeFromOcrResults(applicationId, ocrRecordId, flattenQueryResults(queryResults), blocks);
        console.log(`[OCR] Income verification triggered for application ${applicationId}`);
      } catch (err) {
        console.error(`[OCR] Income verification failed for application ${applicationId}:`, err);
      }
    });
  }

  // Invoice verification for vehicle_quote (vehicle_finance product only)
  if (docKey === 'vehicle_quote' && applicationId) {
    setImmediate(async () => {
      try {
        const { applications: QApps } = await import('../queries');
        const productId = await QApps.getApplicationProductIdOnly(applicationId);

        if (!productId) {
          console.log(`[OCR] Skipping invoice verification - application ${applicationId} not found`);
          return;
        }

        const productRows = await QProducts.getProductKeyById(productId);
        const productKey = productRows[0]?.key_slug;

        if (productKey !== 'vehicle_finance') {
          console.log(`[OCR] Skipping invoice verification for product "${productKey}" (only runs for vehicle_finance)`);
          return;
        }

        console.log(`[OCR] Triggering invoice verification for application ${applicationId}`);

        const { verifyInvoiceFromOcrResults } = await import('./invoiceVerification');
        const { mergeInvoiceFields, extractTableCells, extractKvPairs, extractRawLines } = await import('./invoiceOcrExtractor');

        const tableKvPairs = extractTableCells(blocks);
        const kvPairs = extractKvPairs(blocks);
        const rawText = extractRawLines(blocks);
        const enrichedFields = await mergeInvoiceFields(queryResults, tableKvPairs, kvPairs, rawText);

        await verifyInvoiceFromOcrResults(applicationId, ocrRecordId, enrichedFields);
        console.log(`[OCR] Invoice verification triggered for application ${applicationId}`);
      } catch (err) {
        console.error(`[OCR] Invoice verification failed for application ${applicationId}:`, err);
      }
    });
  }
}

