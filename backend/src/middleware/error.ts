import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { handleZodError, handleAppError, sendErrorResponse } from '../utils/errorResponse';

/**
 * Enhanced error handler middleware
 * Prevents information disclosure while providing useful error responses
 */
export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const isProduction = env.NODE_ENV === 'production';
  const requestId = (req as any).id || 'unknown';
  const method = req.method;
  const path = req.path;
  const userId = (req as any).user?.id || 'anonymous';
  
  // Log error with context (always log full details server-side)
  const errorContext = {
    requestId,
    method,
    path,
    userId,
    timestamp: new Date().toISOString(),
    error: err instanceof Error ? {
      name: err.name,
      message: err.message,
      stack: err.stack,
      // Include additional properties if they exist
      ...(err as any).code && { code: (err as any).code },
      ...(err as any).status && { status: (err as any).status },
    } : err,
  };
  
  // eslint-disable-next-line no-console
  console.error('[ERROR_HANDLER]', JSON.stringify(errorContext, null, 2));
  
  // Handle Zod validation errors
  if (err instanceof ZodError) {
    return handleZodError(res, err);
  }
  
  // Handle errors with status codes (from routes)
  if (err instanceof Error && 'status' in err) {
    return handleAppError(res, err as Error & { status: number; code?: string });
  }
  
  // Handle database errors
  if (err && typeof err === 'object' && 'code' in err) {
    const dbError = err as { code: string; message: string };
    
    // Common database error codes
    switch (dbError.code) {
      case 'ETIMEDOUT':
      case 'ECONNREFUSED':
        return sendErrorResponse(
          res,
          'database_unavailable',
          'Database connection failed. Please try again later.',
          undefined,
          503
        );
      case '23505': // PostgreSQL unique violation (may not apply to MSSQL but keeping for safety)
        return sendErrorResponse(
          res,
          'duplicate_entry',
          'A record with this information already exists.',
          undefined,
          409
        );
      default:
        // Log database error but don't expose details
        return sendErrorResponse(
          res,
          'database_error',
          'A database error occurred. Please try again later.',
          isProduction ? undefined : { code: dbError.code },
          500
        );
    }
  }
  
  // Handle HTTP errors (axios, fetch, etc.)
  if (err && typeof err === 'object' && 'response' in err) {
    const httpError = err as { response?: { status?: number; data?: unknown } };
    const status = httpError.response?.status || 500;
    
    return sendErrorResponse(
      res,
      'external_service_error',
      'An external service error occurred. Please try again later.',
      isProduction ? undefined : httpError.response?.data,
      status >= 500 ? 502 : status
    );
  }
  
  // Generic error handler - never expose stack traces or internal details
  return sendErrorResponse(
    res,
    'internal_error',
    'An unexpected error occurred. Please try again later.',
    undefined,
    500
  );
};


