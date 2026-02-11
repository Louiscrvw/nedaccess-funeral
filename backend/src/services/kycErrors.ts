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
  
  // Business error codes from kyc.ts - DO NOT RETRY
  // These are validation failures and business rule violations
  const businessErrorCodes = [
    'validation_failed',           // Identity data mismatch (e.g., DOB doesn't match ID)
    'document_validation_failed',  // Document quality/validation failed
    'id_already_linked',           // Duplicate identity - ID already associated with another user
    'face_comparison_failed',      // Face doesn't match (if thrown as code)
    'invalid_document_type'        // Wrong document type
  ];
  
  if (error.code && businessErrorCodes.includes(error.code)) {
    return false;
  }
  
  // AWS SDK errors (retriable)
  if (error.name === 'ThrottlingException' || error.$metadata?.httpStatusCode === 429) {
    return true;
  }
  
  if (error.$metadata?.httpStatusCode && error.$metadata.httpStatusCode >= 500) {
    return true;
  }
  
  // Network errors (retriable)
  if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT' || error.code === 'ENOTFOUND') {
    return true;
  }
  
  // Timeout errors (retriable)
  if (error.name === 'TimeoutError' || error.message?.includes('timeout')) {
    return true;
  }
  
  // HTTP 4xx errors are generally business errors (not retriable)
  if (error.status && error.status >= 400 && error.status < 500) {
    return false;
  }
  
  // HTTP 5xx errors are system errors (retriable)
  if (error.status && error.status >= 500) {
    return true;
  }
  
  // Changed: Default to business error (no retry) unless explicitly system error
  // This is safer - if we're unsure, don't spam retries
  return false;
}

