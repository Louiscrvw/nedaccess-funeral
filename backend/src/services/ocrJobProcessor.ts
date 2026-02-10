import { Job } from 'bull';
import { AppDataSource } from '../config/typeorm.ops';
import { processDocument, type OcrConfig } from './documentOcrService';
import { audit } from './audit';
import { isOcrEnabled } from './featureFlags';

export interface OcrJobData {
  applicationDocumentId: number;
  applicationId: number;
  docKey: string;
  mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';
  queries?: Array<{ alias: string; text: string }>;
  priority: 'high' | 'normal' | 'low';
  isAgentDocument?: boolean;
}

export interface OcrJobResult {
  status: 'COMPLETED' | 'FAILED' | 'PROCESSING';
  applicationDocumentId: number;
  mode: string;
  durationMs?: number;
  error?: string;
}

export async function processOcrJob(job: Job<OcrJobData>): Promise<OcrJobResult> {
  const { applicationDocumentId, docKey, mode, queries, isAgentDocument } = job.data;
  const t0 = Date.now();

  // Check if OCR is enabled
  const ocrEnabled = await isOcrEnabled();
  if (!ocrEnabled) {
    console.log('[OCR Job] OCR disabled - job completed without processing');
    return {
      status: 'FAILED',
      applicationDocumentId,
      mode,
      durationMs: Date.now() - t0,
      error: 'OCR service is disabled'
    };
  }

  // Determine the correct FK column based on document type
  const fkColumn = isAgentDocument ? 'agent_application_document_id' : 'application_document_id';

  console.log('[OCR Job] Processing document ' + applicationDocumentId + ' (' + docKey + ') mode=' + mode + ' isAgent=' + !!isAgentDocument + ' attempt=' + (job.attemptsMade + 1));

  try {
    const ocrConfig: OcrConfig = { mode, ...(queries && { queries }) };
    await processDocument(applicationDocumentId, ocrConfig, isAgentDocument);

    const statusResult = await AppDataSource.query(
      `SELECT TOP 1 status FROM document_ocr WHERE ${fkColumn}=@0`,
      [applicationDocumentId]
    );

    const finalStatus = statusResult[0]?.status || 'COMPLETED';
    const durationMs = Date.now() - t0;

    console.log('[OCR Job] Document ' + applicationDocumentId + ' completed: ' + finalStatus + ' in ' + durationMs + 'ms');
    return { status: finalStatus, applicationDocumentId, mode, durationMs };

  } catch (error: any) {
    console.error('[OCR Job] Error processing document ' + applicationDocumentId + ':', error);

    if (isRetryableError(error)) {
      console.log('[OCR Job] Retryable error, will retry');
      throw error;
    }

    await AppDataSource.query(
      `UPDATE document_ocr SET status=@0, error_message=@1, processed_at=GETUTCDATE(), updated_at=GETUTCDATE() WHERE ${fkColumn}=@2 AND status != 'FAILED'`,
      ['FAILED', error.message || 'Unknown error', applicationDocumentId]
    );

    return { status: 'FAILED', applicationDocumentId, mode, durationMs: Date.now() - t0, error: error.message };
  }
}

export function onOcrJobCompleted(job: Job<OcrJobData>, result: OcrJobResult): void {
  console.log('[OCR Job] Job ' + job.id + ' completed: doc=' + job.data.applicationDocumentId + ' status=' + result.status);
}

export async function onOcrJobFailed(job: Job<OcrJobData>, err: Error): Promise<void> {
  console.error('[OCR Job] Job ' + job.id + ' failed after ' + job.attemptsMade + ' attempts:', err.message);

  // Determine the correct FK column based on document type
  const fkColumn = job.data.isAgentDocument ? 'agent_application_document_id' : 'application_document_id';

  try {
    await AppDataSource.query(
      `UPDATE document_ocr SET status=@0, error_message=@1, processed_at=GETUTCDATE(), updated_at=GETUTCDATE() WHERE ${fkColumn}=@2 AND status NOT IN ('COMPLETED', 'FAILED')`,
      ['FAILED', 'Failed after ' + job.attemptsMade + ' attempts: ' + err.message, job.data.applicationDocumentId]
    );

    await audit({
      actorId: 'system',
      action: 'document.ocr.job.failed',
      resourceType: 'application_document',
      resourceId: String(job.data.applicationDocumentId),
      applicationId: String(job.data.applicationId),
      meta: { docKey: job.data.docKey, mode: job.data.mode, attempts: job.attemptsMade, error: err.message, isAgentDocument: job.data.isAgentDocument }
    });
  } catch (e) {
    console.error('[OCR Job] Failed to update status:', e);
  }
}

function isRetryableError(error: any): boolean {
  const patterns = ['ThrottlingException', 'LimitExceededException', 'ECONNREFUSED', 'ETIMEDOUT', 'ServiceUnavailable'];
  return patterns.some(p => String(error.message || error.code || '').includes(p));
}
