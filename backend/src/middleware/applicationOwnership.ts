import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { hasAgentClientAccess } from '../services/agentClientService';

export interface ApplicationOwnershipRequest extends Request {
  application?: {
    id: number;
    user_id: number;
    status: string;
    created_by_agent_id?: number | null;
    application_type?: 'USER' | 'AGENT';
  };
}

/**
 * Verify that the authenticated user owns the application.
 * Supports unified applications table with multi-agent access via agent_clients.
 * 
 * Access Rules:
 * - User can access their own applications (user_id match)
 * - Agent can access applications they created (created_by_agent_id match)
 * - Agent can access applications for clients they're linked to (via agent_clients)
 * - Admin/ops can access any application
 */
export const verifyApplicationOwnership = async (
  req: ApplicationOwnershipRequest,
  res: Response,
  next: NextFunction
) => {
  const applicationId = Number(req.params.id);
  const userId = req.user?.id;
  const userRoles = req.user?.roles || [];

  if (!userId || !applicationId) {
    return res.status(400).json({ error: 'invalid_request' });
  }

  // Check unified applications table only
  const [app] = await AppDataSource.query(
    'SELECT id, user_id, created_by_agent_id, application_type, status FROM applications WHERE id=@0',
    [applicationId]
  );

  if (!app) {
    return res.status(404).json({ error: 'application_not_found' });
  }

  // Check ownership: user owns it OR agent created it OR agent has client access
  const isOwner = String(app.user_id) === String(userId);
  const isCreatingAgent = app.created_by_agent_id && String(app.created_by_agent_id) === String(userId);
  const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');
  
  let hasClientAccess = false;
  if (!isOwner && !isCreatingAgent && !isAdmin) {
    // Check if user is an agent with access to this client
    const isAgent = userRoles.includes('agent');
    if (isAgent) {
      hasClientAccess = await hasAgentClientAccess(Number(userId), Number(app.user_id));
    }
  }

  if (!isOwner && !isCreatingAgent && !hasClientAccess && !isAdmin) {
    logger.warn('Unauthorized application access attempt', {
      attemptedBy: userId,
      attemptedRole: userRoles,
      applicationId,
      applicationOwner: app.user_id,
      applicationType: app.application_type,
      endpoint: req.originalUrl,
      method: req.method,
      ip: req.ip,
    });

    return res.status(403).json({ 
      error: 'forbidden',
      message: 'You do not have permission to access this application'
    });
  }

  // Attach application to request for downstream use
  req.application = {
    id: app.id,
    user_id: app.user_id,
    status: app.status,
    created_by_agent_id: app.created_by_agent_id,
    application_type: app.application_type,
  };

  next();
};

/**
 * Verify application is in a modifiable state
 */
export const verifyApplicationStatus = (allowedStatuses: string[]) => {
  return (req: ApplicationOwnershipRequest, res: Response, next: NextFunction) => {
    const application = req.application;

    if (!application) {
      return res.status(500).json({ error: 'application_not_attached' });
    }

    if (!allowedStatuses.includes(application.status)) {
      return res.status(400).json({
        error: 'invalid_status',
        message: `Operation not allowed for applications with status: ${application.status}`,
        current_status: application.status,
        allowed_statuses: allowedStatuses,
      });
    }

    next();
  };
};
