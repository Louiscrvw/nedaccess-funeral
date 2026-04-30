import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { AgentKycService } from '../services/agentKycService';
import { hasAgentClientAccess } from '../services/agentClientService';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

/**
 * Middleware to allow agents to create/access applications on behalf of clients.
 * Supports unified applications table with multi-agent access.
 * 
 * Access Rules:
 * - Admin/ops: full access
 * - Agent: can access applications they created OR applications for their clients
 * - User: can access only their own applications
 */
export function requireAgentOrOwner() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'no_user',
      });
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    const userRoles = req.user.roles || [];
    const userId = req.user.id;
    const isAgent = userRoles.includes('agent');
    const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');
    
    // Admin/ops have full access
    if (isAdmin) {
      return next();
    }
    
    // If no specific application ID, just verify user is agent
    const applicationId = Number(req.params.id);
    if (!applicationId) {
      if (!isAgent) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: req.user.id,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'agent_access_required',
          metadata: { userRoles },
        });
        return res.status(403).json({ error: 'agent_access_required' });
      }
      return next();
    }
    
    // For specific application, verify access
    try {
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      
      // Single table query - unified applications
      const [app] = await AppDataSource.query(
        'SELECT user_id, created_by_agent_id, application_type FROM applications WHERE id=@0',
        [applicationId]
      );
      
      if (!app) {
        return res.status(404).json({ error: 'application_not_found' });
      }
      
      // Check access: owns it, created it, or has client access
      const isOwner = String(app.user_id) === String(userId);
      const isCreator = app.created_by_agent_id && String(app.created_by_agent_id) === String(userId);
      
      let clientAccess = false;
      if (!isOwner && !isCreator && isAgent) {
        clientAccess = await hasAgentClientAccess(Number(userId), Number(app.user_id));
      }
      
      if (!isOwner && !isCreator && !clientAccess) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: req.user.id,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'application_access_denied',
          metadata: {
            applicationId,
            resourceType: 'application',
            userRoles,
          },
        });
        return res.status(403).json({ error: 'forbidden' });
      }
      
      return next();
    } catch (err) {
      logger.error('requireAgentOrOwner ownership check failed', {
        error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
        userId: req.user?.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireAgentOrOwner',
      });
      return res.status(500).json({ error: 'ownership_check_failed' });
    }
  };
}

// Middleware to check KYC requirements with agent override
export function requireKycOrAgentOverride() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'no_user',
      });
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    const userRoles = req.user.roles || [];
    const isAgent = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
    
    if (isAgent) {
      // Agents and ops can bypass KYC requirements
      return next();
    }
    
    // For non-agents, check KYC validity
    try {
      const userId = req.user.id;
      const isKycValid = await AgentKycService.isKycValid(userId);
      
      if (!isKycValid) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: req.user.id,
          ip: req.ip,
          path: req.path,
          method: req.method,
          requestId: req.id,
          reason: 'kyc_required',
          metadata: { userRoles },
        });
        return res.status(403).json({ 
          error: 'kyc_required',
          message: 'KYC verification is required to proceed',
          kycStatus: await AgentKycService.getKycStatus(userId)
        });
      }
      
      return next();
    } catch (error) {
      logger.error('KYC status check failed in requireKycOrAgentOverride', {
        error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
        userId: req.user?.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireKycOrAgentOverride',
      });
      return res.status(500).json({ error: 'kyc_check_failed' });
    }
  };
}

// KYC requirement middleware with agent bypass
// Renamed from skipKycForAgents to better reflect functionality
export function requireKycOrSkipForAgents() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'no_user',
      });
      return res.status(401).json({ error: 'unauthorized' });
    }

    const roles = user.roles || [];
    const isAgent = roles.includes('agent') || roles.includes('admin') || roles.includes('ops');

    // Agents skip KYC requirement
    if (isAgent) {
      return next();
    }

    // Regular users must have completed KYC
    try {
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      
      // First check the user's kyc_status column (authoritative status)
      const userRows = await AppDataSource.query(
        `SELECT kyc_status FROM users WHERE id=@0`,
        [user.id]
      );
      
      if (userRows.length && userRows[0].kyc_status === 'PASSED') {
        return next();
      }
      
      // Fallback: Check if user has ANY passed KYC session (not just the most recent)
      // This handles cases where a retry failed but an earlier session passed
      const kycSession = await AppDataSource.query(
        `SELECT TOP 1 status FROM kyc_sessions 
         WHERE user_id=@0 AND status='PASSED'
         ORDER BY created_at DESC`,
        [user.id]
      );

      if (kycSession.length) {
        return next();
      }
      
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: user.id,
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'kyc_required_for_submission',
        metadata: { userRoles: roles },
      });
      return res.status(403).json({ 
        error: 'kyc_required',
        message: 'You must complete KYC verification before submitting applications'
      });
    } catch (err) {
      logger.error('KYC check failed in requireKycOrSkipForAgents', {
        error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
        userId: user.id,
        requestId: req.id,
        path: req.path,
        method: req.method,
        operation: 'requireKycOrSkipForAgents',
      });
      return res.status(500).json({ error: 'kyc_check_failed' });
    }
  };
}

// Legacy middleware for backward compatibility
export function skipKycForAgents() {
  return requireKycOrSkipForAgents();
}

// Helper function to check if user is an agent (or admin acting on behalf of one).
// OPS users are explicitly excluded - they are backoffice users only and must not
// be able to perform agent actions like client onboarding or KYC.
export function isAgent(userRoles: string[]): boolean {
  return userRoles.includes('agent') || userRoles.includes('admin');
}
