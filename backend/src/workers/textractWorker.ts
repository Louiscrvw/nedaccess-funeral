/**
 * Textract Background Worker
 * 
 * Polls pending Textract jobs and updates results when complete
 */

import { AppDataSource } from '../config/typeorm.ops';
import { getDocumentTextDetection, getDocumentAnalysis } from '../services/textractAsync';
import { cleanupProcessedDocument, buildS3Reference } from '../services/s3Lifecycle';
import { audit } from '../services/audit';

let isProcessing = false;
let workerInterval: NodeJS.Timeout | null = null;

/**
 * Process all pending Textract jobs
 */
export async function processTextractQueue(): Promise<void> {
  // Prevent concurrent processing
  if (isProcessing) {
    console.log('[Textract Worker] Already processing, skipping this cycle');
    return;
  }

  isProcessing = true;

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Find all PROCESSING jobs with job_id
    const rows = await AppDataSource.query(
      `SELECT TOP 10 id, application_document_id, textract_mode, job_id, s3_bucket, s3_key, retry_count
       FROM document_ocr 
       WHERE status = 'PROCESSING' AND job_id IS NOT NULL
       ORDER BY created_at ASC`
    );

    if (rows.length === 0) {
      // No jobs to process
      return;
    }

    console.log(`[Textract Worker] Found ${rows.length} pending jobs to check`);

    // Process each job
    for (const row of rows) {
      await processJob(row);
    }

  } catch (error: any) {
    console.error('[Textract Worker] Queue processing error:', error);
  } finally {
    isProcessing = false;
  }
}

/**
 * Process a single Textract job
 */
async function processJob(job: any): Promise<void> {
  const { id, application_document_id, textract_mode, job_id, s3_bucket, s3_key, retry_count } = job;

  console.log(`[Textract Worker] Checking job ${job_id} for document ${application_document_id}`);

  try {
    let result: any;

    // Get results based on mode
    if (textract_mode === 'DETECT_TEXT') {
      result = await getDocumentTextDetection(job_id, {
        maxAttempts: 3, // Low attempts since this is background polling
        withPagination: true,
      });
    } else if (textract_mode === 'ANALYZE_DOCUMENT') {
      result = await getDocumentAnalysis(job_id, {
        maxAttempts: 3,
        withPagination: true,
      });
    } else {
      throw new Error(`Unsupported textract mode: ${textract_mode}`);
    }

    // Update database with results
    await AppDataSource.query(
      `UPDATE document_ocr 
       SET status=@0, 
           page_count=@1, 
           text=@2, 
           kv_pairs=@3,
           processed_at=GETUTCDATE(),
           updated_at=GETUTCDATE()
       WHERE id=@4`,
      [
        'COMPLETED',
        result.pages ?? null,
        result.text ?? null,
        JSON.stringify(result.kv || {}),
        id
      ]
    );

    console.log(`✅ [Textract Worker] Job ${job_id} completed successfully`);

    // Audit log
    await audit({
      actorId: 'system',
      action: 'document.ocr.worker.completed',
      resourceType: 'application_document',
      resourceId: String(application_document_id),
      meta: { jobId: job_id, mode: textract_mode }
    });

    // Cleanup S3 if configured
    if (s3_bucket && s3_key) {
      const s3Ref = buildS3Reference(s3_bucket, s3_key);
      await cleanupProcessedDocument(s3Ref);

      // Mark cleanup as complete
      await AppDataSource.query(
        'UPDATE document_ocr SET cleanup_completed=1 WHERE id=@0',
        [id]
      );
    }

  } catch (error: any) {
    console.error(`❌ [Textract Worker] Job ${job_id} processing failed:`, error.message);

    // Check if this is a timeout (job still in progress)
    if (error.message?.includes('still in progress')) {
      console.log(`[Textract Worker] Job ${job_id} still processing, will check again later`);
      return;
    }

    // Job actually failed
    const newRetryCount = (retry_count || 0) + 1;
    const maxRetries = 3;

    if (newRetryCount >= maxRetries) {
      // Mark as failed
      await AppDataSource.query(
        `UPDATE document_ocr 
         SET status=@0, 
             last_error=@1,
             retry_count=@2,
             processed_at=GETUTCDATE(),
             updated_at=GETUTCDATE()
         WHERE id=@3`,
        ['FAILED', error.message || 'Unknown error', newRetryCount, id]
      );

      console.error(`❌ [Textract Worker] Job ${job_id} failed permanently after ${newRetryCount} retries`);

      // Audit log
      await audit({
        actorId: 'system',
        action: 'document.ocr.worker.failed',
        resourceType: 'application_document',
        resourceId: String(application_document_id),
        meta: { jobId: job_id, error: error.message, retries: newRetryCount }
      });
    } else {
      // Increment retry count and try again later
      await AppDataSource.query(
        'UPDATE document_ocr SET retry_count=@0, last_error=@1, updated_at=GETUTCDATE() WHERE id=@2',
        [newRetryCount, error.message || 'Unknown error', id]
      );

      console.warn(`⚠️ [Textract Worker] Job ${job_id} retry ${newRetryCount}/${maxRetries}`);
    }
  }
}

/**
 * Start the Textract background worker
 * 
 * @param intervalMs - Polling interval in milliseconds (default 30 seconds)
 */
export function startTextractWorker(intervalMs: number = 30000): void {
  if (workerInterval) {
    console.warn('[Textract Worker] Worker already running');
    return;
  }

  console.log(`✅ [Textract Worker] Starting with ${intervalMs}ms interval`);

  // Run immediately
  setImmediate(() => {
    processTextractQueue().catch(error => {
      console.error('[Textract Worker] Initial run failed:', error);
    });
  });

  // Then run on interval
  workerInterval = setInterval(() => {
    processTextractQueue().catch(error => {
      console.error('[Textract Worker] Interval run failed:', error);
    });
  }, intervalMs);
}

/**
 * Stop the Textract background worker
 */
export function stopTextractWorker(): void {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
    console.log('✅ [Textract Worker] Stopped');
  }
}

/**
 * Check if worker is running
 */
export function isWorkerRunning(): boolean {
  return workerInterval !== null;
}

