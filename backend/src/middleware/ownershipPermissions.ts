import { Request, Response, NextFunction } from 'express';
import { PermissionService } from '../services/permissionService';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';

/**
 * Combined middleware: Requires EITHER ownership OR permission
 * 
 * Use cases:
 * - User can view their own application (ownership)
 * - Admin/ops can view any application (permission)
 * 
 * Pattern:
 * 1. Check permission first (includes admin fast-path)
 * 2. If no permission, check ownership
 * 3. If neither, deny access
 * 
 * @param resourceType - Type of resource ('application', 'document', 'kyc_session')
 * @param getResourceId - Function to extract resource ID from request
 * @param permissionKey - Permission key required (e.g., 'applications.view_all')
 * 
 * @example
 * router.get(
 *   '/applications/:id',
 *   requireOwnershipOrPermission(
 *     'application',
 *     (req) => req.params.id,
 *     'applications.view_all'
 *   ),
 *   handler
 * );
 */
export function requireOwnershipOrPermission(
  resourceType: 'application' | 'document' | 'kyc_session',
  getResourceId: (req: Request) => string | number,
  permissionKey: string
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const userId = req.user.id;
    const userRoles = req.user.roles || [];
    
    let resourceId: number;
    try {
      const extractedId = getResourceId(req);
      resourceId = typeof extractedId === 'string' ? parseInt(extractedId, 10) : extractedId;
      
      if (isNaN(resourceId)) {
        return res.status(400).json({
          error: 'bad_request',
          message: 'Invalid resource ID'
        });
      }
    } catch (err) {
      logger.error('Failed to extract resource ID', { error: err, path: req.path });
      return res.status(400).json({
        error: 'bad_request',
        message: 'Invalid resource ID'
      });
    }

    try {
      // Check permission first (includes admin fast-path)
      const hasPermission = await PermissionService.hasPermission(
        userId,
        permissionKey,
        userRoles
      );

      if (hasPermission) {
        return next(); // Permission granted, skip ownership check
      }

      // Check ownership
      const isOwner = await checkOwnership(
        userId,
        resourceType,
        resourceId
      );

      if (isOwner) {
        return next(); // Owner access granted
      }

      // Neither permission nor ownership
      logger.warn('Access denied: no permission or ownership', {
        userId,
        resourceType,
        resourceId,
        permissionKey,
        userRoles,
        ip: req.ip,
        path: req.path
      });

      return res.status(403).json({
        error: 'forbidden',
        message: 'You do not have permission to access this resource'
      });
    } catch (err) {
      logger.error('Ownership/permission check error', {
        error: err,
        userId,
        resourceType,
        resourceId,
        permissionKey
      });
      return res.status(500).json({
        error: 'internal_error',
        message: 'Failed to check access'
      });
    }
  };
}

/**
 * Check if user owns a resource
 * @private
 */
async function checkOwnership(
  userId: string | number,
  resourceType: string,
  resourceId: string | number
): Promise<boolean> {
  switch (resourceType) {
    case 'application':
      return checkApplicationOwnership(userId, resourceId);
    case 'document':
      return checkDocumentOwnership(userId, resourceId);
    case 'kyc_session':
      return checkKycSessionOwnership(userId, resourceId);
    default:
      return false;
  }
}

/**
 * Check if user owns an application
 * User is owner if they are:
 * - The applicant (user_id)
 * - The creating agent (created_by_agent_id)
 */
async function checkApplicationOwnership(
  userId: string | number,
  applicationId: string | number
): Promise<boolean> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const app = await AppDataSource.query(
    'SELECT user_id, created_by_agent_id FROM applications WHERE id = @0',
    [applicationId]
  );

  if (app.length === 0) return false;

  const isApplicant = String(app[0].user_id) === String(userId);
  const isCreatingAgent = app[0].created_by_agent_id &&
    String(app[0].created_by_agent_id) === String(userId);

  return isApplicant || isCreatingAgent;
}

/**
 * Check if user owns a document
 * User is owner if they uploaded the document
 */
async function checkDocumentOwnership(
  userId: string | number,
  documentId: string | number
): Promise<boolean> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const doc = await AppDataSource.query(
    'SELECT user_id FROM documents WHERE id = @0',
    [documentId]
  );

  return doc.length > 0 && String(doc[0].user_id) === String(userId);
}

/**
 * Check if user owns a KYC session
 * User is owner if the session belongs to them
 */
async function checkKycSessionOwnership(
  userId: string | number,
  sessionId: string | number
): Promise<boolean> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const session = await AppDataSource.query(
    'SELECT user_id FROM kyc_sessions WHERE id = @0',
    [sessionId]
  );

  return session.length > 0 && String(session[0].user_id) === String(userId);
}

/**
 * Helper function to check ownership in route handler
 * Use when you need conditional logic based on ownership
 * 
 * @example
 * const isOwner = await checkResourceOwnership(req, 'application', req.params.id);
 * if (isOwner) {
 *   // Include sensitive data
 * }
 */
export async function checkResourceOwnership(
  req: Request,
  resourceType: 'application' | 'document' | 'kyc_session',
  resourceId: string | number
): Promise<boolean> {
  if (!req.user?.id) return false;

  try {
    const id = typeof resourceId === 'string' ? parseInt(resourceId, 10) : resourceId;
    if (isNaN(id)) return false;

    return await checkOwnership(req.user.id, resourceType, id);
  } catch (err) {
    logger.error('Ownership check error', { error: err, userId: req.user?.id, resourceType, resourceId });
    return false;
  }
}
