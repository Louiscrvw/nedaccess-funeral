import csrf from 'csurf';
import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env';
import { logger } from '../utils/logger';

/**
 * CSRF Protection Middleware
 * Protects against Cross-Site Request Forgery attacks
 * 
 * Exempts:
 * - API key authenticated requests (third-party integrations)
 * - Public endpoints (auth, certificate verification)
 * - GET/HEAD/OPTIONS requests (read-only)
 */

// Create CSRF protection middleware with cookie-based tokens
// NOTE: httpOnly MUST be false so frontend JavaScript can read the token
// The CSRF token is not sensitive - it's a per-session random value that
// must be sent back in the X-CSRF-Token header to prove the request is legitimate
export const csrfProtection = csrf({
  cookie: {
    key: 'XSRF-TOKEN', // Use standard Angular/Axios cookie name
    httpOnly: false, // MUST be false - frontend needs to read this cookie
    secure: env.CSRF_COOKIE_SECURE, // Set to true for HTTPS/production via CSRF_COOKIE_SECURE env var
    sameSite: 'lax', // Changed from 'strict' to allow cross-origin requests with credentials
    path: '/',
  },
});

/**
 * Selective CSRF Protection
 * Only applies CSRF protection to state-changing operations
 * 
 * Strategy:
 * - JWT-authenticated endpoints are exempt (already protected by token)
 * - API key authenticated endpoints are exempt (stateless integrations)
 * - Public endpoints requiring CSRF: login, register (to prevent automated abuse)
 */
export function conditionalCsrfProtection(req: Request, res: Response, next: NextFunction) {
  // Exempt API key authenticated requests (integration endpoints)
  const hasApiKey = req.headers['x-api-key'] || 
    (req.headers['authorization'] && 
     (req.headers['authorization'] as string).startsWith('ApiKey'));
  
  if (hasApiKey) {
    return next();
  }

  // Exempt JWT-authenticated requests (Bearer token in Authorization header OR accessToken cookie)
  // These are already protected by token-based authentication
  const hasJwtToken = req.headers['authorization'] && 
    (req.headers['authorization'] as string).startsWith('Bearer ');
  
  const hasJwtCookie = req.cookies?.accessToken;
  // Mobile KYC handoff sessions authenticate via a scoped cookie (no accessToken)
  const hasMobileKycCookie = req.cookies?.mobile_kyc_access;
  
  if (hasJwtToken || hasJwtCookie || hasMobileKycCookie) {
    return next();
  }

  // Exempt public endpoints that don't require CSRF
  const publicPaths = [
    '/auth/login',          // Allow login without CSRF (user doesn't have JWT yet)
    '/auth/register',       // Allow registration without CSRF
    '/auth/refresh',        // Allow refresh without CSRF (uses httpOnly refreshToken cookie)
    '/auth/logout',         // Allow logout without CSRF (protected by JWT auth, cookies may be cleared)
    '/auth/verify-email',
    '/auth/resend-verification',
    '/auth/password/reset/',
    '/auth/otp/verify',     // Allow OTP verification without CSRF (user not fully authenticated)
    '/auth/otp/resend',     // Allow OTP resend without CSRF (user not fully authenticated)
    '/profile/verify-email-change', // Allow email change verification without CSRF (uses token-based verification)
    '/cert/',
    '/healthz',
    '/readyz',
    // Mobile KYC handoff: authenticate is called on a fresh mobile session with no cookies.
    // Security is provided by the 64-byte random token + 4-digit PIN — not by CSRF tokens.
    '/kyc/mobile-handoff/authenticate',
    // Keycloak SSO callback: browser calls this before having a session cookie.
    // Security is provided by the 128-bit single-use UUID code with a 60-second TTL.
    '/auth/keycloak-callback',
  ];

  const isPublicPath = publicPaths.some(path => req.path.startsWith(path));
  if (isPublicPath) {
    return next();
  }

  // Exempt read-only methods (GET, HEAD, OPTIONS)
  // Note: /auth/csrf-token is handled directly in app.ts with csrfProtection middleware
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  // Apply CSRF protection for any remaining state-changing operations
  // In practice, this should rarely be hit since JWT-authenticated and public paths are exempt
  return csrfProtection(req as any, res as any, next);
}

/**
 * Error handler for CSRF token validation failures
 */
export function csrfErrorHandler(err: any, req: Request, res: Response, next: NextFunction) {
  if (err.code === 'EBADCSRFTOKEN') {
    logger.warn('CSRF token validation failed', {
      requestId: req.id,
      ip: req.ip,
      path: req.path,
      method: req.method,
      userId: (req as any).user?.id,
    });
    return res.status(403).json({
      error: 'csrf_token_invalid',
      message: 'Invalid or missing CSRF token. Please refresh and try again.',
    });
  }
  next(err);
}

