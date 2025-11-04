import { getKycQueue, isKycQueueAvailable } from '../config/queue';
import { processKycJob, onJobCompleted, onJobFailed } from '../services/kycJobProcessor';
import { AppDataSource } from '../config/typeorm.ops';

/**
 * KYC Worker
 * 
 * Processes queued KYC verification jobs with automatic retry on system failures
 */

// Initialize database connection
async function initializeDatabase() {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    console.log('[KYC Worker] Database connection initialized');
  }
}

// Initialize queue
const kycQueue = getKycQueue();

if (kycQueue && isKycQueueAvailable()) {
  // Start processing jobs
  kycQueue.process(async (job) => {
    await initializeDatabase();
    return await processKycJob(job);
  });

  // Event handlers
  kycQueue.on('completed', (job, result) => {
    onJobCompleted(job, result);
  });

  kycQueue.on('failed', async (job, err) => {
    if (job) {
      // Calculate next retry delay (exponential backoff: 5s, 15s, 45s)
      if (job.attemptsMade < job.opts.attempts!) {
        const nextDelay = 5000 * Math.pow(3, job.attemptsMade);
        console.log(`[KYC Worker] Job ${job.id} will retry in ${nextDelay}ms (attempt ${job.attemptsMade + 1}/${job.opts.attempts})`);
      } else {
        console.log(`[KYC Worker] Job ${job.id} exhausted all retry attempts`);
        await onJobFailed(job, err);
      }
    }
  });

  kycQueue.on('stalled', (job) => {
    console.warn(`[KYC Worker] Job ${job.id} has stalled (session ${job.data.kycSessionId})`);
  });

  kycQueue.on('error', (error) => {
    console.error('[KYC Worker] Queue error:', error);
  });

  kycQueue.on('waiting', (jobId) => {
    console.log(`[KYC Worker] Job ${jobId} is waiting in queue`);
  });

  kycQueue.on('active', (job) => {
    console.log(`[KYC Worker] Job ${job.id} started processing (session ${job.data.kycSessionId}, attempt ${job.attemptsMade + 1})`);
  });

  // Graceful shutdown
  process.on('SIGTERM', async () => {
    console.log('[KYC Worker] SIGTERM received, closing queue...');
    await kycQueue.close();
    process.exit(0);
  });

  process.on('SIGINT', async () => {
    console.log('[KYC Worker] SIGINT received, closing queue...');
    await kycQueue.close();
    process.exit(0);
  });

  console.log('[KYC Worker] Started and listening for jobs');
  console.log('[KYC Worker] Retry policy: 3 attempts with exponential backoff (5s, 15s, 45s)');
  console.log('[KYC Worker] Press Ctrl+C to gracefully shutdown');
} else {
  console.warn('[KYC Worker] Redis not available, worker disabled');
  console.warn('[KYC Worker] KYC will process synchronously via API endpoints');
  console.warn('[KYC Worker] To enable async processing, configure REDIS_URL and ensure Redis is running');
}

