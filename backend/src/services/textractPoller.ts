/**
 * Textract Job Polling Service
 * 
 * Generic polling utility for async Textract operations with exponential backoff
 */

import { env } from '../config/env';
import { retryWithBackoff } from '../utils/awsErrorHandler';

export interface TextractJobStatus {
  jobId: string;
  status: 'IN_PROGRESS' | 'SUCCEEDED' | 'FAILED' | 'PARTIAL_SUCCESS';
  statusMessage?: string;
  blocks?: any[];
  nextToken?: string;
  warnings?: any[];
}

/**
 * Calculate delay for exponential backoff
 */
function getPollingDelay(attempt: number): number {
  const baseDelay = env.AWS_TEXTRACT_POLL_INTERVAL_MS;
  
  // Exponential backoff: 1s, 2s, 4s, 8s, then cap at 10s
  if (attempt < 4) {
    return baseDelay * Math.pow(2, attempt);
  }
  
  return Math.min(baseDelay * 10, 10000);
}

/**
 * Sleep utility
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Poll a Textract job until completion or timeout
 * 
 * @param jobId - Textract job ID
 * @param getStatusFn - Function that fetches job status from AWS
 * @param options - Polling options
 * @returns Job results when complete
 */
export async function pollTextractJob<T extends TextractJobStatus>(
  jobId: string,
  getStatusFn: () => Promise<T>,
  options: {
    maxAttempts?: number;
    onProgress?: (status: T, attempt: number) => void;
  } = {}
): Promise<T> {
  const {
    maxAttempts = env.AWS_TEXTRACT_POLL_MAX_ATTEMPTS,
    onProgress
  } = options;

  console.log(`[Textract Poller] Starting poll for job ${jobId}, max attempts: ${maxAttempts}`);

  let attempt = 0;

  while (attempt < maxAttempts) {
    attempt++;

    try {
      // Fetch job status with retry logic
      const status = await retryWithBackoff(
        async () => getStatusFn(),
        {
          maxAttempts: 2, // Low retries for status checks
          baseDelay: 500,
        }
      );

      // Call progress callback
      if (onProgress) {
        onProgress(status, attempt);
      }

      // Check job status
      if (status.status === 'SUCCEEDED' || status.status === 'PARTIAL_SUCCESS') {
        console.log(`[Textract Poller] Job ${jobId} completed successfully after ${attempt} attempts`);
        return status;
      }

      if (status.status === 'FAILED') {
        const message = status.statusMessage || 'Textract job failed';
        console.error(`[Textract Poller] Job ${jobId} failed: ${message}`);
        throw new Error(`Textract job failed: ${message}`);
      }

      // Job still in progress
      if (attempt >= maxAttempts) {
        throw new Error(`Textract job ${jobId} timed out after ${maxAttempts} attempts`);
      }

      // Calculate delay and wait
      const delay = getPollingDelay(attempt);
      console.log(
        `[Textract Poller] Job ${jobId} still in progress (attempt ${attempt}/${maxAttempts}). ` +
        `Waiting ${delay}ms before next check...`
      );
      
      await sleep(delay);

    } catch (error: any) {
      // If this is a polling timeout or job failure, rethrow
      if (error.message?.includes('timed out') || error.message?.includes('failed')) {
        throw error;
      }

      // For other errors, retry if we have attempts left
      if (attempt >= maxAttempts) {
        console.error(`[Textract Poller] Job ${jobId} polling failed after ${maxAttempts} attempts:`, error);
        throw new Error(`Textract job polling failed: ${error.message}`);
      }

      console.warn(`[Textract Poller] Error checking job ${jobId}, will retry:`, error.message);
      await sleep(getPollingDelay(attempt));
    }
  }

  throw new Error(`Textract job ${jobId} timed out`);
}

/**
 * Poll with pagination support
 * Aggregates all pages of results
 */
export async function pollTextractJobWithPagination<T extends TextractJobStatus>(
  jobId: string,
  getStatusFn: (nextToken?: string) => Promise<T>,
  options: {
    maxAttempts?: number;
    maxPages?: number;
    onProgress?: (status: T, attempt: number) => void;
  } = {}
): Promise<T> {
  const { maxPages = 100 } = options;

  // Poll until job completes
  const firstPage = await pollTextractJob(jobId, () => getStatusFn(), options);

  // If no pagination needed, return immediately
  if (!firstPage.nextToken) {
    return firstPage;
  }

  console.log(`[Textract Poller] Job ${jobId} has multiple pages, fetching all...`);

  // Fetch remaining pages
  let currentToken: string | undefined = firstPage.nextToken;
  let pageCount = 1;
  const allBlocks: any[] = [...(firstPage.blocks || [])];

  while (currentToken && pageCount < maxPages) {
    pageCount++;
    console.log(`[Textract Poller] Fetching page ${pageCount} for job ${jobId}...`);

    const page = await retryWithBackoff(
      async () => getStatusFn(currentToken),
      { maxAttempts: 3 }
    );

    if (page.blocks) {
      allBlocks.push(...page.blocks);
    }

    currentToken = page.nextToken;
  }

  if (currentToken) {
    console.warn(`[Textract Poller] Job ${jobId} has more pages but stopped at ${maxPages}`);
  }

  console.log(`[Textract Poller] Job ${jobId} fetched ${pageCount} pages with ${allBlocks.length} blocks`);

  // Return combined result
  return {
    ...firstPage,
    blocks: allBlocks,
    nextToken: undefined, // Clear since we fetched all pages
  } as T;
}

