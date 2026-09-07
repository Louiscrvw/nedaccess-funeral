import { Job } from 'bull';
import { documentOcr as QDocumentOcr } from '../queries';
import { processDocument, type OcrConfig } from './documentOcrService';
import { audit } from './audit';
import { isOcrEnabled } from './featureFlags';
import { bounceForFailure } from './incomeVerificationRouting';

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

  console.log('[OCR Job] Processing document ' + applicationDocumentId + ' (' + docKey + ') mode=' + mode + ' isAgent=' + !!isAgentDocument + ' attempt=' + (job.attemptsMade + 1));

  try {
    const ocrConfig: OcrConfig = { mode, ...(queries && { queries }) };
    await processDocument(applicationDocumentId, ocrConfig, isAgentDocument);

    const statusResult = await QDocumentOcr.getDocumentOcrStatusByDocumentId(applicationDocumentId, !!isAgentDocument);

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

    await QDocumentOcr.updateDocumentOcrFailed(applicationDocumentId, !!isAgentDocument, error.message || 'Unknown error');

    return { status: 'FAILED', applicationDocumentId, mode, durationMs: Date.now() - t0, error: error.message };
  }
}

export function onOcrJobCompleted(job: Job<OcrJobData>, result: OcrJobResult): void {
  console.log('[OCR Job] Job ' + job.id + ' completed: doc=' + job.data.applicationDocumentId + ' status=' + result.status);
}

export async function onOcrJobFailed(job: Job<OcrJobData>, err: Error): Promise<void> {
  console.error('[OCR Job] Job ' + job.id + ' failed after ' + job.attemptsMade + ' attempts:', err.message);

  try {
    await QDocumentOcr.updateDocumentOcrFailedFinal(
      job.data.applicationDocumentId,
      !!job.data.isAgentDocument,
      'Failed after ' + job.attemptsMade + ' attempts: ' + err.message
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

  await bounceOnBankStatementOcrJobFailed(job, err);
}

/**
 * OCR FAILED on a personal-loan or overdraft bank statement is a bounce-class failure —
 * there's no income verification result to classify, so route it as BOUNCE
 * directly. No-ops for any other doc_key/product.
 */
async function bounceOnBankStatementOcrJobFailed(job: Job<OcrJobData>, err: Error): Promise<void> {
  if (job.data.docKey !== 'bank_statement' || !job.data.applicationId) return;

  try {
    const applicationId = job.data.applicationId;
    const { applications: QApplications, products: QProducts } = await import('../queries');
    const productId = await QApplications.getApplicationProductIdOnly(applicationId);
    if (!productId) return;

    const productQuery = await QProducts.getProductKeyById(productId);
    const productKey = productQuery[0]?.key_slug;
    if (productKey !== 'personal_loan' && productKey !== 'overdraft') return;

    const { isAgentInitiatedApplication } = await import('../queries/applications');
    const isAgentApplication = await isAgentInitiatedApplication(applicationId);

    await bounceForFailure({
      applicationId,
      productKey,
      isAgentApplication,
      reason: `Bank statement OCR failed: ${err.message}`,
    });
    console.log(`[OCR Job] Bounced application ${applicationId} to PENDING_CORRECTION (bank statement OCR job failed)`);
  } catch (bounceErr: any) {
    console.error(`[OCR Job] Failed to bounce application ${job.data.applicationId} on OCR job failure:`, bounceErr?.message || bounceErr);
  }
}

function isRetryableError(error: any): boolean {
  const patterns = ['ThrottlingException', 'LimitExceededException', 'ECONNREFUSED', 'ETIMEDOUT', 'ServiceUnavailable', 'textract_timeout'];
  return patterns.some(p => String(error.message || error.code || '').includes(p));
}
