/**
 * OCR Error Handler
 * Provides centralized error handling for OCR-related operations
 */

export interface OcrErrorResult {
  userMessage: string;
  action: 'retry' | 'skip' | 'contact_support';
  isRetryable: boolean;
  technicalDetails?: string;
}

/**
 * Handle OCR-related errors and provide user-friendly messages
 */
export function handleOcrError(error: any): OcrErrorResult {
  const status = error?.response?.status;
  const message = error?.message || 'Unknown error';
  const errorData = error?.response?.data;

  // Handle specific HTTP status codes
  switch (status) {
    case 404:
      // Document not found - probably not uploaded yet or OCR not started
      return {
        userMessage: 'Document not found or OCR processing has not started yet.',
        action: 'retry',
        isRetryable: true,
        technicalDetails: 'HTTP 404: Document or OCR result not found'
      };

    case 409:
      // Conflict - Session expired or invalid state
      return {
        userMessage: 'Your session has expired or the document is in an invalid state. Please refresh and try again.',
        action: 'skip',
        isRetryable: false,
        technicalDetails: 'HTTP 409: Conflict or session expired'
      };

    case 422:
      // Validation error - Invalid document format or data
      const validationMessage = errorData?.message || errorData?.error || 'Invalid document format';
      return {
        userMessage: `Document validation failed: ${validationMessage}. Please upload a valid document.`,
        action: 'skip',
        isRetryable: false,
        technicalDetails: `HTTP 422: ${validationMessage}`
      };

    case 500:
    case 502:
    case 503:
      // Server errors - Temporary issues
      return {
        userMessage: 'Our servers are experiencing issues. Please try again in a few moments.',
        action: 'retry',
        isRetryable: true,
        technicalDetails: `HTTP ${status}: Server error`
      };

    case 429:
      // Rate limiting
      return {
        userMessage: 'Too many requests. Please wait a moment before trying again.',
        action: 'retry',
        isRetryable: true,
        technicalDetails: 'HTTP 429: Rate limit exceeded'
      };
  }

  // Handle network errors
  if (error.code === 'ECONNABORTED' || message.includes('timeout')) {
    return {
      userMessage: 'The request timed out. OCR processing may take longer than expected.',
      action: 'retry',
      isRetryable: true,
      technicalDetails: 'Network timeout'
    };
  }

  if (error.code === 'ERR_NETWORK' || message.includes('Network Error')) {
    return {
      userMessage: 'Network connection lost. Please check your internet connection and try again.',
      action: 'retry',
      isRetryable: true,
      technicalDetails: 'Network error'
    };
  }

  // Handle AWS-specific errors
  if (message.includes('AWS') || message.includes('Textract')) {
    return {
      userMessage: 'Document processing service is temporarily unavailable. Please try again later.',
      action: 'retry',
      isRetryable: true,
      technicalDetails: `AWS service error: ${message}`
    };
  }

  // Generic error
  return {
    userMessage: 'An unexpected error occurred while processing the document. Please try again or contact support if the issue persists.',
    action: 'contact_support',
    isRetryable: true,
    technicalDetails: message
  };
}

/**
 * Determine if an error is transient and should be retried automatically
 */
export function isTransientError(error: any): boolean {
  const status = error?.response?.status;
  const message = error?.message || '';

  // Network errors
  if (
    error.code === 'ECONNABORTED' ||
    error.code === 'ERR_NETWORK' ||
    message.includes('timeout') ||
    message.includes('Network Error')
  ) {
    return true;
  }

  // Server errors (5xx)
  if (status && status >= 500 && status < 600) {
    return true;
  }

  // Rate limiting
  if (status === 429) {
    return true;
  }

  return false;
}

/**
 * Calculate delay for exponential backoff
 */
export function getRetryDelay(attemptNumber: number, baseDelay: number = 1000): number {
  // Exponential backoff with jitter
  const exponentialDelay = baseDelay * Math.pow(2, attemptNumber);
  const jitter = Math.random() * 1000; // Add random jitter up to 1 second
  return Math.min(exponentialDelay + jitter, 30000); // Max 30 seconds
}

/**
 * Format error message for display
 */
export function formatErrorMessage(error: any): string {
  const result = handleOcrError(error);
  return result.userMessage;
}

