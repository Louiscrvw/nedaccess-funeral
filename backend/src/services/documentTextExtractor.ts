import { AppDataSource } from '../config/typeorm.ops';
import { getFileSource } from '../storage';
import type { FileRef } from '../storage/FileSource';
import { detectText } from './textract';
import { audit } from './audit';

/**
 * Extract full text from a document immediately after upload
 * Stores raw text output in document_ocr table for later refinement
 */
export async function extractTextFromDocument(
  applicationDocumentId: number,
  fileRef: FileRef,
  actorId: string,
  isAgentDocument: boolean,
  docKey?: string,
  applicationId?: number
): Promise<void> {
  const t0 = Date.now();
  console.log(`[TEXT_EXTRACT] Starting text extraction for document ${applicationDocumentId}`);

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Use the passed isAgentDocument flag to determine correct FK column
  const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';

  try {

    // Check if OCR record already exists (idempotent)
    const existing = await AppDataSource.query(
      `SELECT id FROM document_ocr WHERE ${fkColumn}=@0`,
      [applicationDocumentId]
    );

    if (existing && existing.length > 0) {
      console.log(`[TEXT_EXTRACT] OCR record already exists for document ${applicationDocumentId}, skipping`);
      return;
    }

    // Create PROCESSING record with correct FK column, doc_key, and application_id
    const insertQuery = isAgentDocument
      ? `INSERT INTO document_ocr 
         (agent_application_document_id, textract_mode, status, doc_key, application_id, created_at, updated_at)
         OUTPUT INSERTED.id
         VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`
      : `INSERT INTO document_ocr 
         (application_document_id, textract_mode, status, doc_key, application_id, created_at, updated_at)
         OUTPUT INSERTED.id
         VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`;

    const insertResult = await AppDataSource.query(insertQuery, [
      applicationDocumentId,
      'DETECT_TEXT',
      'PROCESSING',
      docKey || null,
      applicationId || null
    ]);

    const ocrId = insertResult[0]?.id;

    // Extract text using AWS Textract DetectText (simplest, fastest, cheapest)
    const result = await detectText(fileRef);

    // Store results
    await AppDataSource.query(
      `UPDATE document_ocr 
       SET status=@0, 
           page_count=@1, 
           text=@2,
           processed_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE id=@3`,
      ['COMPLETED', result.pages ?? 1, result.text ?? '', ocrId]
    );

    const dt = Date.now() - t0;
    console.log(`[TEXT_EXTRACT] Completed text extraction for document ${applicationDocumentId} in ${dt}ms`);

    // Audit log
    await audit({
      actorId: actorId || 'system',
      action: 'document.text_extract.completed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { durationMs: dt, textLength: result.text?.length || 0 }
    });

  } catch (error: any) {
    console.error(`[TEXT_EXTRACT] Failed extracting text from document ${applicationDocumentId}:`, error);

    // Update status to FAILED (fkColumn already determined at function start)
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
      actorId: actorId || 'system',
      action: 'document.text_extract.failed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { error: error.message }
    });

    // Don't throw - we don't want to block document upload if text extraction fails
  }
}

/**
 * Trigger text extraction in background (non-blocking)
 */
export async function triggerTextExtraction(
  applicationDocumentId: number,
  fileRef: FileRef,
  actorId: string,
  isAgentDocument: boolean,
  docKey?: string,
  applicationId?: number
): Promise<void> {
  setImmediate(async () => {
    try {
      await extractTextFromDocument(applicationDocumentId, fileRef, actorId, isAgentDocument, docKey, applicationId);
    } catch (err) {
      console.error(`[TEXT_EXTRACT] Background extraction failed for document ${applicationDocumentId}:`, err);
    }
  });
}

