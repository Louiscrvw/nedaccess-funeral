import { runQuery, SqlParams } from './base';

/**
 * Row type for permission audit log
 */
export interface PermissionAuditLogRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  user_id: string;
  user_email: string;
  performed_by: string | null;
  performed_by_email: string | null;
  performed_at: Date;
  ip_address: string | null;
  details: string | null;
}

/**
 * Log permission grant
 */
export async function logPermissionGrant(
  userId: string | number,
  entityType: string,
  entityId: string | number,
  performedBy: string | number,
  ipAddress: string | null,
  details: string | null
): Promise<void> {
  await runQuery(
    `INSERT INTO permission_audit_log ([action], entity_type, entity_id, user_id, performed_by, ip_address, details)
     VALUES ('granted', @0, @1, @2, @3, @4, @5)`,
    [entityType, entityId, userId, performedBy, ipAddress, details]
  );
}

/**
 * Log permission revoke
 */
export async function logPermissionRevoke(
  userId: string | number,
  entityType: string,
  entityId: string | number,
  performedBy: string | number,
  ipAddress: string | null,
  details: string | null
): Promise<void> {
  await runQuery(
    `INSERT INTO permission_audit_log ([action], entity_type, entity_id, user_id, performed_by, ip_address, details)
     VALUES ('revoked', @0, @1, @2, @3, @4, @5)`,
    [entityType, entityId, userId, performedBy, ipAddress, details]
  );
}

/**
 * Log permission expiry (system action)
 */
export async function logPermissionExpired(
  userId: string | number,
  entityType: string,
  entityId: string | number,
  details: string | null
): Promise<void> {
  await runQuery(
    `INSERT INTO permission_audit_log ([action], entity_type, entity_id, user_id, performed_by, ip_address, details)
     VALUES ('expired', @0, @1, @2, NULL, NULL, @3)`,
    [entityType, entityId, userId, details]
  );
}

/**
 * Get permission audit log with filters
 */
export async function getPermissionAuditLog(filters?: {
  userId?: string | number;
  action?: string;
  entityType?: string;
  dateFrom?: Date;
  dateTo?: Date;
  offset?: number;
  limit?: number;
}): Promise<PermissionAuditLogRow[]> {
  let sql = `
    SELECT 
      pal.id,
      pal.[action],
      pal.entity_type,
      pal.entity_id,
      pal.user_id,
      u1.email as user_email,
      pal.performed_by,
      u2.email as performed_by_email,
      pal.performed_at,
      pal.ip_address,
      pal.details
    FROM permission_audit_log pal
    INNER JOIN users u1 ON u1.id = pal.user_id
    LEFT JOIN users u2 ON u2.id = pal.performed_by
    WHERE 1=1
  `;

  const params: SqlParams = [];
  let paramIdx = 0;

  if (filters?.userId) {
    sql += ` AND pal.user_id = @${paramIdx}`;
    params.push(filters.userId);
    paramIdx++;
  }

  if (filters?.action) {
    sql += ` AND pal.[action] = @${paramIdx}`;
    params.push(filters.action);
    paramIdx++;
  }

  if (filters?.entityType) {
    sql += ` AND pal.entity_type = @${paramIdx}`;
    params.push(filters.entityType);
    paramIdx++;
  }

  if (filters?.dateFrom) {
    sql += ` AND pal.performed_at >= @${paramIdx}`;
    params.push(filters.dateFrom);
    paramIdx++;
  }

  if (filters?.dateTo) {
    sql += ` AND pal.performed_at <= @${paramIdx}`;
    params.push(filters.dateTo);
    paramIdx++;
  }

  sql += ' ORDER BY pal.performed_at DESC';

  if (filters?.offset !== undefined) {
    sql += ` OFFSET @${paramIdx} ROWS`;
    params.push(filters.offset);
    paramIdx++;
  }

  if (filters?.limit !== undefined) {
    sql += ` FETCH NEXT @${paramIdx} ROWS ONLY`;
    params.push(filters.limit);
    paramIdx++;
  }

  return runQuery<PermissionAuditLogRow[]>(sql, params);
}

