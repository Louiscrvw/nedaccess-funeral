/**
 * OCR Worker (Bull Queue)
 * 
 * Processes OCR jobs from Redis queue with rate limiting for AWS Textract.
 * Replaces the old database polling approach.
 */

import { getOcrQueue, isOcrQueueAvailable } from '../config/queue';
import { processOcrJob, onOcrJobCompleted, onOcrJobFailed } from '../services/ocrJobProcessor';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';

// Initialize database connection
async function initializeDatabase() {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    console.log('[OCR Worker] Database connection initialized');
  }
}

// Initialize queue
const ocrQueue = getOcrQueue();

if (ocrQueue && isOcrQueueAvailable()) {
  // Start processing jobs with concurrency limit
  ocrQueue.process(env.OCR_QUEUE_CONCURRENCY, async (job) => {
    await initializeDatabase();
    return await processOcrJob(job);
  });

  // Event handlers
  ocrQueue.on('completed', (job, result) => {
    onOcrJobCompleted(job, result);
  });

  ocrQueue.on('failed', async (job, err) => {
    if (job) {
      if (job.attemptsMade < job.opts.attempts!) {
        const nextDelay = 5000 * Math.pow(2, job.attemptsMade);
        console.log('[OCR Worker] Job ' + job.id + ' will retry in ' + nextDelay + 'ms (attempt ' + (job.attemptsMade + 1) + '/' + job.opts.attempts + ')');
    } else {
        console.log('[OCR Worker] Job ' + job.id + ' exhausted all retry attempts');
        await onOcrJobFailed(job, err);
      }
    }
  });

  ocrQueue.on('stalled', (job) => {
    console.warn('[OCR Worker] Job ' + job.id + ' has stalled (doc ' + job.data.applicationDocumentId + ')');
  });

  ocrQueue.on('error', (error) => {
    console.error('[OCR Worker] Queue error:', error);
  });

  ocrQueue.on('waiting', (jobId) => {
    console.log('[OCR Worker] Job ' + jobId + ' is waiting in queue');
  });

  ocrQueue.on('active', (job) => {
    console.log('[OCR Worker] Job ' + job.id + ' started processing (doc ' + job.data.applicationDocumentId + ', attempt ' + (job.attemptsMade + 1) + ')');
  });

  // Graceful shutdown
  process.on('SIGTERM', async () => {
    console.log('[OCR Worker] SIGTERM received, closing queue...');
    await ocrQueue.close();
    process.exit(0);
  });

  process.on('SIGINT', async () => {
    console.log('[OCR Worker] SIGINT received, closing queue...');
    await ocrQueue.close();
    process.exit(0);
  });

  console.log('[OCR Worker] Started and listening for jobs');
  console.log('[OCR Worker] Concurrency: ' + env.OCR_QUEUE_CONCURRENCY);
  console.log('[OCR Worker] Rate limit: ' + env.OCR_RATE_LIMIT_MAX + ' job per ' + env.OCR_RATE_LIMIT_DURATION + 'ms');
  console.log('[OCR Worker] Retry policy: 3 attempts with exponential backoff');
  console.log('[OCR Worker] Press Ctrl+C to gracefully shutdown');
} else {
  console.warn('[OCR Worker] Redis not available, worker disabled');
  console.warn('[OCR Worker] OCR will process via setImmediate fallback in API server');
  console.warn('[OCR Worker] To enable queue processing, configure REDIS_URL and ensure Redis is running');
}
