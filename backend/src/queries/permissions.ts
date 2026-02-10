import { runQuery, SqlParams } from './base';

/**
 * Row type for permissions queries
 */
export interface PermissionRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  resource_type: string | null;
  action: string;
  created_at: Date;
}

/**
 * Get all permissions with optional filters
 */
export async function getAllPermissions(filters?: {
  resourceType?: string;
  action?: string;
  searchQuery?: string;
}): Promise<PermissionRow[]> {
  let sql = 'SELECT * FROM permissions WHERE 1=1';
  const params: SqlParams = [];
  let paramIdx = 0;

  if (filters?.resourceType) {
    sql += ` AND resource_type = @${paramIdx}`;
    params.push(filters.resourceType);
    paramIdx++;
  }

  if (filters?.action) {
    sql += ` AND [action] = @${paramIdx}`;
    params.push(filters.action);
    paramIdx++;
  }

  if (filters?.searchQuery) {
    sql += ` AND ([key] LIKE @${paramIdx} OR [name] LIKE @${paramIdx} OR description LIKE @${paramIdx})`;
    params.push(`%${filters.searchQuery}%`);
    paramIdx++;
  }

  sql += ' ORDER BY resource_type, [action], [key]';

  return runQuery<PermissionRow[]>(sql, params);
}

/**
 * Get permission by key
 */
export async function getPermissionByKey(key: string): Promise<PermissionRow | null> {
  const rows = await runQuery<PermissionRow[]>(
    'SELECT * FROM permissions WHERE [key] = @0',
    [key]
  );
  return rows.length > 0 && rows[0] ? rows[0] : null;
}

/**
 * Get permission by ID
 */
export async function getPermissionById(id: string | number): Promise<PermissionRow | null> {
  const rows = await runQuery<PermissionRow[]>(
    'SELECT * FROM permissions WHERE id = @0',
    [id]
  );
  return rows.length > 0 && rows[0] ? rows[0] : null;
}

/**
 * Get permissions by resource type
 */
export async function getPermissionsByResourceType(resourceType: string): Promise<PermissionRow[]> {
  return runQuery<PermissionRow[]>(
    'SELECT * FROM permissions WHERE resource_type = @0 ORDER BY action, key',
    [resourceType]
  );
}

/**
 * Create new permission
 */
export async function createPermission(data: {
  key: string;
  name: string;
  description?: string | null;
  resourceType?: string | null;
  action: string;
}): Promise<string> {
  const result = await runQuery<Array<{ id: string }>>(
    `INSERT INTO permissions ([key], [name], description, resource_type, [action])
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, @4)`,
    [data.key, data.name, data.description || null, data.resourceType || null, data.action]
  );
  if (!result[0]) throw new Error('Failed to create permission');
  return result[0].id;
}

/**
 * Update permission
 */
export async function updatePermission(
  id: string | number,
  data: {
    name?: string;
    description?: string | null;
    resourceType?: string | null;
    action?: string;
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

  if (data.resourceType !== undefined) {
    updates.push(`resource_type = @${paramIdx}`);
    params.push(data.resourceType);
    paramIdx++;
  }

  if (data.action !== undefined) {
    updates.push(`[action] = @${paramIdx}`);
    params.push(data.action);
    paramIdx++;
  }

  if (updates.length === 0) return;

  params.push(id);
  await runQuery(
    `UPDATE permissions SET ${updates.join(', ')} WHERE id = @${paramIdx}`,
    params
  );
}

/**
 * Delete permission (cascade deletes handled by FK)
 */
export async function deletePermission(id: string | number): Promise<void> {
  await runQuery('DELETE FROM permissions WHERE id = @0', [id]);
}

/**
 * Get resource types (distinct values)
 */
export async function getResourceTypes(): Promise<string[]> {
  const rows = await runQuery<Array<{ resource_type: string }>>(
    'SELECT DISTINCT resource_type FROM permissions WHERE resource_type IS NOT NULL ORDER BY resource_type'
  );
  return rows.map(r => r.resource_type);
}

/**
 * Get action types (distinct values)
 */
export async function getActionTypes(): Promise<string[]> {
  const rows = await runQuery<Array<{ action: string }>>(
    'SELECT DISTINCT [action] FROM permissions ORDER BY [action]'
  );
  return rows.map(r => r.action);
}
