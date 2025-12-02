import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { AgentKycService } from '../services/agentKycService';

// Middleware to allow agents to create applications on behalf of clients
export function requireAgentOrOwner() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      console.log('[requireAgentOrOwner] DENIED: No user in request');
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    const userRoles = req.user.roles || [];
    const isAgent = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
    
    console.log('[requireAgentOrOwner] Check:', {
      userId: req.user.id,
      userRoles,
      isAgent,
      path: req.path,
      method: req.method
    });
    
    if (isAgent) {
      // Agents and ops can act on behalf of any user
      console.log('[requireAgentOrOwner] ALLOWED: User is agent');
      return next();
    }
    
    // For non-agents, check ownership
    const applicationId = Number(req.params.id);
    if (!applicationId) return res.status(400).json({ error: 'applicationId_required' });
    
    try {
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      
      // Try regular applications first
      let appRows = await AppDataSource.query(
        'SELECT TOP 1 user_id FROM applications WHERE id=@0', 
        [applicationId]
      );
      
      let isOwner = false;
      
      // Fallback to agent_applications if not found
      if (!appRows.length) {
        // For agent applications, check both agent_id and client_id
        const agentRows = await AppDataSource.query(
          'SELECT TOP 1 agent_id, client_id FROM agent_applications WHERE id=@0',
          [applicationId]
        );
        
        if (!agentRows.length) return res.status(404).json({ error: 'application_not_found' });
        
        // User is owner if they're either the agent who created it or the client
        // Convert all to strings to handle type mismatches
        const userId = String(req.user.id);
        isOwner = String(agentRows[0].agent_id) === userId || String(agentRows[0].client_id) === userId;
      } else {
        // Regular application - check if user_id matches
        // Convert both to strings to handle type mismatches
        isOwner = String(appRows[0].user_id) === String(req.user.id);
      }
      
      if (!isOwner) {
        return res.status(403).json({ error: 'forbidden' });
      }
      
      return next();
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'ownership_check_failed' });
    }
  };
}

// Middleware to check KYC requirements with agent override
export function requireKycOrAgentOverride() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    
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
        return res.status(403).json({ 
          error: 'kyc_required',
          message: 'KYC verification is required to proceed',
          kycStatus: await AgentKycService.getKycStatus(userId)
        });
      }
      
      return next();
    } catch (error) {
      console.error('Error checking KYC status:', error);
      return res.status(500).json({ error: 'kyc_check_failed' });
    }
  };
}

// KYC requirement middleware with agent bypass
// Renamed from skipKycForAgents to better reflect functionality
export function requireKycOrSkipForAgents() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'unauthorized' });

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
      
      return res.status(403).json({ 
        error: 'kyc_required',
        message: 'You must complete KYC verification before submitting applications'
      });
    } catch (err) {
      console.error('KYC check error:', err);
      return res.status(500).json({ error: 'kyc_check_failed' });
    }
  };
}

// Legacy middleware for backward compatibility
export function skipKycForAgents() {
  return requireKycOrSkipForAgents();
}

// Helper function to check if user is an agent
export function isAgent(userRoles: string[]): boolean {
  return userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
}
