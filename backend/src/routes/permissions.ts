import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { PermissionService } from '../services/permissionService';
import { userPermissions as QUserPermissions } from '../queries';
import { logger } from '../utils/logger';

const router = Router();

/**
 * GET /permissions/me
 * Get current user's effective permissions
 */
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const userRoles = (req as any).user?.roles || [];

    if (!userId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const permissions = await PermissionService.getUserPermissions(userId, userRoles);

    // Also get detailed breakdown
    const roles = await QUserPermissions.getUserRoles(userId);
    const directPermissions = await QUserPermissions.getUserDirectPermissions(userId);

    return res.json({
      permissions,
      roles,
      directPermissions
    });
  } catch (err) {
    logger.error('Failed to get user permissions', { error: err, userId: (req as any).user?.id });
    return res.status(500).json({ error: 'failed_to_get_permissions' });
  }
});

/**
 * GET /permissions/check/:permissionKey
 * Check if current user has specific permission
 */
router.get('/check/:permissionKey', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const userRoles = (req as any).user?.roles || [];
    const permissionKey = req.params.permissionKey;

    if (!userId || !permissionKey) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const hasPermission = await PermissionService.hasPermission(
      userId,
      permissionKey,
      userRoles
    );

    return res.json({ hasPermission });
  } catch (err) {
    logger.error('Failed to check permission', {
      error: err,
      userId: (req as any).user?.id,
      permissionKey: req.params.permissionKey
    });
    return res.status(500).json({ error: 'failed_to_check_permission' });
  }
});

/**
 * GET /permissions/check-resource/:resourceType/:resourceId/:permissionKey
 * Check if current user has permission for specific resource
 */
router.get(
  '/check-resource/:resourceType/:resourceId/:permissionKey',
  requireAuth,
  async (req: Request, res: Response) => {
    try {
      const userId = (req as any).user?.id;
      const userRoles = (req as any).user?.roles || [];
      const { resourceType, resourceId, permissionKey } = req.params;

      if (!userId || !resourceType || !resourceId || !permissionKey) {
        return res.status(400).json({ error: 'missing_parameters' });
      }

      const resourceIdNum = parseInt(resourceId, 10);
      if (isNaN(resourceIdNum)) {
        return res.status(400).json({ error: 'invalid_resource_id' });
      }

      const hasPermission = await PermissionService.hasPermission(
        userId,
        permissionKey,
        userRoles,
        resourceType,
        resourceIdNum
      );

      return res.json({ hasPermission });
    } catch (err) {
      logger.error('Failed to check resource permission', {
        error: err,
        userId: (req as any).user?.id,
        params: req.params
      });
      return res.status(500).json({ error: 'failed_to_check_resource_permission' });
    }
  }
);

export default router;
