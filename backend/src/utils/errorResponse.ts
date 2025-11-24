import { Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';

/**
 * Standardized error response utility
 * Ensures consistent error format across all endpoints
 */

export interface ApiError {
  error: string;
  message?: string;
  details?: unknown;
  code?: string;
  timestamp?: string;
}

/**
 * Determine HTTP status code from error code
 */
function getStatusCodeFromErrorCode(errorCode: string): number {
  // Authentication errors
  if (errorCode.startsWith('unauthorized') || errorCode.startsWith('invalid_credentials')) {
    return 401;
  }
  if (errorCode.startsWith('forbidden')) {
    return 403;
  }
  
  // Client errors
  if (errorCode.startsWith('invalid_') || errorCode.startsWith('validation_')) {
    return 400;
  }
  if (errorCode.startsWith('not_found') || errorCode.startsWith('missing_')) {
    return 404;
  }
  if (errorCode.startsWith('conflict') || errorCode.startsWith('already_')) {
    return 409;
  }
  if (errorCode.startsWith('locked') || errorCode.startsWith('rate_limit')) {
    return 423;
  }
  
  // Server errors
  if (errorCode.startsWith('timeout') || errorCode.startsWith('unavailable')) {
    return 503;
  }
  
  // Default to 500 for unknown errors
  return 500;
}

/**
 * Sanitize error message to prevent information disclosure
 */
function sanitizeErrorMessage(message: string, isProduction: boolean): string {
  if (!isProduction) {
    return message;
  }
  
  // Remove file paths and stack trace indicators
  let sanitized = message
    .replace(/\/[^\s]+/g, '[file path]') // Replace file paths
    .replace(/at\s+[^\n]+/g, '') // Remove stack trace lines
    .replace(/Error:\s*/g, '') // Remove Error: prefix
    .trim();
  
  // If message is empty or too technical, provide generic message
  if (!sanitized || sanitized.length < 10) {
    return 'An error occurred while processing your request';
  }
  
  return sanitized;
}

/**
 * Create standardized error response
 */
export function createErrorResponse(
  errorCode: string,
  message?: string,
  details?: unknown,
  statusCode?: number
): ApiError {
  const isProduction = env.NODE_ENV === 'production';
  const sanitizedMessage = message ? sanitizeErrorMessage(message, isProduction) : undefined;
  
  const result: any = {
    error: errorCode,
    code: errorCode,
    timestamp: new Date().toISOString(),
  };
  if (sanitizedMessage !== undefined && sanitizedMessage !== null) {
    result.message = sanitizedMessage;
  }
  if (!isProduction && details !== undefined) result.details = details;
  return result;
}

/**
 * Send standardized error response
 */
export function sendErrorResponse(
  res: Response,
  errorCode: string,
  message?: string,
  details?: unknown,
  statusCode?: number
): void {
  const response = createErrorResponse(errorCode, message, details, statusCode);
  const httpStatus = statusCode || getStatusCodeFromErrorCode(errorCode);
  
  res.status(httpStatus).json(response);
}

/**
 * Handle Zod validation errors
 */
export function handleZodError(res: Response, error: ZodError): void {
  sendErrorResponse(
    res,
    'invalid_request',
    'Request validation failed',
    error.format(),
    400
  );
}

/**
 * Handle known application errors with status codes
 */
export function handleAppError(
  res: Response,
  error: Error & { status?: number; code?: string }
): void {
  const errorCode = error.code || error.message || 'internal_error';
  const statusCode = error.status || getStatusCodeFromErrorCode(errorCode);
  
  sendErrorResponse(
    res,
    errorCode,
    error.message,
    undefined,
    statusCode
  );
}

