/**
 * AWS Service Error Handler
 * Provides user-friendly error messages and retry logic for AWS service errors
 */

export class AwsServiceError extends Error {
  code: string;
  retryable: boolean;
  service?: 'textract' | 'rekognition' | 's3' | 'sts';
  
  constructor(
    message: string,
    code: string,
    retryable: boolean = false,
    service?: 'textract' | 'rekognition' | 's3' | 'sts'
  ) {
    super(message);
    this.name = 'AwsServiceError';
    this.code = code;
    this.retryable = retryable;
    this.service = service;
  }
}

/**
 * Handle AWS service errors and convert to user-friendly messages
 */
export function handleAwsError(error: any): AwsServiceError {
  // 503 Service Unavailable
  if (error.response?.status === 503) {
    return new AwsServiceError(
      'AWS services are temporarily unavailable. Please try again in a few moments.',
      'SERVICE_UNAVAILABLE',
      true
    );
  }
  
  // 429 Rate Limited
  if (error.response?.status === 429) {
    return new AwsServiceError(
      'Too many requests. Please wait a moment before trying again.',
      'RATE_LIMITED',
      true
    );
  }
  
  // 500 Internal Server Error from AWS
  if (error.response?.status === 500 && error.response?.data?.error?.includes('AWS')) {
    return new AwsServiceError(
      'AWS service encountered an error. Please try again.',
      'AWS_INTERNAL_ERROR',
      true
    );
  }
  
  // OCR timeout
  if (error.message?.includes('OCR timeout') || error.message?.includes('timeout')) {
    return new AwsServiceError(
      'Document analysis is taking longer than expected. Processing will continue in the background.',
      'OCR_TIMEOUT',
      false,
      'textract'
    );
  }
  
  // OCR processing failure
  if (error.message?.includes('OCR') || error.message?.includes('Textract')) {
    return new AwsServiceError(
      'Document analysis failed. Please ensure the document is clear and try again.',
      'OCR_FAILED',
      true,
      'textract'
    );
  }
  
  // Liveness session failure
  if (error.message?.toLowerCase().includes('liveness') || error.code === 'LIVENESS_FAILED') {
    return new AwsServiceError(
      'Face verification failed. Please ensure good lighting and camera access, then try again.',
      'LIVENESS_FAILED',
      true,
      'rekognition'
    );
  }
  
  // Liveness session expired
  if (error.message?.includes('expired') || error.message?.includes('session')) {
    return new AwsServiceError(
      'Session expired. Please start the verification process again.',
      'SESSION_EXPIRED',
      true,
      'rekognition'
    );
  }
  
  // S3 upload/download errors
  if (error.message?.includes('S3') || error.service === 's3') {
    return new AwsServiceError(
      'File storage service error. Please try uploading again.',
      'S3_ERROR',
      true,
      's3'
    );
  }
  
  // STS (authentication) errors
  if (error.message?.includes('STS') || error.message?.includes('credentials')) {
    return new AwsServiceError(
      'Authentication service error. Please refresh the page and try again.',
      'STS_ERROR',
      true,
      'sts'
    );
  }
  
  // Generic AWS error
  if (error.response?.data?.error?.toLowerCase().includes('aws')) {
    return new AwsServiceError(
      'An AWS service error occurred. Please try again.',
      'AWS_ERROR',
      true
    );
  }
  
  // Unknown error
  return new AwsServiceError(
    error.message || 'An unexpected error occurred. Please try again.',
    'UNKNOWN_ERROR',
    false
  );
}

/**
 * Get retry delay based on error type (exponential backoff)
 */
export function getRetryDelay(attempt: number, error: AwsServiceError): number {
  if (!error.retryable) return 0;
  
  // Base delay in milliseconds
  const baseDelay = 1000;
  
  // Exponential backoff: 1s, 2s, 4s, 8s, max 16s
  const delay = Math.min(baseDelay * Math.pow(2, attempt - 1), 16000);
  
  // Add jitter to prevent thundering herd
  const jitter = Math.random() * 500;
  
  return delay + jitter;
}

/**
 * Format error for user display
 */
export function formatErrorForUser(error: AwsServiceError): {
  title: string;
  message: string;
  canRetry: boolean;
  service?: string;
} {
  const serviceNames: Record<string, string> = {
    textract: 'Document Analysis',
    rekognition: 'Face Verification',
    s3: 'File Storage',
    sts: 'Authentication',
  };
  
  return {
    title: error.service 
      ? `${serviceNames[error.service]} Error` 
      : 'Service Error',
    message: error.message,
    canRetry: error.retryable,
    service: error.service,
  };
}

/**
 * Check if error is related to AWS services
 */
export function isAwsError(error: any): boolean {
  return (
    error instanceof AwsServiceError ||
    error.response?.data?.error?.toLowerCase().includes('aws') ||
    error.message?.toLowerCase().includes('aws') ||
    error.service in ['textract', 'rekognition', 's3', 'sts']
  );
}

