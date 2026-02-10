import { Request, Response, NextFunction } from 'express';
import { PermissionService } from '../services/permissionService';
import { logger } from '../utils/logger';

/**
 * Middleware to require user has permission(s) - OR logic
 * User needs ANY of the specified permissions
 * 
 * Uses admin fast-path to bypass database queries for admin users
 * 
 * @param permissionKeys - One or more permission keys required
 * 
 * @example
 * router.get('/applications', requirePermission('applications.view', 'applications.view_all'), handler);
 */
export function requirePermission(...permissionKeys: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const userId = req.user.id;
    const userRoles = req.user.roles || [];

    try {
      // Check any of the permissions
      const hasPermission = await PermissionService.hasAnyPermission(
        userId,
        permissionKeys,
        userRoles // Pass roles for admin fast-path
      );

      if (!hasPermission) {
        logger.warn('Permission denied', {
          userId,
          permissionKeys,
          userRoles,
          ip: req.ip,
          path: req.path
        });
        return res.status(403).json({
          error: 'forbidden',
          message: 'Insufficient permissions'
        });
      }

      next();
    } catch (err) {
      logger.error('Permission check error', { error: err, userId, permissionKeys });
      return res.status(500).json({
        error: 'internal_error',
        message: 'Failed to check permissions'
      });
    }
  };
}

/**
 * Middleware to require user has ALL permissions - AND logic
 * 
 * @param permissionKeys - All permission keys required
 * 
 * @example
 * router.post('/applications/:id/approve', requireAllPermissions('applications.view', 'applications.approve'), handler);
 */
export function requireAllPermissions(...permissionKeys: string[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const userId = req.user.id;
    const userRoles = req.user.roles || [];

    try {
      const hasPermissions = await PermissionService.hasAllPermissions(
        userId,
        permissionKeys,
        userRoles
      );

      if (!hasPermissions) {
        logger.warn('Permission denied (all required)', {
          userId,
          permissionKeys,
          userRoles,
          ip: req.ip,
          path: req.path
        });
        return res.status(403).json({
          error: 'forbidden',
          message: 'Insufficient permissions'
        });
      }

      next();
    } catch (err) {
      logger.error('Permission check error', { error: err, userId, permissionKeys });
      return res.status(500).json({
        error: 'internal_error',
        message: 'Failed to check permissions'
      });
    }
  };
}

/**
 * Middleware to require resource-level permission
 * Checks both resource-specific permissions AND global permissions
 * 
 * @param permissionKey - Permission key required
 * @param resourceType - Resource type (e.g., 'application', 'product')
 * @param getResourceId - Function to extract resource ID from request
 * 
 * @example
 * router.get(
 *   '/applications/:id',
 *   requireResourcePermission('applications.view', 'application', (req) => req.params.id),
 *   handler
 * );
 */
export function requireResourcePermission(
  permissionKey: string,
  resourceType: string,
  getResourceId: (req: Request) => number | string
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
      const hasPermission = await PermissionService.hasPermission(
        userId,
        permissionKey,
        userRoles,
        resourceType,
        resourceId
      );

      if (!hasPermission) {
        logger.warn('Resource permission denied', {
          userId,
          permissionKey,
          resourceType,
          resourceId,
          userRoles,
          ip: req.ip,
          path: req.path
        });
        return res.status(403).json({
          error: 'forbidden',
          message: 'Insufficient permissions for this resource'
        });
      }

      next();
    } catch (err) {
      logger.error('Resource permission check error', {
        error: err,
        userId,
        permissionKey,
        resourceType,
        resourceId
      });
      return res.status(500).json({
        error: 'internal_error',
        message: 'Failed to check permissions'
      });
    }
  };
}

/**
 * Middleware to attach user permissions to req.user for later checks
 * Useful for routes that need multiple permission checks in handler
 * 
 * @example
 * router.get('/dashboard', requireAuth, attachUserPermissions(), handler);
 * // In handler: if (req.user.permissions.includes('reports.view')) { ... }
 */
export function attachUserPermissions() {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.user?.id) return next();

    const userId = req.user.id;
    const userRoles = req.user.roles || [];

    try {
      req.user.permissions = await PermissionService.getUserPermissions(
        userId,
        userRoles
      );
      next();
    } catch (err) {
      logger.error('Failed to attach user permissions', { error: err, userId });
      // Don't block request, just log error
      req.user.permissions = [];
      next();
    }
  };
}

/**
 * Helper function to check permission in route handler (non-blocking)
 * Use when you need conditional logic based on permissions
 * 
 * @example
 * const canExport = await checkPermission(req, 'reports.export');
 * if (canExport) {
 *   // Include export data
 * }
 */
export async function checkPermission(
  req: Request,
  permissionKey: string
): Promise<boolean> {
  if (!req.user?.id) return false;

  const userId = req.user.id;
  const userRoles = req.user.roles || [];

  try {
    return await PermissionService.hasPermission(userId, permissionKey, userRoles);
  } catch (err) {
    logger.error('Permission check error', { error: err, userId, permissionKey });
    return false;
  }
}
