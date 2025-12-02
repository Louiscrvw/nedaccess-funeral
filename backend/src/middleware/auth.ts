import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { verifyAccessToken } from '../services/jwt';
import { logger } from '../utils/logger';
import { isTokenRevoked } from '../services/tokenRevocation';

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  // Prefer JWT cookie or Authorization: Bearer
  const bearer = ((req.headers['authorization'] as string) || '').startsWith('Bearer ')
    ? (req.headers['authorization'] as string).slice(7)
    : undefined;
  const token = (req.cookies?.accessToken as string | undefined) || bearer;
  if (token) {
    const claims = verifyAccessToken(token);
    if (claims) {
      // SECURITY: Check if token has been revoked (server-side invalidation)
      try {
        const revoked = await isTokenRevoked(token);
        if (revoked) {
          logger.warn('Attempt to use revoked token', { userId: claims.sub });
          return res.status(401).json({ 
            error: 'token_revoked',
            message: 'This session has been terminated. Please log in again.'
          });
        }
      } catch (err) {
        // Log but don't block - fail open for availability
        logger.error('Error checking token revocation', { error: err });
      }
      
      // Check absolute session age (5 days = 432000 seconds)
      const MAX_SESSION_AGE = 5 * 24 * 60 * 60; // 5 days in seconds
      const now = Math.floor(Date.now() / 1000);
      const sessionAge = now - (claims.sessionCreatedAt || now);
      
      if (sessionAge > MAX_SESSION_AGE) {
        logger.warn('Session expired due to absolute timeout', { userId: claims.sub, sessionAge, maxAge: MAX_SESSION_AGE });
        
        // SECURITY: Clear cookies when session expires
        const cookieOptions: {
          httpOnly: boolean;
          secure: boolean;
          sameSite: 'strict' | 'lax';
          path: string;
          domain?: string;
        } = {
          httpOnly: true,
          secure: env.NODE_ENV === 'production',
          sameSite: 'lax', // Lax allows cookies on top-level navigations while blocking cross-site POSTs
          path: '/',
          ...(env.NODE_ENV === 'production' && env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
        };
        
        res.cookie('accessToken', '', { ...cookieOptions, expires: new Date(0), maxAge: 0 });
        res.cookie('refreshToken', '', { ...cookieOptions, expires: new Date(0), maxAge: 0 });
        res.clearCookie('accessToken', cookieOptions);
        res.clearCookie('refreshToken', cookieOptions);
        
        // SECURITY: Add Clear-Site-Data header to clear browser storage on session expiration
        res.setHeader('Clear-Site-Data', '"cache", "cookies", "storage"');
        
        return res.status(401).json({ 
          error: 'session_expired',
          message: 'Your session has expired. Please log in again.',
          reason: 'absolute_timeout'
        });
      }
      
      req.user = { id: claims.sub, roles: claims.roles || [] };
      
      // Hint to frontend to refresh if token expires soon (< 10 minutes)
      const decoded = jwt.decode(token) as any;
      if (decoded?.exp) {
        const expiresIn = decoded.exp - Math.floor(Date.now() / 1000);
        if (expiresIn < 600 && expiresIn > 0) {
          res.setHeader('X-Token-Expiring-Soon', 'true');
        }
      }
      
      return next();
    }
  }
  
  // Fallback to dev headers - ONLY ALLOWED IN NON-PRODUCTION ENVIRONMENTS
  // CRITICAL SECURITY: Disable in production to prevent authentication bypass
  if (env.NODE_ENV === 'production') {
    // In production, never allow dev headers - this is a security risk
    return res.status(401).json({ error: 'unauthorized' });
  }
  
  const userId = (req.headers['x-user-id'] as string | undefined)?.trim();
  const rolesHeader = (req.headers['x-user-roles'] as string | undefined) || '';
  const roles = rolesHeader
    .split(',')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  if (!userId) return res.status(401).json({ error: 'unauthorized' });
  if (env.AUTH_ALLOW_USER_IDS) {
    const allow = env.AUTH_ALLOW_USER_IDS.split(',').map((s) => s.trim()).filter(Boolean);
    if (!allow.includes(userId)) return res.status(401).json({ error: 'unauthorized' });
  }
  // Normalize legacy roles: map 'applicant' to 'user'
  const normalized = roles.includes('applicant') ? Array.from(new Set([...roles.filter(r => r !== 'applicant'), 'user'])) : roles;
  req.user = { id: userId, roles: normalized };
  return next();
};

