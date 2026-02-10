import { runQuery, SqlParams } from './base';

/**
 * Row type for user roles
 */
export interface UserRoleRow {
  id: string;
  user_id: string;
  role_id: string;
  role_key: string;
  role_name: string;
  granted_by: string | null;
  granted_by_email: string | null;
  granted_at: Date;
  expires_at: Date | null;
}

/**
 * Row type for user permissions
 */
export interface UserPermissionRow {
  id: string;
  user_id: string;
  permission_id: string;
  permission_key: string;
  permission_name: string;
  granted_by: string | null;
  granted_by_email: string | null;
  granted_at: Date;
  expires_at: Date | null;
}

/**
 * Row type for effective permissions
 */
export interface EffectivePermissionRow {
  permission_id: string;
  permission_key: string;
  permission_name: string;
  source: 'role' | 'direct';
  source_name: string | null;
  expires_at: Date | null;
}

/**
 * Get user roles (non-expired)
 */
export async function getUserRoles(userId: string | number): Promise<UserRoleRow[]> {
  return runQuery<UserRoleRow[]>(
    `SELECT 
       ur.id,
       ur.user_id,
       ur.role_id,
       r.[key] as role_key,
       r.[name] as role_name,
       ur.granted_by,
       u.email as granted_by_email,
       ur.granted_at,
       ur.expires_at
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     LEFT JOIN users u ON u.id = ur.granted_by
     WHERE ur.user_id = @0 AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
     ORDER BY ur.granted_at DESC`,
    [userId]
  );
}

/**
 * Get user role keys (for JWT token and backward compatibility)
 * Returns array of role key strings like ['admin', 'agent', 'user']
 */
export async function getUserRoleKeys(userId: string | number): Promise<string[]> {
  const roles = await getUserRoles(userId);
  return roles.map(r => r.role_key);
}

/**
 * Get user direct permissions (non-expired)
 */
export async function getUserDirectPermissions(userId: string | number): Promise<UserPermissionRow[]> {
  return runQuery<UserPermissionRow[]>(
    `SELECT 
       up.id,
       up.user_id,
       up.permission_id,
       p.[key] as permission_key,
       p.[name] as permission_name,
       up.granted_by,
       u.email as granted_by_email,
       up.granted_at,
       up.expires_at
     FROM user_permissions up
     INNER JOIN permissions p ON p.id = up.permission_id
     LEFT JOIN users u ON u.id = up.granted_by
     WHERE up.user_id = @0 AND (up.expires_at IS NULL OR up.expires_at > GETUTCDATE())
     ORDER BY up.granted_at DESC`,
    [userId]
  );
}

/**
 * Get all effective permissions for user (combined from roles + direct)
 */
export async function getUserEffectivePermissions(userId: string | number): Promise<EffectivePermissionRow[]> {
  return runQuery<EffectivePermissionRow[]>(
    `SELECT DISTINCT
       p.id as permission_id,
       p.[key] as permission_key,
       p.[name] as permission_name,
       CASE 
         WHEN up.id IS NOT NULL THEN 'direct'
         ELSE 'role'
       END as source,
       CASE 
         WHEN up.id IS NOT NULL THEN NULL
         ELSE r.[name]
       END as source_name,
       CASE 
         WHEN up.id IS NOT NULL THEN up.expires_at
         ELSE ur.expires_at
       END as expires_at
     FROM permissions p
     LEFT JOIN (
       SELECT DISTINCT rp.permission_id, ur.user_id, ur.expires_at, r.[name], r.id as role_id
       FROM role_permissions rp
       INNER JOIN user_roles ur ON ur.role_id = rp.role_id
       INNER JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = @0 AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
     ) ur ON ur.permission_id = p.id
     LEFT JOIN user_permissions up ON up.permission_id = p.id AND up.user_id = @0 AND (up.expires_at IS NULL OR up.expires_at > GETUTCDATE())
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id IS NOT NULL OR up.user_id IS NOT NULL
     ORDER BY p.[key]`,
    [userId]
  );
}

/**
 * Check if user has specific permission
 */
export async function hasUserPermission(
  userId: string | number,
  permissionKey: string
): Promise<boolean> {
  const result = await runQuery<Array<{ count: number }>>(
    `SELECT COUNT(*) as count
     FROM permissions p
     WHERE p.[key] = @1 AND (
       EXISTS (
         SELECT 1
         FROM role_permissions rp
         INNER JOIN user_roles ur ON ur.role_id = rp.role_id
         WHERE rp.permission_id = p.id
           AND ur.user_id = @0
           AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
       )
       OR EXISTS (
         SELECT 1
         FROM user_permissions up
         WHERE up.permission_id = p.id
           AND up.user_id = @0
           AND (up.expires_at IS NULL OR up.expires_at > GETUTCDATE())
       )
     )`,
    [userId, permissionKey]
  );

  return result[0] ? result[0].count > 0 : false;
}

