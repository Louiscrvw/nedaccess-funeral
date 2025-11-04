/**
 * KYC Error Classes
 * 
 * Distinguishes between system errors (retriable) and business errors (non-retriable)
 */

/**
 * System exceptions - retriable errors
 * These are typically AWS service failures, network issues, or transient errors
 * Examples: AWS service 5xx errors, throttling, timeouts
 */
export class KycSystemException extends Error {
  constructor(message: string, public cause?: Error) {
    super(message);
    this.name = 'KycSystemException';
    
    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, KycSystemException);
    }
    
    // Include cause in stack if available
    if (cause && cause.stack) {
      this.stack = `${this.stack}\nCaused by: ${cause.stack}`;
    }
  }
}

/**
 * Business exceptions - non-retriable errors
 * These are validation failures, business rule violations
 * Examples: face mismatch, document validation failure, duplicate identity
 */
export class KycBusinessException extends Error {
  constructor(message: string, public details?: any) {
    super(message);
    this.name = 'KycBusinessException';
    
    // Maintain proper stack trace
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, KycBusinessException);
    }
  }
}

/**
 * Determine if an error is a system exception (retriable)
 */
export function isSystemError(error: any): boolean {
  // Already classified
  if (error instanceof KycSystemException) return true;
  if (error instanceof KycBusinessException) return false;
  
  // AWS SDK errors
  if (error.name === 'ThrottlingException' || error.$metadata?.httpStatusCode === 429) {
    return true;
  }
  
  if (error.$metadata?.httpStatusCode && error.$metadata.httpStatusCode >= 500) {
    return true;
  }
  
  // Network errors
  if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT' || error.code === 'ENOTFOUND') {
    return true;
  }
  
  // Timeout errors
  if (error.name === 'TimeoutError' || error.message?.includes('timeout')) {
    return true;
  }
  
  // Default: treat unknown errors as system errors for safety
  return true;
}

