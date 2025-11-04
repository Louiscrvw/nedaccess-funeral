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

