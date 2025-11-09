/**
 * Document Security Headers Middleware
 * 
 * Applies security headers to document download responses to prevent
 * XSS, clickjacking, MIME sniffing, and other security vulnerabilities.
 */

import type { Request, Response, NextFunction } from 'express';

/**
 * Apply security headers for document downloads
 * 
 * These headers protect against:
 * - XSS attacks (CSP)
 * - MIME type sniffing (X-Content-Type-Options)
 * - Clickjacking (X-Frame-Options)
 * - File execution exploits (X-Download-Options)
 * - Caching of sensitive documents (Cache-Control)
 */
export function documentSecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  // Content Security Policy - prevent script execution from document content
  res.setHeader('Content-Security-Policy', "default-src 'none'");
  
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Prevent rendering in frames/iframes (clickjacking protection)
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Prevent Internet Explorer from executing downloads
  res.setHeader('X-Download-Options', 'noopen');
  
  // Prevent caching of sensitive documents
  res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  
  // HSTS for HTTPS connections (optional, comment out if not using HTTPS)
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  
  // Remove server identification header
  res.removeHeader('X-Powered-By');
  
  next();
}

/**
 * Apply less restrictive headers for inline document viewing
 * (e.g., PDF viewers need to render content)
 */
export function documentViewSecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  // More permissive CSP for viewing (allows same-origin for PDF viewers)
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'none'; object-src 'self'");
  
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Allow same-origin framing for PDF viewers
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  
  // Prevent Internet Explorer from executing downloads
  res.setHeader('X-Download-Options', 'noopen');
  
  // Private caching allowed for better UX
  res.setHeader('Cache-Control', 'private, max-age=300'); // 5 minutes
  
  // HSTS for HTTPS connections
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  
  // Remove server identification header
  res.removeHeader('X-Powered-By');
  
  next();
}

/**
 * Apply appropriate security headers based on disposition
 */
export function adaptiveDocumentSecurityHeaders(disposition: 'inline' | 'attachment') {
  return disposition === 'inline' ? documentViewSecurityHeaders : documentSecurityHeaders;
}

