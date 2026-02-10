import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { z } from 'zod';
import { 
  permissions as QPermissions,
  roles as QRoles,
  userPermissions as QUserPermissions,
  resourcePermissions as QResourcePermissions,
  permissionAudit as QPermissionAudit
} from '../queries';
import { RoleService } from '../services/roleService';
import { logger } from '../utils/logger';

const router = Router();

// ========================================
// PERMISSIONS CRUD
// ========================================

/**
 * GET /admin/permissions
 * List all permissions with optional filters
 */
router.get('/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  try {
    const { resourceType, action, search } = req.query;

    const permissions = await QPermissions.getAllPermissions({
      resourceType: resourceType as string | undefined,
      action: action as string | undefined,
      searchQuery: search as string | undefined
    });

    return res.json({ permissions });
  } catch (err) {
    logger.error('Failed to list permissions', { error: err });
    return res.status(500).json({ error: 'failed_to_list_permissions' });
  }
});

/**
 * POST /admin/permissions
 * Create new permission
 */
router.post('/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    key: z.string().min(1).max(100).regex(/^[a-z0-9_.]+$/),
    name: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    resourceType: z.string().max(50).optional(),
    action: z.string().min(1).max(50)
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  try {
    const permissionId = await QPermissions.createPermission(body.data);
    return res.status(201).json({ id: permissionId });
  } catch (err: any) {
    logger.error('Failed to create permission', { error: err, body: req.body });
    if (err.message?.includes('duplicate') || err.message?.includes('UNIQUE')) {
      return res.status(409).json({ error: 'permission_already_exists' });
    }
    return res.status(500).json({ error: 'failed_to_create_permission' });
  }
});

/**
 * PUT /admin/permissions/:id
 * Update permission
 */
router.put('/permissions/:id', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    name: z.string().min(1).max(200).optional(),
    description: z.string().max(500).optional(),
    resourceType: z.string().max(50).optional(),
    action: z.string().min(1).max(50).optional()
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    await QPermissions.updatePermission(id, body.data);
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to update permission', { error: err, id: req.params.id });
    return res.status(500).json({ error: 'failed_to_update_permission' });
  }
});

/**
 * DELETE /admin/permissions/:id
 * Delete permission
 */
router.delete('/permissions/:id', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    await QPermissions.deletePermission(id);
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to delete permission', { error: err, id });
    return res.status(500).json({ error: 'failed_to_delete_permission' });
  }
});

// ========================================
// ROLES CRUD
// ========================================

/**
 * GET /admin/roles
 * List all roles with counts
 */
router.get('/roles', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  try {
    const roles = await QRoles.getAllRolesWithCounts();
    return res.json({ roles });
  } catch (err) {
    logger.error('Failed to list roles', { error: err });
    return res.status(500).json({ error: 'failed_to_list_roles' });
  }
});

/**
 * GET /admin/roles/:id
 * Get role details with permissions
 */
router.get('/roles/:id', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    const role = await QRoles.getRoleById(id);
    if (!role) {
      return res.status(404).json({ error: 'role_not_found' });
    }

    const permissions = await QRoles.getRolePermissions(id);
    const users = await QRoles.getUsersWithRole(id);

    return res.json({ role, permissions, users });
  } catch (err) {
    logger.error('Failed to get role', { error: err, id: req.params.id });
    return res.status(500).json({ error: 'failed_to_get_role' });
  }
});

/**
 * POST /admin/roles
 * Create new role
 */
router.post('/roles', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    key: z.string().min(1).max(50).regex(/^[a-z0-9_]+$/),
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional()
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  try {
    const roleId = await RoleService.createRole(
      body.data,
      (req as any).user.id,
      req.ip || 'unknown'
    );
    return res.status(201).json({ id: roleId });
  } catch (err: any) {
    logger.error('Failed to create role', { error: err, body: req.body });
    if (err.message?.includes('already exists')) {
      return res.status(409).json({ error: 'role_already_exists' });
    }
    return res.status(500).json({ error: 'failed_to_create_role' });
  }
});

