import { roles, userPermissions, permissionAudit } from '../queries';
import { PermissionService } from './permissionService';

/**
 * Role Service
 * 
 * Role management with:
 * - Validation logic
 * - Audit logging for all changes
 * - Automatic cache invalidation
 */
export class RoleService {
  /**
   * Assign role to user with validation and audit logging
   */
  static async assignRole(
    userId: string | number,
    roleKey: string,
    grantedBy: string | number,
    ipAddress: string,
    options?: { expiresAt?: Date }
  ): Promise<void> {
    // Get role
    const role = await roles.getRoleByKey(roleKey);
    if (!role) {
      throw new Error(`Role '${roleKey}' not found`);
    }

    // Assign role
    await userPermissions.assignRoleToUser(
      userId,
      role.id,
      grantedBy,
      options?.expiresAt
    );

    // Audit log
    await permissionAudit.logPermissionGrant(
      String(userId),
      'role',
      role.id,
      String(grantedBy),
      ipAddress,
      JSON.stringify({
        role_key: roleKey,
        role_name: role.name,
        expires_at: options?.expiresAt ? options.expiresAt.toISOString() : null
      })
    );

    // Invalidate cache
    PermissionService.clearUserCache(userId);
  }

  /**
   * Revoke role from user with audit logging
   */
  static async revokeRole(
    userId: string | number,
    roleKey: string,
    performedBy: string | number,
    ipAddress: string
  ): Promise<void> {
    // Get role
    const role = await roles.getRoleByKey(roleKey);
    if (!role) {
      throw new Error(`Role '${roleKey}' not found`);
    }

    // Revoke role
    await userPermissions.revokeRoleFromUser(userId, role.id);

    // Audit log
    await permissionAudit.logPermissionRevoke(
      String(userId),
      'role',
      role.id,
      String(performedBy),
      ipAddress,
      JSON.stringify({
        role_key: roleKey,
        role_name: role.name
      })
    );

    // Invalidate cache
    PermissionService.clearUserCache(userId);
  }

  /**
   * Grant permission directly to user with audit logging
   */
  static async grantPermission(
    userId: string | number,
    permissionKey: string,
    grantedBy: string | number,
    ipAddress: string,
    options?: { expiresAt?: Date }
  ): Promise<void> {
    // Get permission
    const { permissions: permissionsQuery } = await import('../queries');
    const permission = await permissionsQuery.getPermissionByKey(permissionKey);
    if (!permission) {
      throw new Error(`Permission '${permissionKey}' not found`);
    }

    // Grant permission
    await userPermissions.grantPermissionToUser(
      userId,
      permission.id,
      grantedBy,
      options?.expiresAt
    );

    // Audit log
    await permissionAudit.logPermissionGrant(
      String(userId),
      'permission',
      permission.id,
      String(grantedBy),
      ipAddress,
      JSON.stringify({
        permission_key: permissionKey,
        permission_name: permission.name,
        expires_at: options?.expiresAt ? options.expiresAt.toISOString() : null
      })
    );

    // Invalidate cache
    PermissionService.clearUserCache(userId);
  }

  /**
   * Revoke permission from user with audit logging
   */
  static async revokePermission(
    userId: string | number,
    permissionKey: string,
    performedBy: string | number,
    ipAddress: string
  ): Promise<void> {
    // Get permission
    const { permissions: permissionsQuery } = await import('../queries');
    const permission = await permissionsQuery.getPermissionByKey(permissionKey);
    if (!permission) {
      throw new Error(`Permission '${permissionKey}' not found`);
    }

    // Revoke permission
    await userPermissions.revokePermissionFromUser(userId, permission.id);

    // Audit log
    await permissionAudit.logPermissionRevoke(
      String(userId),
      'permission',
      permission.id,
      String(performedBy),
      ipAddress,
      JSON.stringify({
        permission_key: permissionKey,
        permission_name: permission.name
      })
    );

    // Invalidate cache
    PermissionService.clearUserCache(userId);
  }

  /**
   * Update role permissions (bulk operation)
   * Invalidates cache for all users with this role
   */
  static async updateRolePermissions(
    roleId: string | number,
    permissionIds: Array<string | number>,
    performedBy: string | number,
    ipAddress: string
  ): Promise<void> {
    // Get role
    const role = await roles.getRoleById(roleId);
    if (!role) {
      throw new Error('Role not found');
    }

    // Update permissions
    await roles.updateRolePermissions(roleId, permissionIds);

    // Audit log (log as single bulk update)
    await permissionAudit.logPermissionGrant(
      String(performedBy), // Performer is the "subject" for role permission updates
      'role',
      roleId,
      String(performedBy),
      ipAddress,
      JSON.stringify({
        action: 'bulk_update',
        role_key: role.key,
        role_name: role.name,
        permission_count: permissionIds.length
      })
    );

    // Invalidate cache for all users with this role
    PermissionService.clearRoleCache(role.key);
  }

  /**
   * Validate if role can be deleted
   * Returns true if role can be deleted, false otherwise
   */
  static async canDeleteRole(roleId: string | number): Promise<{
    canDelete: boolean;
    reason?: string;
  }> {
    const role = await roles.getRoleById(roleId);
    if (!role) {
      return { canDelete: false, reason: 'Role not found' };
    }

    if (role.is_system_role) {
      return { canDelete: false, reason: 'Cannot delete system role' };
    }

    // Check if any users have this role
    const users = await roles.getUsersWithRole(roleId);
    if (users.length > 0) {
      return {
        canDelete: false,
        reason: `Cannot delete role with ${users.length} assigned user(s)`
      };
    }

    return { canDelete: true };
  }

  /**
   * Delete role with validation
   */
  static async deleteRole(
    roleId: string | number,
    performedBy: string | number,
    ipAddress: string
  ): Promise<void> {
    const validation = await this.canDeleteRole(roleId);
    if (!validation.canDelete) {
      throw new Error(validation.reason || 'Cannot delete role');
    }

    const role = await roles.getRoleById(roleId);
    if (!role) {
      throw new Error('Role not found');
    }

    // Delete role
    await roles.deleteRole(roleId);

    // Audit log
    await permissionAudit.logPermissionRevoke(
      String(performedBy),
      'role',
      roleId,
      String(performedBy),
      ipAddress,
      JSON.stringify({
        action: 'deleted',
        role_key: role.key,
        role_name: role.name
      })
    );

    // Invalidate cache
    PermissionService.clearRoleCache(role.key);
  }

  /**
   * Create new role
   */
  static async createRole(
    data: {
      key: string;
      name: string;
      description?: string;
    },
    performedBy: string | number,
    ipAddress: string
  ): Promise<string> {
    // Validate key format (lowercase, alphanumeric + underscore)
    if (!/^[a-z0-9_]+$/.test(data.key)) {
      throw new Error('Role key must be lowercase alphanumeric with underscores');
    }

    // Check if role already exists
    const existing = await roles.getRoleByKey(data.key);
    if (existing) {
      throw new Error(`Role '${data.key}' already exists`);
    }

    // Create role
    const roleId = await roles.createRole({
      key: data.key,
      name: data.name,
      description: data.description,
      isSystemRole: false
    });

    // Audit log
    await permissionAudit.logPermissionGrant(
      String(performedBy),
      'role',
      roleId,
      String(performedBy),
      ipAddress,
      JSON.stringify({
        action: 'created',
        role_key: data.key,
        role_name: data.name
      })
    );

    return roleId;
  }
}
