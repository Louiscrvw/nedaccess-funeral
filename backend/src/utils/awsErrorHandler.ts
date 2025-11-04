/**
 * AWS Error Handling Utilities
 * 
 * Centralized error handling and retry logic for AWS SDK operations
 */

export interface AwsError extends Error {
  name: string;
  code?: string;
  statusCode?: number;
  $metadata?: {
    httpStatusCode?: number;
    requestId?: string;
  };
}

/**
 * Check if an AWS error is retryable
 */
export function isRetryableAwsError(error: any): boolean {
  if (!error) return false;

  const retryableErrors = [
    'ThrottlingException',
    'ProvisionedThroughputExceededException',
    'RequestTimeout',
    'ServiceUnavailable',
    'InternalServerError',
    'TooManyRequestsException',
    'RequestLimitExceeded',
    'Throttling',
  ];

  // Check error name
  if (retryableErrors.includes(error.name)) {
    return true;
  }

  // Check error code
  if (error.code && retryableErrors.includes(error.code)) {
    return true;
  }

  // Check HTTP status codes
  const statusCode = error.statusCode || error.$metadata?.httpStatusCode;
  if (statusCode === 429 || statusCode === 500 || statusCode === 502 || statusCode === 503 || statusCode === 504) {
    return true;
  }

  return false;
}

/**
 * Extract user-friendly error message from AWS error
 */
export function getAwsErrorMessage(error: any): string {
  if (!error) return 'Unknown AWS error';

  // Try to extract message from various error formats
  if (error.message) return error.message;
  if (error.Message) return error.Message;
  if (typeof error === 'string') return error;

  // Specific error type messages
  switch (error.name || error.code) {
    case 'ThrottlingException':
      return 'AWS API rate limit exceeded. Please try again later.';
    case 'ProvisionedThroughputExceededException':
      return 'AWS service capacity exceeded. Please try again later.';
    case 'RequestTimeout':
      return 'AWS request timed out. Please try again.';
    case 'ServiceUnavailable':
      return 'AWS service temporarily unavailable. Please try again.';
    case 'AccessDeniedException':
      return 'AWS access denied. Check IAM permissions.';
    case 'InvalidParameterException':
      return 'Invalid parameters provided to AWS service.';
    case 'ResourceNotFoundException':
      return 'AWS resource not found.';
    default:
      return `AWS error: ${error.name || error.code || 'Unknown'}`;
  }
}

/**
 * Calculate exponential backoff delay
 */
function getBackoffDelay(attempt: number, baseDelay: number = 1000): number {
  // Exponential backoff: 1s, 2s, 4s, 8s, capped at 10s
  const delay = Math.min(baseDelay * Math.pow(2, attempt), 10000);
  
  // Add jitter to avoid thundering herd
  const jitter = Math.random() * 0.3 * delay;
  
  return delay + jitter;
}

/**
 * Sleep utility
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Retry a function with exponential backoff
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: {
    maxAttempts?: number;
    baseDelay?: number;
    onRetry?: (attempt: number, error: any) => void;
  } = {}
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelay = 1000,
    onRetry
  } = options;

  let lastError: any;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;

      // Don't retry if error is not retryable
      if (!isRetryableAwsError(error)) {
        throw error;
      }

      // Don't retry on last attempt
      if (attempt === maxAttempts - 1) {
        throw error;
      }

      // Calculate delay and retry
      const delay = getBackoffDelay(attempt, baseDelay);
      
      if (onRetry) {
        onRetry(attempt + 1, error);
      }

      console.log(
        `[AWS Retry] Attempt ${attempt + 1}/${maxAttempts} failed. ` +
        `Retrying in ${Math.round(delay)}ms. Error: ${getAwsErrorMessage(error)}`
      );

      await sleep(delay);
    }
  }

  throw lastError;
}

/**
 * Format AWS error for logging
 */
export function formatAwsError(error: any): Record<string, any> {
  return {
    name: error.name,
    message: error.message || getAwsErrorMessage(error),
    code: error.code,
    statusCode: error.statusCode || error.$metadata?.httpStatusCode,
    requestId: error.$metadata?.requestId,
    retryable: isRetryableAwsError(error),
  };
}