/**
 * PUT /admin/roles/:id
 * Update role
 */
router.put('/roles/:id', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional()
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    await QRoles.updateRole(id, body.data);
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to update role', { error: err, id: req.params.id });
    return res.status(500).json({ error: 'failed_to_update_role' });
  }
});

/**
 * DELETE /admin/roles/:id
 * Delete role (only if not system role and no users)
 */
router.delete('/roles/:id', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    await RoleService.deleteRole(
      id,
      (req as any).user.id,
      req.ip || 'unknown'
    );
    return res.json({ ok: true });
  } catch (err: any) {
    logger.error('Failed to delete role', { error: err, id: req.params.id });
    return res.status(400).json({ error: err.message || 'failed_to_delete_role' });
  }
});

// ========================================
// ROLE PERMISSIONS
// ========================================

/**
 * GET /admin/roles/:id/permissions
 * Get permissions for a role
 */
router.get('/roles/:id/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    const permissions = await QRoles.getRolePermissions(id);
    return res.json({ permissions });
  } catch (err) {
    logger.error('Failed to get role permissions', { error: err, id: req.params.id });
    return res.status(500).json({ error: 'failed_to_get_role_permissions' });
  }
});

/**
 * PUT /admin/roles/:id/permissions
 * Bulk update role permissions
 */
router.put('/roles/:id/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    permissionIds: z.array(z.union([z.string(), z.number()]))
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const id = req.params.id;
  if (!id) {
    return res.status(400).json({ error: 'missing_id' });
  }

  try {
    await RoleService.updateRolePermissions(
      id,
      body.data.permissionIds,
      (req as any).user.id,
      req.ip || 'unknown'
    );
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to update role permissions', { error: err, id: req.params.id });
    return res.status(500).json({ error: 'failed_to_update_role_permissions' });
  }
});

// ========================================
// USER ROLES
// ========================================

/**
 * GET /admin/users/:userId/roles
 * Get user's roles
 */
router.get('/users/:userId/roles', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    const roles = await QUserPermissions.getUserRoles(userId);
    return res.json({ roles });
  } catch (err) {
    logger.error('Failed to get user roles', { error: err, userId: req.params.userId });
    return res.status(500).json({ error: 'failed_to_get_user_roles' });
  }
});

/**
 * POST /admin/users/:userId/roles
 * Assign role to user
 */
router.post('/users/:userId/roles', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    roleKey: z.string().min(1),
    expiresAt: z.string().datetime().optional()
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    await RoleService.assignRole(
      userId,
      body.data.roleKey,
      (req as any).user.id,
      req.ip || 'unknown',
      {
        expiresAt: body.data.expiresAt ? new Date(body.data.expiresAt) : undefined
      }
    );
    return res.status(201).json({ ok: true });
  } catch (err: any) {
    logger.error('Failed to assign role', { error: err, userId: req.params.userId });
    return res.status(400).json({ error: err.message || 'failed_to_assign_role' });
  }
});

/**
 * DELETE /admin/users/:userId/roles/:roleId
 * Revoke role from user
 */
router.delete('/users/:userId/roles/:roleId', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  const roleId = req.params.roleId;
  if (!userId || !roleId) {
    return res.status(400).json({ error: 'missing_parameters' });
  }

  try {
    // Get role to get its key
    const role = await QRoles.getRoleById(roleId);
    if (!role) {
      return res.status(404).json({ error: 'role_not_found' });
    }

    await RoleService.revokeRole(
      userId,
      role.key,
      (req as any).user.id,
      req.ip || 'unknown'
    );
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to revoke role', { error: err, userId: req.params.userId, roleId: req.params.roleId });
    return res.status(500).json({ error: 'failed_to_revoke_role' });
  }
});

// ========================================
// USER PERMISSIONS (Direct)
// ========================================

/**
 * GET /admin/users/:userId/permissions
 * Get user's direct permissions
 */
