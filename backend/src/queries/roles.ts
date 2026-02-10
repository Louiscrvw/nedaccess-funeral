import { runQuery, SqlParams } from './base';
import { PermissionRow } from './permissions';

/**
 * Row type for roles queries
 */
export interface RoleRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Row type for role with permission count
 */
export interface RoleWithCountRow extends RoleRow {
  permission_count: number;
  user_count: number;
}

/**
 * Get all roles
 */
export async function getAllRoles(): Promise<RoleRow[]> {
  return runQuery<RoleRow[]>(
    'SELECT * FROM roles ORDER BY is_system_role DESC, [name]',
    []
  );
}

/**
 * Get all roles with counts
 */
export async function getAllRolesWithCounts(): Promise<RoleWithCountRow[]> {
  return runQuery<RoleWithCountRow[]>(
    `SELECT 
       r.*,
       (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_id = r.id) as permission_count,
       (SELECT COUNT(*) FROM user_roles ur WHERE ur.role_id = r.id AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())) as user_count
     FROM roles r
     ORDER BY r.is_system_role DESC, r.[name]`,
    []
  );
}

/**
 * Get role by ID
 */
export async function getRoleById(roleId: string | number): Promise<RoleRow | null> {
  const rows = await runQuery<RoleRow[]>(
    'SELECT * FROM roles WHERE id = @0',
    [roleId]
  );
  return rows.length > 0 && rows[0] ? rows[0] : null;
}

/**
 * Get role by key
 */
export async function getRoleByKey(key: string): Promise<RoleRow | null> {
  const rows = await runQuery<RoleRow[]>(
    'SELECT * FROM roles WHERE [key] = @0',
    [key]
  );
  return rows.length > 0 && rows[0] ? rows[0] : null;
}

/**
 * Get permissions for a role
 */
export async function getRolePermissions(roleId: string | number): Promise<PermissionRow[]> {
  return runQuery<PermissionRow[]>(
    `SELECT p.*
     FROM role_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = @0
     ORDER BY p.resource_type, p.[action], p.[key]`,
    [roleId]
  );
}

/**
 * Create new role
 */
export async function createRole(data: {
  key: string;
  name: string;
  description?: string | null;
  isSystemRole?: boolean;
}): Promise<string> {
  const result = await runQuery<Array<{ id: string }>>(
    `INSERT INTO roles ([key], [name], description, is_system_role)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3)`,
    [data.key, data.name, data.description || null, data.isSystemRole ? 1 : 0]
  );
  if (!result[0]) throw new Error('Failed to create role');
  return result[0].id;
}

/**
 * Update role
 */
export async function updateRole(
  roleId: string | number,
  data: {
    name?: string;
    description?: string | null;
  }
): Promise<void> {
  const updates: string[] = [];
  const params: SqlParams = [];
  let paramIdx = 0;

  if (data.name !== undefined) {
    updates.push(`[name] = @${paramIdx}`);
    params.push(data.name);
    paramIdx++;
  }

  if (data.description !== undefined) {
    updates.push(`description = @${paramIdx}`);
    params.push(data.description);
    paramIdx++;
  }

  updates.push(`updated_at = GETUTCDATE()`);

  if (updates.length === 0) return;

  params.push(roleId);
  await runQuery(
    `UPDATE roles SET ${updates.join(', ')} WHERE id = @${paramIdx}`,
    params
  );
}

/**
 * Delete role (only if not system role and no users)
 */
export async function deleteRole(roleId: string | number): Promise<void> {
  // Check if system role
  const role = await getRoleById(roleId);
  if (!role) {
    throw new Error('Role not found');
  }
  if (role.is_system_role) {
    throw new Error('Cannot delete system role');
  }

  // Check if any users have this role
  const userCount = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_roles WHERE role_id = @0',
    [roleId]
  );
  if (userCount[0] && userCount[0].count > 0) {
    throw new Error('Cannot delete role with assigned users');
  }

  await runQuery('DELETE FROM roles WHERE id = @0', [roleId]);
}

/**
 * Assign permission to role
 */
export async function assignPermissionToRole(
  roleId: string | number,
  permissionId: string | number
): Promise<void> {
  // Check if already exists
  const exists = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM role_permissions WHERE role_id = @0 AND permission_id = @1',
    [roleId, permissionId]
  );

  if (exists[0] && exists[0].count > 0) {
    return; // Already assigned, idempotent
  }

  await runQuery(
    'INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)',
    [roleId, permissionId]
  );
}

/**
 * Revoke permission from role
 */
export async function revokePermissionFromRole(
  roleId: string | number,
  permissionId: string | number
): Promise<void> {
  await runQuery(
    'DELETE FROM role_permissions WHERE role_id = @0 AND permission_id = @1',
    [roleId, permissionId]
  );
}

/**
 * Bulk update role permissions
 */
export async function updateRolePermissions(
  roleId: string | number,
  permissionIds: Array<string | number>
): Promise<void> {
  // Delete existing permissions
  await runQuery('DELETE FROM role_permissions WHERE role_id = @0', [roleId]);

  // Insert new permissions
  if (permissionIds.length > 0) {
    for (const permissionId of permissionIds) {
      await runQuery(
        'INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)',
        [roleId, permissionId]
      );
    }
  }
}

/**
 * Get users with a specific role
 */
export async function getUsersWithRole(roleId: string | number): Promise<Array<{
  id: string;
  email: string;
  granted_at: Date;
  expires_at: Date | null;
}>> {
  return runQuery(
    `SELECT 
       u.id,
       u.email,
       ur.granted_at,
       ur.expires_at
     FROM user_roles ur
     INNER JOIN users u ON u.id = ur.user_id
     WHERE ur.role_id = @0 AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
     ORDER BY u.email`,
    [roleId]
  );
}