/**
 * Assign role to user
 */
export async function assignRoleToUser(
  userId: string | number,
  roleId: string | number,
  grantedBy?: string | number | null,
  expiresAt?: Date | null
): Promise<void> {
  // Check if already exists
  const exists = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_roles WHERE user_id = @0 AND role_id = @1',
    [userId, roleId]
  );

  if (exists[0] && exists[0].count > 0) {
    // Update existing with new expiry if provided
    if (expiresAt !== undefined) {
      await runQuery(
        'UPDATE user_roles SET expires_at = @0 WHERE user_id = @1 AND role_id = @2',
        [expiresAt, userId, roleId]
      );
    }
    return;
  }

  await runQuery(
    'INSERT INTO user_roles (user_id, role_id, granted_by, expires_at) VALUES (@0, @1, @2, @3)',
    [userId, roleId, grantedBy || null, expiresAt || null]
  );
}

/**
 * Revoke role from user
 */
export async function revokeRoleFromUser(
  userId: string | number,
  roleId: string | number
): Promise<void> {
  await runQuery(
    'DELETE FROM user_roles WHERE user_id = @0 AND role_id = @1',
    [userId, roleId]
  );
}

/**
 * Grant permission directly to user
 */
export async function grantPermissionToUser(
  userId: string | number,
  permissionId: string | number,
  grantedBy?: string | number | null,
  expiresAt?: Date | null
): Promise<void> {
  // Check if already exists
  const exists = await runQuery<Array<{ count: number }>>(
    'SELECT COUNT(*) as count FROM user_permissions WHERE user_id = @0 AND permission_id = @1',
    [userId, permissionId]
  );

  if (exists[0] && exists[0].count > 0) {
    // Update existing with new expiry if provided
    if (expiresAt !== undefined) {
      await runQuery(
        'UPDATE user_permissions SET expires_at = @0 WHERE user_id = @1 AND permission_id = @2',
        [expiresAt, userId, permissionId]
      );
    }
    return;
  }

  await runQuery(
    'INSERT INTO user_permissions (user_id, permission_id, granted_by, expires_at) VALUES (@0, @1, @2, @3)',
    [userId, permissionId, grantedBy || null, expiresAt || null]
  );
}

/**
 * Revoke permission from user
 */
export async function revokePermissionFromUser(
  userId: string | number,
  permissionId: string | number
): Promise<void> {
  await runQuery(
    'DELETE FROM user_permissions WHERE user_id = @0 AND permission_id = @1',
    [userId, permissionId]
  );
}

/**
 * Get all users with a specific permission (through roles or direct)
 */
export async function getUsersWithPermission(permissionKey: string): Promise<Array<{
  id: string;
  email: string;
  source: string;
}>> {
  return runQuery(
    `SELECT DISTINCT 
       u.id,
       u.email,
       CASE 
         WHEN up.id IS NOT NULL THEN 'direct'
         ELSE 'role: ' + r.[name]
       END as source
     FROM users u
     LEFT JOIN user_permissions up ON up.user_id = u.id AND (up.expires_at IS NULL OR up.expires_at > GETUTCDATE())
     LEFT JOIN permissions p1 ON p1.id = up.permission_id AND p1.[key] = @0
     LEFT JOIN user_roles ur ON ur.user_id = u.id AND (ur.expires_at IS NULL OR ur.expires_at > GETUTCDATE())
     LEFT JOIN role_permissions rp ON rp.role_id = ur.role_id
     LEFT JOIN permissions p2 ON p2.id = rp.permission_id AND p2.[key] = @0
     LEFT JOIN roles r ON r.id = ur.role_id
     WHERE p1.id IS NOT NULL OR p2.id IS NOT NULL
     ORDER BY u.email`,
    [permissionKey]
  );
}

/**
 * Get expiring permissions/roles for user (within days)
 */
export async function getExpiringUserAccess(
  userId: string | number,
  withinDays: number = 7
): Promise<Array<{
  type: 'role' | 'permission';
  name: string;
  expires_at: Date;
}>> {
  const expiryDate = new Date();
  expiryDate.setDate(expiryDate.getDate() + withinDays);

  return runQuery(
    `SELECT 'role' as type, r.name, ur.expires_at
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = @0 
       AND ur.expires_at IS NOT NULL 
       AND ur.expires_at > GETUTCDATE()
       AND ur.expires_at <= @1
     UNION ALL
     SELECT 'permission' as type, p.name, up.expires_at
     FROM user_permissions up
     INNER JOIN permissions p ON p.id = up.permission_id
     WHERE up.user_id = @0 
       AND up.expires_at IS NOT NULL 
       AND up.expires_at > GETUTCDATE()
       AND up.expires_at <= @1
     ORDER BY expires_at`,
    [userId, expiryDate]
  );
}
