/**
 * Textract Polling Worker
 * 
 * Background worker that polls for completion of async Textract jobs.
 * Checks document_ocr table for records with status='PROCESSING' and job_id,
 * then fetches results from AWS and updates the database.
 *
 * Handles all modes: DETECT_TEXT, ANALYZE_DOCUMENT, and QUERIES.
 * For QUERIES mode, triggers downstream processing (confidence review,
 * income verification, invoice verification) via finalizeQueriesOcrResult.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { documentOcr as QDocumentOcr } from '../queries';
import { GetDocumentAnalysisCommand, GetDocumentTextDetectionCommand } from '@aws-sdk/client-textract';
import { getTextract } from '../config/aws';
import { extractQueryAnswers, type QueryResultsV2 } from '../services/textractQueries';
import { isOcrEnabled } from '../services/featureFlags';
import { cleanupProcessedDocument, buildS3Reference } from '../services/s3Lifecycle';
import { finalizeQueriesOcrResult } from '../services/documentOcrService';
import { getAwsConfig } from '../services/awsConfig';
import { bounceForFailure } from '../services/incomeVerificationRouting';

// Defaults — overridable at runtime via aws_config DB rows (no restart needed,
// values are re-read once per polling cycle due to getAwsConfig's 5-min cache).
const DEFAULT_POLL_INTERVAL_MS = 30000;
const DEFAULT_MAX_JOB_AGE_HOURS = 24;
const DEFAULT_POLL_CONCURRENCY = 5;

interface ProcessingJob {
  id: string;
  application_document_id: string;
  job_id: string;
  textract_mode: string | null;
  queries: string | null;
  created_at: Date;
  doc_key: string | null;
  application_id: string | null;
  s3_bucket: string | null;
  s3_key: string | null;
}

/**
 * Initialize database connection
 */
async function initializeDatabase(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    console.log('[Textract Polling] Database connection initialized');
  }
}

/**
 * Fetch all jobs in PROCESSING status with a job_id
 */
async function getProcessingJobs(): Promise<ProcessingJob[]> {
  const maxAgeHours = await getAwsConfig('AWS_TEXTRACT_MAX_JOB_AGE_HOURS', DEFAULT_MAX_JOB_AGE_HOURS);
  const result = await QDocumentOcr.getProcessingDocumentOcrJobs(maxAgeHours);
  return result as ProcessingJob[];
}

/**
 * Check AWS Textract job status and get results if complete
 */
async function checkJobStatus(job: ProcessingJob): Promise<{
  status: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS';
  blocks?: any[];
  statusMessage?: string;
}> {
  const textract = await getTextract();
  
  // Use GetDocumentAnalysis for ANALYZE_DOCUMENT, QUERIES modes
  // Use GetDocumentTextDetection for DETECT_TEXT mode
  const mode = job.textract_mode?.toUpperCase() || 'ANALYZE_DOCUMENT';
  
  let allBlocks: any[] = [];
  let nextToken: string | undefined;
  let finalStatus: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS' = 'IN_PROGRESS';
  let statusMessage: string | undefined;
  
  // Paginate through all results
  do {
    let response: any;
    
    if (mode === 'DETECT_TEXT') {
      response = await textract.send(new GetDocumentTextDetectionCommand({
        JobId: job.job_id,
        NextToken: nextToken,
      }));
    } else {
      // ANALYZE_DOCUMENT or QUERIES
      response = await textract.send(new GetDocumentAnalysisCommand({
        JobId: job.job_id,
        NextToken: nextToken,
      }));
    }
    
    // Check status
    if (response.JobStatus === 'IN_PROGRESS') {
      return { status: 'IN_PROGRESS' };
    }
    
    if (response.JobStatus === 'FAILED') {
      return { 
        status: 'FAILED', 
        statusMessage: response.StatusMessage || 'Textract job failed' 
      };
    }
    
    // Collect blocks
    if (response.Blocks) {
      allBlocks.push(...response.Blocks);
    }
    
    nextToken = response.NextToken;
    finalStatus = response.JobStatus === 'SUCCEEDED' || response.JobStatus === 'PARTIAL_SUCCESS' 
      ? 'SUCCEEDED' 
      : 'FAILED';
    statusMessage = response.StatusMessage;
    
  } while (nextToken);
  
  const result: any = {
    status: finalStatus,
    blocks: allBlocks,
  };
  if (statusMessage) result.statusMessage = statusMessage;
  return result;
}

/**
 * Extract text from blocks
 */
