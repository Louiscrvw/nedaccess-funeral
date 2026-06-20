import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { verifyAccessToken, verifyWithFallback } from '../services/jwt';
import { logger } from '../utils/logger';
import { isTokenRevoked } from '../services/tokenRevocation';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { runWithActorContext } from '../utils/requestActorContext';

const MOBILE_JWT_AUDIENCE = 'mobile_kyc';

export const requireAuth = async (req: Request, res: Response, next: NextFunction) => {
  // Accept scoped mobile_kyc_access cookie (set during mobile handoff authenticate)
  const mobileKycCookie = req.cookies?.mobile_kyc_access as string | undefined;
  if (mobileKycCookie) {
    try {
      const claims = verifyWithFallback(mobileKycCookie, { audience: MOBILE_JWT_AUDIENCE }) as any;
      req.user = { id: String(claims.sub), roles: ['user'] };
      (req as any).mobileKycSessionId = claims.kycSessionId;
      return runWithActorContext(String(claims.sub), () => next());
    } catch {
      // Invalid mobile token — fall through to normal auth
    }
  }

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
      
      // SECURITY: Check if user account has been deleted or disabled
      try {
        if (!AppDataSource.isInitialized) await AppDataSource.initialize();
        const userCheck = await AppDataSource.query(
          'SELECT TOP 1 deleted_at, disabled_at FROM users WHERE id = @0',
          [claims.sub]
        );
        
        if (!userCheck || userCheck.length === 0 || userCheck[0].deleted_at !== null) {
          logger.warn('Attempt to use token for deleted or non-existent user', { userId: claims.sub });
          return res.status(401).json({ 
            error: 'account_deleted',
            message: 'This account has been deleted. Please contact support if you believe this is an error.'
          });
        }

        if (userCheck[0].disabled_at !== null) {
          logger.warn('Attempt to use token for disabled user', { userId: claims.sub });
          return res.status(401).json({
            error: 'account_disabled',
            message: 'Your account has been disabled. Please contact support for assistance.',
          });
        }
      } catch (err) {
        logger.error('Error checking user deletion status', { error: err, userId: claims.sub });
        // Don't block if we can't check - fail open for availability
      }
      
      const userRolesForPerms = claims.roles || [];
      const derivedPermissions: string[] = [];
      if (userRolesForPerms.includes('admin') || userRolesForPerms.includes('super_admin') || userRolesForPerms.includes('ops')) {
        derivedPermissions.push('users.manage', 'documents.view_all');
      }

      req.user = {
        id: claims.sub,
        roles: userRolesForPerms,
        permissions: derivedPermissions,
        ...(claims.allowedProductSlugs !== undefined ? { allowedProductSlugs: claims.allowedProductSlugs } : {}),
        ...(claims.agentGroupId !== undefined ? { agentGroupId: claims.agentGroupId } : {}),
        ...(claims.agentGroupActive !== undefined ? { agentGroupActive: claims.agentGroupActive } : {}),
        ...(claims.adminCapabilities !== undefined ? { adminCapabilities: claims.adminCapabilities } : {}),
      };
      
      // Hint to frontend to refresh if token expires soon (< 10 minutes)
      const decoded = jwt.decode(token) as any;
      if (decoded?.exp) {
        const expiresIn = decoded.exp - Math.floor(Date.now() / 1000);
        if (expiresIn < 600 && expiresIn > 0) {
          res.setHeader('X-Token-Expiring-Soon', 'true');
        }
      }
      
      return runWithActorContext(String(claims.sub), () => next());
    }
  }
  
  // Fallback to dev headers - ONLY ALLOWED IN NON-PRODUCTION ENVIRONMENTS
  // CRITICAL SECURITY: Disable in production to prevent authentication bypass
  if (env.NODE_ENV === 'production') {
    // In production, never allow dev headers - this is a security risk
    // Log unauthorized access attempt
    logger.warn('Unauthorized access: no valid token', {
      requestId: req.id,
      ip: req.ip,
      path: req.path,
      method: req.method,
    });
    return res.status(401).json({ error: 'unauthorized' });
  }
  
  const userId = (req.headers['x-user-id'] as string | undefined)?.trim();
  const rolesHeader = (req.headers['x-user-roles'] as string | undefined) || '';
  const roles = rolesHeader
    .split(',')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  if (!userId) {
    logger.warn('Unauthorized access: no user ID in dev headers', {
      requestId: req.id,
      ip: req.ip,
      path: req.path,
      method: req.method,
    });
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (env.AUTH_ALLOW_USER_IDS) {
    const allow = env.AUTH_ALLOW_USER_IDS.split(',').map((s) => s.trim()).filter(Boolean);
    if (!allow.includes(userId)) return res.status(401).json({ error: 'unauthorized' });
  }
  // Normalize legacy roles: map 'applicant' to 'user'
  const normalized = roles.includes('applicant') ? Array.from(new Set([...roles.filter(r => r !== 'applicant'), 'user'])) : roles;
  req.user = { id: userId, roles: normalized };
  return runWithActorContext(userId, () => next());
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

      // Check unified applications table - get user_id AND created_by_agent_id
      const rows = await AppDataSource.query(
        'SELECT TOP 1 user_id, created_by_agent_id FROM applications WHERE id = @0',
        [applicationId]
      );

      if (!rows.length) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      // Check authorization: user owns it OR agent created it OR admin/ops
      const ownerId = String(rows[0].user_id);
      const userId = String(req.user.id);
      const isOwner = ownerId === userId;
      const isCreatingAgent = rows[0].created_by_agent_id && String(rows[0].created_by_agent_id) === userId;

      // Check if user has the specified role, or is admin/ops (who can access all applications)
      const userRoles = req.user.roles || [];
      const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
      const hasRole = role ? userRoles.includes(role) : false;
      if (!isOwner && !isCreatingAgent && !hasRole && !isAdminOrOps) {
        // Log forbidden access to application
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: req.user.id,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'not_application_owner',
          metadata: {
            resourceType: 'application',
            resourceId: applicationId,
            userRoles,
          },
        });
        return res.status(403).json({ error: 'forbidden' });
      }

      return next();
    } catch (err) {
      logger.error('requireOwnerOrRole check failed', {
        error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
        userId: req.user?.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireOwnerOrRole',
      });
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
      if (!isOwner && !hasRole && !isAdminOrOps) {
        // Log forbidden access to KYC session
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: req.user.id,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'not_kyc_session_owner',
          metadata: {
            resourceType: 'kyc_session',
            resourceId: sessionId,
            userRoles,
          },
        });
        return res.status(403).json({ error: 'forbidden' });
      }

      return next();
    } catch (err) {
      logger.error('requireKycSessionOwner check failed', {
        error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
        userId: req.user?.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireKycSessionOwner',
      });
      return res.status(500).json({ error: 'auth_check_failed' });
    }
  };
}