export function requireOwnerOrRole(role?: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' });
      const applicationId = req.params.applicationId || req.params.id;
      if (!applicationId) return res.status(400).json({ error: 'applicationId_required' });

      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
      }

      // Try regular applications first
      console.log('[AUTH] Checking application ownership', { applicationId, userId: req.user.id });
      let rows = await AppDataSource.query(
        'SELECT TOP 1 user_id FROM applications WHERE id = @0',
        [applicationId]
      );
      console.log('[AUTH] Regular applications query result:', { found: rows.length > 0, rows });
      
      let isOwner = false;
      
      // Fallback to agent_applications if not found
      if (!rows.length) {
        console.log('[AUTH] Not found in applications, checking agent_applications');
        // For agent applications, check both agent_id and client_id
        const agentRows = await AppDataSource.query(
          'SELECT TOP 1 agent_id, client_id FROM agent_applications WHERE id = @0',
          [applicationId]
        );
        console.log('[AUTH] Agent applications query result:', { found: agentRows.length > 0, agentRows });
        
        if (!agentRows.length) {
          console.log('[AUTH] Application not found in either table');
          return res.status(404).json({ error: 'application_not_found' });
        }
        
        // User is owner if they're either the agent who created it or the client
        const agentId = String(agentRows[0].agent_id);
        const clientId = String(agentRows[0].client_id);
        const userId = String(req.user.id);
        isOwner = agentId === userId || clientId === userId;
        console.log('[AUTH] Agent application ownership check:', { 
          agentId, 
          clientId, 
          userId: req.user.id, 
          isOwner 
        });
      } else {
        // Regular application - check if user_id matches
        // Convert both to strings to handle type mismatches (DB might return number or string)
        const ownerId = String(rows[0].user_id);
        const userId = String(req.user.id);
        isOwner = ownerId === userId;
        console.log('[AUTH] Regular application ownership check:', { ownerId, userId, isOwner, ownerType: typeof rows[0].user_id, userIdType: typeof req.user.id });
      }

      // Check if user has the specified role, or is admin/ops (who can access all applications)
      const userRoles = req.user.roles || [];
      const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
      const hasRole = role ? userRoles.includes(role) : false;
      console.log('[AUTH] Final auth check:', { isOwner, hasRole, isAdminOrOps, role, userRoles });
      if (!isOwner && !hasRole && !isAdminOrOps) return res.status(403).json({ error: 'forbidden' });

      return next();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
      return res.status(500).json({ error: 'auth_check_failed' });
    }
  };
}

// For routes where :id is a KYC session id; verifies the caller owns the session (user-scoped or app-scoped)
export function requireKycSessionOwner(role?: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' });
      const sessionId = req.params.id;
      if (!sessionId) return res.status(400).json({ error: 'sessionId_required' });

      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
      }

      const sess = await AppDataSource.query(
        `SELECT TOP 1 user_id AS session_user_id FROM kyc_sessions WHERE id=@0`,
        [sessionId]
      );
      if (!sess.length) return res.status(404).json({ error: 'session_not_found' });
      const ownerId = sess[0].session_user_id as string;
      const isOwner = ownerId === req.user.id;
      // Check if user has the specified role, or is admin/ops (who can access all sessions)
      const userRoles = req.user.roles || [];
      const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
      const hasRole = role ? userRoles.includes(role) : false;
      if (!isOwner && !hasRole && !isAdminOrOps) return res.status(403).json({ error: 'forbidden' });

      return next();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
      return res.status(500).json({ error: 'auth_check_failed' });
    }
  };
}

// Integration token scope check (Bearer <token>)
export function requireIntegrationScope(scope: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = (req.headers['authorization'] as string | undefined) || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!token) return res.status(401).json({ error: 'unauthorized' });
      const raw = env.INTEGRATION_TOKENS;
      if (!raw) return res.status(401).json({ error: 'unauthorized' });
      const list: Array<{ token: string; scopes: string[] }> = JSON.parse(raw);
      const found = list.find((t) => t.token === token);
      if (!found) return res.status(403).json({ error: 'forbidden' });
      if (!found.scopes.includes(scope)) return res.status(403).json({ error: 'forbidden' });
      // Attach minimal integration identity
      req.user = { id: 'integration', roles: ['integration'] };
      return next();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
      return res.status(500).json({ error: 'integration_auth_failed' });
    }
  };
}

// Role check for JWT/user headers (admin/ops, etc.)
export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    const userRoles = req.user.roles || [];
    // Harden: admin allowlist grants implicit admin role
    if (roles.includes('admin') && env.AUTH_ADMIN_USER_IDS && req.user.id) {
      const admins = env.AUTH_ADMIN_USER_IDS.split(',').map((s) => s.trim()).filter(Boolean);
      if (admins.includes(req.user.id)) return next();
    }
    const ok = roles.some((r) => userRoles.includes(r));
    if (!ok) return res.status(403).json({ error: 'forbidden' });
    return next();
  };
}

// Block agents from accessing specific routes (user-only routes)
// Note: ops users are NOT blocked - they can access user routes
export function blockAgents(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  const userRoles = req.user.roles || [];
  if (userRoles.includes('agent')) {
    return res.status(403).json({ error: 'forbidden', message: 'This route is not available for agents' });
  }
  return next();
}

// Either a valid integration token with scope OR a user with any of roles
export function requireIntegrationScopeOrRole(scope: string, roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = (req.headers['authorization'] as string | undefined) || '';
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (bearer) {
        const raw = env.INTEGRATION_TOKENS;
        if (raw) {
          const list: Array<{ token: string; scopes: string[] }> = JSON.parse(raw);
          const found = list.find((t) => t.token === bearer);
          if (found && found.scopes.includes(scope)) {
            req.user = { id: 'integration', roles: ['integration'] };
            return next();
          }
        }
      }
      // fallback to user roles (header-based auth)
      // CRITICAL SECURITY: Disable dev headers in production
      if (env.NODE_ENV === 'production') {
        return res.status(401).json({ error: 'unauthorized' });
      }
      
      const userId = (req.headers['x-user-id'] as string | undefined)?.trim();
      if (!userId) return res.status(401).json({ error: 'unauthorized' });
      const rolesHeader = (req.headers['x-user-roles'] as string | undefined) || '';
      const userRoles = rolesHeader
        .split(',')
        .map((r) => r.trim())
        .filter((r) => r.length > 0);
      const ok = roles.some((r) => userRoles.includes(r));
      if (!ok) return res.status(403).json({ error: 'forbidden' });
      req.user = { id: userId, roles: userRoles };
      return next();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
      return res.status(500).json({ error: 'integration_or_role_failed' });
    }
  };
}


