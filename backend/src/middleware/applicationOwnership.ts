import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { hasAgentClientAccess } from '../services/agentClientService';
import { applications as QApplications } from '../queries';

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

  const rows = await QApplications.getApplicationForOwnershipCheck(applicationId);
  const [app] = rows;

  if (!app) {
    return res.status(404).json({ error: 'application_not_found' });
  }

  // Check ownership: user owns it OR agent created it OR agent has client access
  const isOwner = String(app.user_id) === String(userId);
  const isCreatingAgent = app.created_by_agent_id && String(app.created_by_agent_id) === String(userId);
  const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');

  let hasClientAccess = false;
  if (!isOwner && !isCreatingAgent && !isAdmin) {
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
    await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
      userId: String(userId),
      ip: req.ip,
      path: req.originalUrl,
      method: req.method,
      requestId: req.id,
      reason: 'not_application_owner',
      metadata: {
        applicationId,
        resourceType: 'application',
        userRoles,
      },
    });

    return res.status(403).json({
      error: 'forbidden',
      message: 'You do not have permission to access this application',
    });
  }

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
 * If application is not already attached by verifyApplicationOwnership,
 * fetch it from the database (for use with new requireOwnershipOrPermission middleware)
 */
export const verifyApplicationStatus = (allowedStatuses: string[]) => {
  return async (req: ApplicationOwnershipRequest, res: Response, next: NextFunction) => {
    let application = req.application;

    if (!application) {
      const applicationId = Number(req.params.id);

      if (!applicationId) {
        return res.status(400).json({ error: 'invalid_request' });
      }

      const rows = await QApplications.getApplicationForOwnershipCheck(applicationId);
      const [app] = rows;

      if (!app) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      application = {
        id: app.id,
        user_id: app.user_id,
        status: app.status,
        created_by_agent_id: app.created_by_agent_id,
        application_type: app.application_type,
      };

      req.application = application;
    }

    // Treat NULL/undefined status as 'DRAFT'
    const effectiveStatus = application.status || 'DRAFT';
    if (!allowedStatuses.includes(effectiveStatus)) {
      return res.status(400).json({
        error: 'invalid_status',
        message: `Operation not allowed for applications with status: ${effectiveStatus}`,
        current_status: effectiveStatus,
        allowed_statuses: allowedStatuses,
      });
    }

    next();
  };
};