// Integration token scope check (Bearer <token>)
export function requireIntegrationScope(scope: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const auth = (req.headers['authorization'] as string | undefined) || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!token) return res.status(401).json({ error: 'unauthorized' });
      const raw = env.INTEGRATION_TOKENS;
      if (!raw) return res.status(401).json({ error: 'unauthorized' });
      const list: Array<{ token: string; scopes: string[] }> = JSON.parse(raw);
      const found = list.find((t) => t.token === token);
      if (!found) {
        await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'invalid_integration_token',
        });
        return res.status(403).json({ error: 'forbidden' });
      }
      if (!found.scopes.includes(scope)) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'insufficient_integration_scope',
          metadata: {
            requiredScope: scope,
            availableScopes: found.scopes,
          },
        });
        return res.status(403).json({ error: 'forbidden' });
      }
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

/**
 * Block access when an agent's group is suspended (is_active = false) or missing.
 * Admins and super_admins always bypass this check.
 * Apply to all agent-facing router-level middleware.
 */
export function requireGroupActive(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  const userRoles = req.user.roles || [];

  // Admins/super_admins are not subject to group restrictions
  if (userRoles.includes('admin') || userRoles.includes('super_admin')) return next();

  if (userRoles.includes('agent')) {
    if (req.user.agentGroupActive === false) {
      return res.status(403).json({
        error: 'group_suspended',
        message:
          'Your agent group has been suspended. Please contact support for assistance.',
      });
    }
  }
  return next();
}

// Role check for JWT/user headers (admin/ops, etc.)
export function requireRole(...roles: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    const userRoles = req.user.roles || [];
    // super_admin always passes any role check
    if (userRoles.includes('super_admin')) return next();
    // Harden: admin allowlist grants implicit admin role
    if (roles.includes('admin') && env.AUTH_ADMIN_USER_IDS && req.user.id) {
      const admins = env.AUTH_ADMIN_USER_IDS.split(',').map((s) => s.trim()).filter(Boolean);
      if (admins.includes(req.user.id)) return next();
    }
    const ok = roles.some((r) => userRoles.includes(r));
    if (!ok) {
      // Log forbidden access attempt
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: req.user.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'insufficient_role',
        metadata: {
          userRoles: userRoles,
          requiredRoles: roles,
        },
      });
      return res.status(403).json({ error: 'forbidden' });
    }
    return next();
  };
}

// Block agents from accessing specific routes (user-only routes)
// Note: ops users are NOT blocked - they can access user routes
export function blockAgents(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  const userRoles = req.user.roles || [];
  if (userRoles.includes('agent')) {
    logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
      userId: req.user?.id,
      ip: req.ip,
      path: req.path,
      method: req.method,
      requestId: req.id,
      reason: 'agent_route_blocked',
      metadata: { userRoles },
    }).catch(() => undefined);
    return res.status(403).json({ error: 'forbidden', message: 'This route is not available for agents' });
  }
  return next();
}

// Either a valid integration token with scope OR a user with any of roles
export function requireIntegrationScopeOrRole(scope: string, roles: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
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
      if (!ok) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'insufficient_role',
          metadata: { userRoles, requiredRoles: roles },
        });
        return res.status(403).json({ error: 'forbidden' });
      }
      req.user = { id: userId, roles: userRoles };
      return next();
    } catch (err) {
      logger.error('requireIntegrationScopeOrRole check failed', {
        error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
        userId: req.user?.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireIntegrationScopeOrRole',
      });
      return res.status(500).json({ error: 'integration_or_role_failed' });
    }
  };
}


