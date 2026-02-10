import { runQuery, SqlParams } from './base';

/**
 * Row type for resource permissions
 */
export interface ResourcePermissionRow {
  id: string;
  user_id: string;
  resource_type: string;
  resource_id: string;
  permission_id: string;
  permission_key: string;
  permission_name: string;
  granted_by: string | null;
  granted_by_email: string | null;
  granted_at: Date;
  expires_at: Date | null;
}

/**
 * Get resource permissions for a user and resource
 */
export async function getResourcePermissions(
  userId: string | number,
  resourceType: string,
  resourceId: string | number
): Promise<ResourcePermissionRow[]> {
  return runQuery<ResourcePermissionRow[]>(
    `SELECT 
       rp.id,
       rp.user_id,
       rp.resource_type,
       rp.resource_id,
       rp.permission_id,
       p.[key] as permission_key,
       p.[name] as permission_name,
       rp.granted_by,
       u.email as granted_by_email,
       rp.granted_at,
       rp.expires_at
     FROM resource_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     LEFT JOIN users u ON u.id = rp.granted_by
     WHERE rp.user_id = @0 
       AND rp.resource_type = @1 
       AND rp.resource_id = @2
       AND (rp.expires_at IS NULL OR rp.expires_at > GETUTCDATE())
     ORDER BY rp.granted_at DESC`,
    [userId, resourceType, resourceId]
  );
}

/**
 * Check if user has resource-specific permission
 */
export async function hasResourcePermission(
  userId: string | number,
  permissionKey: string,
  resourceType: string,
  resourceId: string | number
): Promise<boolean> {
  const result = await runQuery<Array<{ count: number }>>(
    `SELECT COUNT(*) as count
     FROM resource_permissions rp
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.user_id = @0
       AND p.[key] = @1
       AND rp.resource_type = @2
       AND rp.resource_id = @3
       AND (rp.expires_at IS NULL OR rp.expires_at > GETUTCDATE())`,
    [userId, permissionKey, resourceType, resourceId]
  );

  return result[0] ? result[0].count > 0 : false;
}

/**
 * Grant resource-specific permission
 */
export async function grantResourcePermission(data: {
  userId: string | number;
  resourceType: string;
  resourceId: string | number;
  permissionId: string | number;
  grantedBy?: string | number | null;
  expiresAt?: Date | null;
}): Promise<void> {
  // Check if already exists
  const exists = await runQuery<Array<{ count: number }>>(
    `SELECT COUNT(*) as count 
     FROM resource_permissions 
     WHERE user_id = @0 
       AND resource_type = @1 
       AND resource_id = @2 
       AND permission_id = @3`,
    [data.userId, data.resourceType, data.resourceId, data.permissionId]
  );

  if (exists[0] && exists[0].count > 0) {
    // Update existing with new expiry if provided
    if (data.expiresAt !== undefined) {
      await runQuery(
        `UPDATE resource_permissions 
         SET expires_at = @0 
         WHERE user_id = @1 
           AND resource_type = @2 
           AND resource_id = @3 
           AND permission_id = @4`,
        [data.expiresAt, data.userId, data.resourceType, data.resourceId, data.permissionId]
      );
    }
    return;
  }

  await runQuery(
    `INSERT INTO resource_permissions (user_id, resource_type, resource_id, permission_id, granted_by, expires_at)
     VALUES (@0, @1, @2, @3, @4, @5)`,
    [
      data.userId,
      data.resourceType,
      data.resourceId,
      data.permissionId,
      data.grantedBy || null,
      data.expiresAt || null
    ]
  );
}

/**
 * Revoke resource permission
 */
export async function revokeResourcePermission(
  userId: string | number,
  resourceType: string,
  resourceId: string | number,
  permissionId: string | number
): Promise<void> {
  await runQuery(
    `DELETE FROM resource_permissions 
     WHERE user_id = @0 
       AND resource_type = @1 
       AND resource_id = @2 
       AND permission_id = @3`,
    [userId, resourceType, resourceId, permissionId]
  );
}

/**
 * Get all users with access to a specific resource
 */
export async function getResourceAccessList(
  resourceType: string,
  resourceId: string | number
): Promise<Array<{
  user_id: string;
  user_email: string;
  permission_key: string;
  permission_name: string;
  granted_at: Date;
  expires_at: Date | null;
}>> {
  return runQuery(
    `SELECT 
       rp.user_id,
       u.email as user_email,
       p.[key] as permission_key,
       p.[name] as permission_name,
       rp.granted_at,
       rp.expires_at
     FROM resource_permissions rp
     INNER JOIN users u ON u.id = rp.user_id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.resource_type = @0 
       AND rp.resource_id = @1
       AND (rp.expires_at IS NULL OR rp.expires_at > GETUTCDATE())
     ORDER BY u.email, p.[key]`,
    [resourceType, resourceId]
  );
}

/**
 * Get all resource permissions for a user (across all resources)
 */
export async function getUserResourcePermissions(
  userId: string | number,
  resourceType?: string
): Promise<ResourcePermissionRow[]> {
  let sql = `
    SELECT 
      rp.id,
      rp.user_id,
      rp.resource_type,
      rp.resource_id,
      rp.permission_id,
      p.[key] as permission_key,
      p.[name] as permission_name,
      rp.granted_by,
      u.email as granted_by_email,
      rp.granted_at,
      rp.expires_at
    FROM resource_permissions rp
    INNER JOIN permissions p ON p.id = rp.permission_id
    LEFT JOIN users u ON u.id = rp.granted_by
    WHERE rp.user_id = @0
      AND (rp.expires_at IS NULL OR rp.expires_at > GETUTCDATE())
  `;

  const params: SqlParams = [userId];

  if (resourceType) {
    sql += ' AND rp.resource_type = @1';
    params.push(resourceType);
  }

  sql += ' ORDER BY rp.resource_type, rp.resource_id, rp.granted_at DESC';

  return runQuery<ResourcePermissionRow[]>(sql, params);
}

/**
 * Revoke all resource permissions for a user on a specific resource
 */
export async function revokeAllResourcePermissions(
  userId: string | number,
  resourceType: string,
  resourceId: string | number
): Promise<void> {
  await runQuery(
    `DELETE FROM resource_permissions 
     WHERE user_id = @0 
       AND resource_type = @1 
       AND resource_id = @2`,
    [userId, resourceType, resourceId]
  );
}

/**
 * Revoke all resource permissions for a resource (when deleting resource)
 */
export async function revokeAllAccessToResource(
  resourceType: string,
  resourceId: string | number
): Promise<void> {
  await runQuery(
    `DELETE FROM resource_permissions 
     WHERE resource_type = @0 
       AND resource_id = @1`,
    [resourceType, resourceId]
  );
}

/**
 * Get expiring resource permissions (within days)
 */
export async function getExpiringResourcePermissions(
  withinDays: number = 7
): Promise<Array<{
  user_id: string;
  user_email: string;
  resource_type: string;
  resource_id: string;
  permission_key: string;
  expires_at: Date;
}>> {
  const expiryDate = new Date();
  expiryDate.setDate(expiryDate.getDate() + withinDays);

  return runQuery(
    `SELECT 
       rp.user_id,
       u.email as user_email,
       rp.resource_type,
       rp.resource_id,
       p.[key] as permission_key,
       rp.expires_at
     FROM resource_permissions rp
     INNER JOIN users u ON u.id = rp.user_id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.expires_at IS NOT NULL 
       AND rp.expires_at > GETUTCDATE()
       AND rp.expires_at <= @0
     ORDER BY rp.expires_at, u.email`,
    [expiryDate]
  );
}