/**
 * Get user permission history
 */
export async function getUserPermissionHistory(
  userId: string | number,
  limit: number = 100
): Promise<PermissionAuditLogRow[]> {
  return runQuery<PermissionAuditLogRow[]>(
    `SELECT 
       pal.id,
       pal.[action],
       pal.entity_type,
       pal.entity_id,
       pal.user_id,
       u1.email as user_email,
       pal.performed_by,
       u2.email as performed_by_email,
       pal.performed_at,
       pal.ip_address,
       pal.details
     FROM permission_audit_log pal
     INNER JOIN users u1 ON u1.id = pal.user_id
     LEFT JOIN users u2 ON u2.id = pal.performed_by
     WHERE pal.user_id = @0
     ORDER BY pal.performed_at DESC
     OFFSET 0 ROWS
     FETCH NEXT @1 ROWS ONLY`,
    [userId, limit]
  );
}

/**
 * Get audit log count for filters
 */
export async function getAuditLogCount(filters?: {
  userId?: string | number;
  action?: string;
  entityType?: string;
  dateFrom?: Date;
  dateTo?: Date;
}): Promise<number> {
  let sql = 'SELECT COUNT(*) as count FROM permission_audit_log pal WHERE 1=1';

  const params: SqlParams = [];
  let paramIdx = 0;

  if (filters?.userId) {
    sql += ` AND pal.user_id = @${paramIdx}`;
    params.push(filters.userId);
    paramIdx++;
  }

  if (filters?.action) {
    sql += ` AND pal.[action] = @${paramIdx}`;
    params.push(filters.action);
    paramIdx++;
  }

  if (filters?.entityType) {
    sql += ` AND pal.entity_type = @${paramIdx}`;
    params.push(filters.entityType);
    paramIdx++;
  }

  if (filters?.dateFrom) {
    sql += ` AND pal.performed_at >= @${paramIdx}`;
    params.push(filters.dateFrom);
    paramIdx++;
  }

  if (filters?.dateTo) {
    sql += ` AND pal.performed_at <= @${paramIdx}`;
    params.push(filters.dateTo);
    paramIdx++;
  }

  const result = await runQuery<Array<{ count: number }>>(sql, params);
  return result[0] ? result[0].count : 0;
}

/**
 * Get recent audit log entries (last N)
 */
export async function getRecentAuditLog(limit: number = 50): Promise<PermissionAuditLogRow[]> {
  return runQuery<PermissionAuditLogRow[]>(
    `SELECT TOP (@0)
       pal.id,
       pal.[action],
       pal.entity_type,
       pal.entity_id,
       pal.user_id,
       u1.email as user_email,
       pal.performed_by,
       u2.email as performed_by_email,
       pal.performed_at,
       pal.ip_address,
       pal.details
     FROM permission_audit_log pal
     INNER JOIN users u1 ON u1.id = pal.user_id
     LEFT JOIN users u2 ON u2.id = pal.performed_by
     ORDER BY pal.performed_at DESC`,
    [limit]
  );
}

/**
 * Get audit log summary by action
 */
export async function getAuditLogSummary(
  dateFrom?: Date,
  dateTo?: Date
): Promise<Array<{
  action: string;
  count: number;
}>> {
  let sql = `
    SELECT 
      [action],
      COUNT(*) as count
    FROM permission_audit_log
    WHERE 1=1
  `;

  const params: SqlParams = [];
  let paramIdx = 0;

  if (dateFrom) {
    sql += ` AND performed_at >= @${paramIdx}`;
    params.push(dateFrom);
    paramIdx++;
  }

  if (dateTo) {
    sql += ` AND performed_at <= @${paramIdx}`;
    params.push(dateTo);
    paramIdx++;
  }

  sql += ' GROUP BY [action] ORDER BY count DESC';

  return runQuery(sql, params);
}
