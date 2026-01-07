import { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';

export interface ApplicationOwnershipRequest extends Request {
  application?: {
    id: number;
    user_id: number;
    status: string;
    is_agent_application: boolean;
  };
}

/**
 * Verify that the authenticated user owns the application
 * Blocks cross-user access attempts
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

  // Check regular applications
  const [regularApp] = await AppDataSource.query(
    'SELECT id, user_id, status FROM applications WHERE id=@0',
    [applicationId]
  );

  // Check agent applications (agent owns these, not the client)
  const [agentApp] = await AppDataSource.query(
    'SELECT id, agent_id, status FROM agent_applications WHERE id=@0',
    [applicationId]
  );

  const application = regularApp || agentApp;

  if (!application) {
    return res.status(404).json({ error: 'application_not_found' });
  }

  // Determine ownership
  const ownerId = regularApp ? regularApp.user_id : agentApp?.agent_id;
  const isOwner = String(ownerId) === String(userId);

  // Admin/ops can access any application
  const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');

  if (!isOwner && !isAdmin) {
    logger.warn('Unauthorized application access attempt', {
      attemptedBy: userId,
      attemptedRole: userRoles,
      applicationId,
      applicationOwner: ownerId,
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
    id: application.id,
    user_id: ownerId,
    status: application.status,
    is_agent_application: !!agentApp,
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
