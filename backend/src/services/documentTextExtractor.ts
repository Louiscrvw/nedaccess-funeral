import { documentOcr as QDocumentOcr } from '../queries';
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

  try {
    const existing = await QDocumentOcr.checkDocumentOcrExists(applicationDocumentId, isAgentDocument);

    if (existing && existing.length > 0) {
      console.log(`[TEXT_EXTRACT] OCR record already exists for document ${applicationDocumentId}, skipping`);
      return;
    }

    const insertResult = await QDocumentOcr.insertDocumentOcrForTextExtraction(
      applicationDocumentId,
      isAgentDocument,
      docKey || null,
      applicationId || null
    );

    const ocrId = insertResult[0]?.id;

    const result = await detectText(fileRef);

    await QDocumentOcr.updateDocumentOcrCompleted(ocrId, result.pages ?? 1, result.text ?? '');

    const dt = Date.now() - t0;
    console.log(`[TEXT_EXTRACT] Completed text extraction for document ${applicationDocumentId} in ${dt}ms`);

    await audit({
      actorId: actorId || 'system',
      action: 'document.text_extract.completed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { durationMs: dt, textLength: result.text?.length || 0 }
    });

  } catch (error: any) {
    console.error(`[TEXT_EXTRACT] Failed extracting text from document ${applicationDocumentId}:`, error);

    await QDocumentOcr.updateDocumentOcrFailedByFk(applicationDocumentId, isAgentDocument, error.message || 'Unknown error');

    await audit({
      actorId: actorId || 'system',
      action: 'document.text_extract.failed',
      resourceType: 'application_document',
      resourceId: String(applicationDocumentId),
      meta: { error: error.message }
    });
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
