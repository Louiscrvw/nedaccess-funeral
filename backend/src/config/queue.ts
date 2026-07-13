import Bull from 'bull';
import { env } from './env';

/**
 * Initialize Redis connection for Bull queue
 */
export const redisConfig = {
  redis: env.REDIS_URL,
};

let kycQueueInstance: Bull.Queue | null = null;
let queueInitialized = false;
let queueInitError: Error | null = null;

let sftpExportQueueInstance: Bull.Queue | null = null;
let sftpQueueInitialized = false;
let sftpQueueInitError: Error | null = null;

/**
 * Get or create KYC Processing Queue
 * Returns null if Redis is not available
 */
export function getKycQueue(): Bull.Queue | null {
  if (queueInitialized) {
    return kycQueueInstance;
  }

  try {
    if (!env.REDIS_URL) {
      console.warn('[KYC Queue] REDIS_URL not configured, KYC async processing disabled');
      queueInitialized = true;
      return null;
    }

    kycQueueInstance = new Bull('kyc-processing', {
      redis: env.REDIS_URL,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: env.KYC_RETRY_DELAY_BASE,
        },
        timeout: env.KYC_JOB_TIMEOUT,
        removeOnComplete: true,
        removeOnFail: false, // Keep failed jobs for debugging
      }
    });

    // Log queue events
    kycQueueInstance.on('error', (error: any) => {
      // Only log ECONNREFUSED once, then mark as failed
      if (error.code === 'ECONNREFUSED') {
        if (!queueInitError) {
          console.warn('[KYC Queue] Redis connection failed, async processing disabled');
          queueInitError = error;
          queueInitialized = true;
        }
        // Silently suppress subsequent connection errors
      } else {
        console.error('[KYC Queue] Error:', error.message || error);
      }
    });

    kycQueueInstance.on('ready', () => {
      console.log('[KYC Queue] Connected to Redis successfully');
      queueInitialized = true;
      queueInitError = null;
    });

    kycQueueInstance.on('waiting', (jobId) => {
      console.log(`[KYC Queue] Job ${jobId} is waiting`);
    });

    kycQueueInstance.on('active', (job) => {
      console.log(`[KYC Queue] Job ${job.id} started processing`);
    });

    console.log('[KYC Queue] Initializing connection to Redis...');
    
    // Don't mark as initialized yet - wait for 'ready' event
    return kycQueueInstance;

  } catch (error) {
    console.error('[KYC Queue] Failed to initialize:', error);
    queueInitError = error as Error;
    queueInitialized = true;
    return null;
  }
}

/**
 * Check if KYC queue is available
 */
export function isKycQueueAvailable(): boolean {
  return kycQueueInstance !== null && queueInitError === null;
}

/**
 * Legacy export for backward compatibility
 * Note: This will be null until getKycQueue() is called
 */
export let kycQueue: Bull.Queue | null = null;

// No lazy initialization - queue is created only when explicitly needed
// This prevents connection spam when Redis is unavailable

/**
 * Get or create SFTP Export Queue
 * Returns null if Redis is not available
 */
export function getSftpExportQueue(): Bull.Queue | null {
  if (sftpQueueInitialized) {
    return sftpExportQueueInstance;
  }

  try {
    if (!env.REDIS_URL) {
      console.warn('[SFTP Export Queue] REDIS_URL not configured, SFTP async export disabled');
      sftpQueueInitialized = true;
      return null;
    }

    sftpExportQueueInstance = new Bull('sftp-export', {
      redis: env.REDIS_URL,
      defaultJobOptions: {
        attempts: 1, // Retries handled by export service
        timeout: 300000, // 5 minutes
        removeOnComplete: true,
        removeOnFail: false, // Keep failed jobs for debugging
      }
    });

    // Log queue events
    sftpExportQueueInstance.on('error', (error: any) => {
      if (error.code === 'ECONNREFUSED') {
        if (!sftpQueueInitError) {
          console.warn('[SFTP Export Queue] Redis connection failed, async export disabled');
          sftpQueueInitError = error;
          sftpQueueInitialized = true;
        }
      } else {
        console.error('[SFTP Export Queue] Error:', error.message || error);
      }
    });

    sftpExportQueueInstance.on('ready', () => {
      console.log('[SFTP Export Queue] Connected to Redis successfully');
      sftpQueueInitialized = true;
      sftpQueueInitError = null;
    });

    sftpExportQueueInstance.on('waiting', (jobId) => {
      console.log(`[SFTP Export Queue] Job ${jobId} is waiting`);
    });

    sftpExportQueueInstance.on('active', (job) => {
      console.log(`[SFTP Export Queue] Job ${job.id} started processing`);
    });

    console.log('[SFTP Export Queue] Initializing connection to Redis...');
    
    return sftpExportQueueInstance;

  } catch (error) {
    console.error('[SFTP Export Queue] Failed to initialize:', error);
    sftpQueueInitError = error as Error;
    sftpQueueInitialized = true;
    return null;
  }
}

/**
 * Check if SFTP export queue is available
 */
export function isSftpExportQueueAvailable(): boolean {
  return sftpExportQueueInstance !== null && sftpQueueInitError === null;
}

