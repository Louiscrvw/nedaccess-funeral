import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';

/**
 * Correlation ID Middleware
 * Adds a unique correlation ID to each request for tracking across services
 * 
 * The correlation ID is:
 * - Generated if not present in headers
 * - Added to response headers
 * - Attached to request object for logging
 * - Can be used for distributed tracing
 */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      id?: string; // Correlation ID
    }
  }
}

const CORRELATION_HEADER = 'x-correlation-id';

/**
 * Generate a unique correlation ID
 * Uses crypto.randomUUID() if available (Node 15.6+), otherwise falls back to random bytes
 */
function generateCorrelationId(): string {
  // Try crypto.randomUUID() first (Node 15.6+)
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  
  // Fallback for older Node versions
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Correlation ID Middleware
 * Extracts or generates correlation ID from request headers
 */
export function correlationIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Check for existing correlation ID in headers
  const existingId = req.headers[CORRELATION_HEADER] as string | undefined;
  
  // Generate new correlation ID if not present
  const correlationId = existingId || generateCorrelationId();
  
  // Attach to request object for use in route handlers and logging
  req.id = correlationId;
  
  // Add to response headers so clients can track requests
  res.setHeader(CORRELATION_HEADER, correlationId);
  
  // Add to response headers for X-Ray/CloudWatch tracing (if using AWS)
  res.setHeader('X-Request-ID', correlationId);
  
  next();
}

/**
 * Get correlation ID from request
 * Helper function for services that need correlation ID
 */
export function getCorrelationId(req: Request): string | undefined {
  return req.id;
}

