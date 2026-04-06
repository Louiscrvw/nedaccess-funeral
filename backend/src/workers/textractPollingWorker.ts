/**
 * Textract Polling Worker
 * 
 * Background worker that polls for completion of async Textract jobs.
 * Checks document_ocr table for records with status='PROCESSING' and job_id,
 * then fetches results from AWS and updates the database.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { GetDocumentAnalysisCommand, GetDocumentTextDetectionCommand } from '@aws-sdk/client-textract';
import { getTextract } from '../config/aws';
import { extractQueryAnswers } from '../services/textractQueries';
import { isOcrEnabled } from '../services/featureFlags';
import { cleanupProcessedDocument, buildS3Reference } from '../services/s3Lifecycle';

// Polling interval in milliseconds (30 seconds)
const POLL_INTERVAL_MS = 30000;

// Maximum age of PROCESSING jobs to check (24 hours)
const MAX_JOB_AGE_HOURS = 24;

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
  const result = await AppDataSource.query(`
    SELECT id, application_document_id, job_id, textract_mode, queries, created_at, doc_key, application_id, s3_bucket, s3_key
    FROM document_ocr
    WHERE status = 'PROCESSING'
      AND job_id IS NOT NULL
      AND created_at > DATEADD(hour, -@0, GETUTCDATE())
    ORDER BY created_at ASC
  `, [MAX_JOB_AGE_HOURS]);
  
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
  queryResults?: Record<string, { text: string; confidence?: number }>
): Promise<void> {
  const text = extractText(blocks);
  const kv = extractKeyValuePairs(blocks);
  const pageCount = new Set(blocks.filter(b => b.Page).map(b => b.Page)).size || 1;
  
  await AppDataSource.query(`
    UPDATE document_ocr
    SET status = 'COMPLETED',
        page_count = @0,
        text = @1,
        kv_pairs = @2,
        query_results = @3,
        features = @4,
        processed_at = GETUTCDATE(),
        updated_at = GETUTCDATE()
    WHERE id = @5
  `, [
    pageCount,
    text,
    JSON.stringify(kv),
    queryResults ? JSON.stringify(queryResults) : null,
    JSON.stringify({ blocks }), // Store raw blocks in features
    job.id
  ]);
  
  console.log(`[Textract Polling] ✅ Job ${job.job_id} completed for document ${job.application_document_id}`);
}

/**
 * Update document_ocr record with failed status
 */
async function updateJobFailed(job: ProcessingJob, errorMessage: string): Promise<void> {
  await AppDataSource.query(`
    UPDATE document_ocr
    SET status = 'FAILED',
        error_message = @0,
        processed_at = GETUTCDATE(),
        updated_at = GETUTCDATE()
    WHERE id = @1
  `, [errorMessage, job.id]);
  
  console.log(`[Textract Polling] ❌ Job ${job.job_id} failed for document ${job.application_document_id}: ${errorMessage}`);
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
    let queryResults: Record<string, { text: string; confidence?: number }> | undefined;
    if (job.queries) {
      try {
        // Extract query answers from blocks
        queryResults = extractQueryAnswers(blocks);
        console.log(`[Textract Polling] Extracted ${Object.keys(queryResults).length} query results`);
      } catch (err) {
        console.warn(`[Textract Polling] Failed to extract query results:`, err);
      }
    }
    
    await updateJobCompleted(job, blocks, queryResults);
    cleanupS3(job);
    
    // Note: Income verification is triggered by the synchronous OCR path in documentOcrService.ts
    // The polling worker only handles jobs that didn't complete within the sync timeout.
    // We don't trigger income verification here to avoid duplicates - the deduplication check
    // in incomeVerification.ts handles edge cases where both paths might run.
    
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
    
    for (const job of jobs) {
      await processJob(job);
      
      // Small delay between jobs to avoid rate limiting
      await new Promise(r => setTimeout(r, 500));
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
  console.log(`[Textract Polling] Poll interval: ${POLL_INTERVAL_MS}ms`);
  console.log(`[Textract Polling] Max job age: ${MAX_JOB_AGE_HOURS} hours`);
  
  await initializeDatabase();
  
  // Run initial poll immediately
  await runPollingCycle();
  
  // Set up interval for subsequent polls
  setInterval(async () => {
    await runPollingCycle();
  }, POLL_INTERVAL_MS);
  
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