function extractText(blocks: any[]): string {
  return blocks
    .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string')
    .map(b => b.Text)
    .join('\n');
}

/**
 * Extract key-value pairs from blocks
 */
function extractKeyValuePairs(blocks: any[]): Record<string, string> {
  const kv: Record<string, string> = {};
  const blockMap = new Map<string, any>();
  
  for (const b of blocks) {
    if (b.Id) blockMap.set(b.Id, b);
  }
  
  for (const b of blocks) {
    if (b.BlockType === 'KEY_VALUE_SET' && b.EntityTypes?.includes('KEY')) {
      const keyParts: string[] = [];
      
      for (const rel of b.Relationships || []) {
        if (rel.Type === 'CHILD') {
          for (const cid of rel.Ids || []) {
            const cb = blockMap.get(cid);
            if (cb?.BlockType === 'WORD' && cb.Text) keyParts.push(cb.Text);
          }
        }
        
        if (rel.Type === 'VALUE') {
          for (const vid of rel.Ids || []) {
            const vb = blockMap.get(vid);
            if (!vb) continue;
            
            const valParts: string[] = [];
            for (const vrel of vb.Relationships || []) {
              if (vrel.Type === 'CHILD') {
                for (const w of vrel.Ids || []) {
                  const wb = blockMap.get(w);
                  if (wb?.BlockType === 'WORD' && wb.Text) valParts.push(wb.Text);
                }
              }
            }
            
            const k = keyParts.join(' ').trim();
            const v = valParts.join(' ').trim();
            if (k) kv[k] = v;
          }
        }
      }
    }
  }
  
  return kv;
}

/**
 * Update document_ocr record with completed results
 */
async function updateJobCompleted(
  job: ProcessingJob, 
  blocks: any[],
  queryResults?: QueryResultsV2
): Promise<void> {
  const text = extractText(blocks);
  const kv = extractKeyValuePairs(blocks);
  const pageCount = new Set(blocks.filter(b => b.Page).map(b => b.Page)).size || 1;
  
  await QDocumentOcr.updateDocumentOcrCompletedWithResults(
    Number(job.id),
    pageCount,
    text,
    JSON.stringify(kv),
    queryResults ? JSON.stringify(queryResults) : null,
    JSON.stringify({ blocks })
  );
  
  console.log(`[Textract Polling] ✅ Job ${job.job_id} completed for document ${job.application_document_id}`);
}

/**
 * Update document_ocr record with failed status
 */
async function updateJobFailed(job: ProcessingJob, errorMessage: string): Promise<void> {
  await QDocumentOcr.updateDocumentOcrJobFailed(Number(job.id), errorMessage);
  
  console.log(`[Textract Polling] ❌ Job ${job.job_id} failed for document ${job.application_document_id}: ${errorMessage}`);

  await bounceOnBankStatementOcrFailure(job, errorMessage);
}

/**
 * OCR FAILED on a personal-loan or overdraft bank statement is a bounce-class failure —
 * there's no income verification result to classify, so route it as BOUNCE
 * directly. No-ops for any other doc_key/product.
 */
async function bounceOnBankStatementOcrFailure(job: ProcessingJob, errorMessage: string): Promise<void> {
  if (job.doc_key !== 'bank_statement' || !job.application_id) return;

  try {
    const applicationId = Number(job.application_id);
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
      reason: `Bank statement OCR failed: ${errorMessage}`,
    });
    console.log(`[Textract Polling] Bounced application ${applicationId} to PENDING_CORRECTION (bank statement OCR failed)`);
  } catch (err: any) {
    console.error(`[Textract Polling] Failed to bounce application ${job.application_id} on OCR failure:`, err?.message || err);
  }
}

function cleanupS3(job: ProcessingJob): void {
  if (job.s3_bucket && job.s3_key) {
    cleanupProcessedDocument(buildS3Reference(job.s3_bucket, job.s3_key))
      .catch(err => console.warn(`[Textract Polling] S3 cleanup failed for job ${job.job_id}:`, err.message));
  }
}

/**
 * Process a single job
 */