let ocrQueueInstance: Bull.Queue | null = null;
let ocrQueueInitialized = false;
let ocrQueueInitError: Error | null = null;

/**
 * Get or create OCR Processing Queue
 * Returns null if Redis is not available
 * 
 * Features:
 * - Rate limiting to respect AWS Textract 1 TPS limit
 * - Priority support (bank_statement/payslip processed first)
 * - Exponential backoff retry
 */
export function getOcrQueue(): Bull.Queue | null {
  if (ocrQueueInitialized) {
    return ocrQueueInstance;
  }

  try {
    if (!env.REDIS_URL) {
      console.warn('[OCR Queue] REDIS_URL not configured, OCR async processing disabled');
      ocrQueueInitialized = true;
      return null;
    }

    ocrQueueInstance = new Bull('ocr-processing', {
      redis: env.REDIS_URL,
      limiter: {
        max: env.OCR_RATE_LIMIT_MAX,
        duration: env.OCR_RATE_LIMIT_DURATION,
      },
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000, // 5 seconds base delay
        },
        timeout: env.OCR_JOB_TIMEOUT,
        removeOnComplete: 100, // Keep last 100 completed jobs
        removeOnFail: 500, // Keep last 500 failed jobs for debugging
      }
    });

    // Log queue events
    ocrQueueInstance.on('error', (error: any) => {
      if (error.code === 'ECONNREFUSED') {
        if (!ocrQueueInitError) {
          console.warn('[OCR Queue] Redis connection failed, async processing disabled');
          ocrQueueInitError = error;
          ocrQueueInitialized = true;
        }
      } else {
        console.error('[OCR Queue] Error:', error.message || error);
      }
    });

    ocrQueueInstance.on('ready', () => {
      console.log('[OCR Queue] Connected to Redis successfully');
      ocrQueueInitialized = true;
      ocrQueueInitError = null;
    });

    ocrQueueInstance.on('waiting', (jobId) => {
      console.log(`[OCR Queue] Job ${jobId} is waiting`);
    });

    ocrQueueInstance.on('active', (job) => {
      console.log(`[OCR Queue] Job ${job.id} started processing`);
    });

    console.log('[OCR Queue] Initializing connection to Redis...');
    
    return ocrQueueInstance;

  } catch (error) {
    console.error('[OCR Queue] Failed to initialize:', error);
    ocrQueueInitError = error as Error;
    ocrQueueInitialized = true;
    return null;
  }
}

/**
 * Check if OCR queue is available
 */
export function isOcrQueueAvailable(): boolean {
  return ocrQueueInstance !== null && ocrQueueInitError === null;
}

let creditCheckQueueInstance: Bull.Queue | null = null;
let creditCheckQueueInitialized = false;
let creditCheckQueueInitError: Error | null = null;

/**
 * Get or create Credit Check Queue.
 * Returns null if Redis is not available. Unlike the other queues, callers
 * must NOT fall back to synchronous/setImmediate processing when this
 * returns null — bureau calls are paid and compliance-sensitive
 * (docs/credit info/03-queue-and-idempotency.md).
 */
export function getCreditCheckQueue(): Bull.Queue | null {
  if (creditCheckQueueInitialized) {
    return creditCheckQueueInstance;
  }

  try {
    if (!env.REDIS_URL) {
      console.warn('[Credit Check Queue] REDIS_URL not configured, credit-check async processing disabled');
      creditCheckQueueInitialized = true;
      return null;
    }

    creditCheckQueueInstance = new Bull('credit-check-processing', {
      redis: env.REDIS_URL,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: env.CREDIT_CHECK_RETRY_DELAY_BASE,
        },
        timeout: env.CREDIT_CHECK_JOB_TIMEOUT,
        removeOnComplete: true,
        removeOnFail: false, // Keep failed jobs for debugging
      }
    });

    creditCheckQueueInstance.on('error', (error: any) => {
      if (error.code === 'ECONNREFUSED') {
        if (!creditCheckQueueInitError) {
          console.warn('[Credit Check Queue] Redis connection failed, async processing disabled');
          creditCheckQueueInitError = error;
          creditCheckQueueInitialized = true;
        }
      } else {
        console.error('[Credit Check Queue] Error:', error.message || error);
      }
    });

    creditCheckQueueInstance.on('ready', () => {
      console.log('[Credit Check Queue] Connected to Redis successfully');
      creditCheckQueueInitialized = true;
      creditCheckQueueInitError = null;
    });

    creditCheckQueueInstance.on('waiting', (jobId) => {
      console.log(`[Credit Check Queue] Job ${jobId} is waiting`);
    });

    creditCheckQueueInstance.on('active', (job) => {
      console.log(`[Credit Check Queue] Job ${job.id} started processing`);
    });

    console.log('[Credit Check Queue] Initializing connection to Redis...');

    return creditCheckQueueInstance;

  } catch (error) {
    console.error('[Credit Check Queue] Failed to initialize:', error);
    creditCheckQueueInitError = error as Error;
    creditCheckQueueInitialized = true;
    return null;
  }
}

/**
 * Check if credit-check queue is available
 */
export function isCreditCheckQueueAvailable(): boolean {
  return creditCheckQueueInstance !== null && creditCheckQueueInitError === null;
}