router.get('/users/:userId/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    const permissions = await QUserPermissions.getUserDirectPermissions(userId);
    return res.json({ permissions });
  } catch (err) {
    logger.error('Failed to get user permissions', { error: err, userId: req.params.userId });
    return res.status(500).json({ error: 'failed_to_get_user_permissions' });
  }
});

/**
 * POST /admin/users/:userId/permissions
 * Grant permission directly to user
 */
router.post('/users/:userId/permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const schema = z.object({
    permissionKey: z.string().min(1),
    expiresAt: z.string().datetime().optional()
  });

  const body = schema.safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    await RoleService.grantPermission(
      userId,
      body.data.permissionKey,
      (req as any).user.id,
      req.ip || 'unknown',
      {
        expiresAt: body.data.expiresAt ? new Date(body.data.expiresAt) : undefined
      }
    );
    return res.status(201).json({ ok: true });
  } catch (err: any) {
    logger.error('Failed to grant permission', { error: err, userId: req.params.userId });
    return res.status(400).json({ error: err.message || 'failed_to_grant_permission' });
  }
});

/**
 * DELETE /admin/users/:userId/permissions/:permissionId
 * Revoke permission from user
 */
router.delete('/users/:userId/permissions/:permissionId', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  const permissionId = req.params.permissionId;
  if (!userId || !permissionId) {
    return res.status(400).json({ error: 'missing_parameters' });
  }

  try {
    // Get permission to get its key
    const permission = await QPermissions.getPermissionById(permissionId);
    if (!permission) {
      return res.status(404).json({ error: 'permission_not_found' });
    }

    await RoleService.revokePermission(
      userId,
      permission.key,
      (req as any).user.id,
      req.ip || 'unknown'
    );
    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to revoke permission', { error: err, userId: req.params.userId, permissionId: req.params.permissionId });
    return res.status(500).json({ error: 'failed_to_revoke_permission' });
  }
});

/**
 * GET /admin/users/:userId/effective-permissions
 * Get all effective permissions for user (combined from roles + direct)
 */
router.get('/users/:userId/effective-permissions', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    const permissions = await QUserPermissions.getUserEffectivePermissions(userId);
    return res.json({ permissions });
  } catch (err) {
    logger.error('Failed to get effective permissions', { error: err, userId });
    return res.status(500).json({ error: 'failed_to_get_effective_permissions' });
  }
});

// ========================================
// PERMISSION AUDIT LOG
// ========================================

/**
 * GET /admin/permissions/audit
 * Get permission audit log with filters
 */
router.get('/permissions/audit', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  try {
    const { userId, action, entityType, dateFrom, dateTo, offset, limit } = req.query;

    const filters: any = {};
    if (userId) filters.userId = userId;
    if (action) filters.action = action;
    if (entityType) filters.entityType = entityType;
    if (dateFrom) filters.dateFrom = new Date(dateFrom as string);
    if (dateTo) filters.dateTo = new Date(dateTo as string);
    if (offset) filters.offset = parseInt(offset as string, 10);
    if (limit) filters.limit = parseInt(limit as string, 10);

    const auditLog = await QPermissionAudit.getPermissionAuditLog(filters);
    const total = await QPermissionAudit.getAuditLogCount(filters);

    return res.json({ auditLog, total });
  } catch (err) {
    logger.error('Failed to get audit log', { error: err });
    return res.status(500).json({ error: 'failed_to_get_audit_log' });
  }
});

/**
 * GET /admin/users/:userId/permission-history
 * Get permission history for specific user
 */
router.get('/users/:userId/permission-history', requireAuth, requirePermission('users.manage'), async (req: Request, res: Response) => {
  const userId = req.params.userId;
  if (!userId) {
    return res.status(400).json({ error: 'missing_user_id' });
  }

  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const history = await QPermissionAudit.getUserPermissionHistory(userId, limit);
    return res.json({ history });
  } catch (err) {
    logger.error('Failed to get user permission history', { error: err, userId: req.params.userId });
    return res.status(500).json({ error: 'failed_to_get_permission_history' });
  }
});

export default router;