async function processJob(job: ProcessingJob): Promise<void> {
  console.log(`[Textract Polling] Checking job ${job.job_id} (doc ${job.application_document_id}, mode: ${job.textract_mode || 'unknown'})`);
  
  try {
    const result = await checkJobStatus(job);
    
    if (result.status === 'IN_PROGRESS') {
      console.log(`[Textract Polling] Job ${job.job_id} still in progress`);
      return;
    }
    
    if (result.status === 'FAILED') {
      await updateJobFailed(job, result.statusMessage || 'Textract job failed');
      cleanupS3(job);
      return;
    }
    
    // Job succeeded - extract results
    const blocks = result.blocks || [];
    
    // Check if this is a QUERIES mode job
    let queryResults: QueryResultsV2 | undefined;
    if (job.queries) {
      try {
        // Extract query answers from blocks
        queryResults = extractQueryAnswers(blocks);
        console.log(`[Textract Polling] Extracted ${Object.keys(queryResults!).length} query results`);
      } catch (err) {
        console.warn(`[Textract Polling] Failed to extract query results:`, err);
      }
    }
    
    await updateJobCompleted(job, blocks, queryResults);
    cleanupS3(job);

    // For QUERIES mode, trigger downstream processing (confidence review,
    // income/invoice verification). All modes now complete via this poller.
    if (job.textract_mode?.toUpperCase() === 'QUERIES' && queryResults) {
      await finalizeQueriesOcrResult({
        applicationDocumentId: Number(job.application_document_id),
        applicationId: Number(job.application_id),
        docKey: job.doc_key || '',
        ocrRecordId: Number(job.id),
        queryResults,
        blocks,
      });
    }

  } catch (error: any) {
    console.error(`[Textract Polling] Error processing job ${job.job_id}:`, error.message);
    
    // Check if this is a job that no longer exists (expired after 7 days)
    if (error.name === 'InvalidJobIdException' || error.message?.includes('Invalid job')) {
      await updateJobFailed(job, 'Job expired or invalid');
      cleanupS3(job);
    }
    // For other errors, leave as PROCESSING to retry next poll
  }
}

/**
 * Main polling loop
 */
async function runPollingCycle(): Promise<void> {
  try {
    // Check if OCR is enabled
    const ocrEnabled = await isOcrEnabled();
    if (!ocrEnabled) {
      console.log('[Textract Polling] OCR disabled - skipping polling cycle');
      return;
    }
    
    const jobs = await getProcessingJobs();
    
    if (jobs.length === 0) {
      return;
    }
    
    console.log(`[Textract Polling] Found ${jobs.length} jobs in PROCESSING status`);

    // Process jobs in concurrent batches to handle burst backlogs (e.g. 100+ submissions).
    // Batch size is configurable via AWS_TEXTRACT_POLL_CONCURRENCY (default 5).
    // Keeps within AWS GetDocumentAnalysis TPS quota while still being much faster
    // than purely sequential processing.
    const concurrency = await getAwsConfig('AWS_TEXTRACT_POLL_CONCURRENCY', DEFAULT_POLL_CONCURRENCY);
    for (let i = 0; i < jobs.length; i += concurrency) {
      const batch = jobs.slice(i, i + concurrency);
      await Promise.all(batch.map(job => processJob(job)));
      // Small inter-batch delay to avoid bursting the AWS Get TPS quota
      if (i + concurrency < jobs.length) {
        await new Promise(r => setTimeout(r, 500));
      }
    }
    
  } catch (error: any) {
    console.error('[Textract Polling] Error in polling cycle:', error.message);
  }
}

/**
 * Start the polling worker
 */
async function startWorker(): Promise<void> {
  console.log('[Textract Polling] Worker starting...');

  await initializeDatabase();

  // Read poll interval from DB config at startup (requires restart to change).
  const pollIntervalMs = await getAwsConfig('AWS_TEXTRACT_POLL_INTERVAL_MS_WORKER', DEFAULT_POLL_INTERVAL_MS);
  const maxAgeHours = await getAwsConfig('AWS_TEXTRACT_MAX_JOB_AGE_HOURS', DEFAULT_MAX_JOB_AGE_HOURS);
  const concurrency = await getAwsConfig('AWS_TEXTRACT_POLL_CONCURRENCY', DEFAULT_POLL_CONCURRENCY);
  console.log(`[Textract Polling] Poll interval: ${pollIntervalMs}ms, max job age: ${maxAgeHours}h, concurrency: ${concurrency}`);

  // Run initial poll immediately
  await runPollingCycle();

  // Set up interval for subsequent polls
  setInterval(async () => {
    await runPollingCycle();
  }, pollIntervalMs);

  console.log('[Textract Polling] Worker started and polling for jobs');
}

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('[Textract Polling] SIGTERM received, shutting down...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('[Textract Polling] SIGINT received, shutting down...');
  process.exit(0);
});

// Start the worker
startWorker().catch((error) => {
  console.error('[Textract Polling] Failed to start worker:', error);
  process.exit(1);
});

