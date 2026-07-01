import { runQuery } from './base';

// ─── Row types ───────────────────────────────────────────────────────────────

export interface AgentGroupRow {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface AgentGroupWithCountsRow extends AgentGroupRow {
  product_count: number;
  member_count: number;
}

export interface AgentGroupProductRow {
  group_id: string;
  product_id: string;
  product_key: string;
  product_name: string;
}

export interface AgentGroupMemberRow {
  id: string;
  email: string;
  username: string | null;
  agent_number: string | null;
  kyc_status: string;
  created_at: Date;
}

export interface GroupClaimsRow {
  group_id: string;
  is_active: boolean;
  key_slug: string;
}

export interface AgentSearchRow {
  id: string;
  email: string;
  username: string | null;
  agent_number: string | null;
  kyc_status: string;
  current_group_id: string | null;
  current_group_name: string | null;
}

// ─── Read queries ─────────────────────────────────────────────────────────────

/** List all groups with product and member counts. */
export async function listGroups(): Promise<AgentGroupWithCountsRow[]> {
  return runQuery<AgentGroupWithCountsRow[]>(`
    SELECT
      ag.id,
      ag.name,
      ag.description,
      ag.is_active,
      ag.created_at,
      ag.updated_at,
      COUNT(DISTINCT agp.product_id) AS product_count,
      COUNT(DISTINCT u.id)           AS member_count
    FROM agent_groups ag
    LEFT JOIN agent_group_products agp ON agp.group_id = ag.id
    LEFT JOIN users u ON u.group_id = ag.id AND u.roles LIKE '%agent%'
    GROUP BY ag.id, ag.name, ag.description, ag.is_active, ag.created_at, ag.updated_at
    ORDER BY ag.name
  `);
}

/** Get a single group by ID. */
export async function getGroupById(groupId: string | number): Promise<AgentGroupRow[]> {
  return runQuery<AgentGroupRow[]>(
    `SELECT id, name, description, is_active, created_at, updated_at
     FROM agent_groups WHERE id = @0`,
    [groupId],
  );
}

/** Get group with its list of products. */
export async function getGroupProducts(groupId: string | number): Promise<AgentGroupProductRow[]> {
  return runQuery<AgentGroupProductRow[]>(
    `SELECT agp.group_id, agp.product_id, p.key_slug AS product_key, p.name AS product_name
     FROM agent_group_products agp
     INNER JOIN products p ON p.id = agp.product_id
     WHERE agp.group_id = @0
     ORDER BY p.name`,
    [groupId],
  );
}

/** Get all agents belonging to a group, optionally filtered by email. */
export async function getGroupMembers(
  groupId: string | number,
  offset: number,
  limit: number,
  search?: string,
): Promise<AgentGroupMemberRow[]> {
  const params: Array<string | number> = [groupId, offset, limit];
  let where = `u.group_id = @0 AND u.roles LIKE '%agent%'`;
  if (search) {
    where += ` AND u.email LIKE @${params.length}`;
    params.push(`%${search}%`);
  }
  return runQuery<AgentGroupMemberRow[]>(
    `SELECT u.id, u.email, u.username, u.agent_number, u.kyc_status, u.created_at
     FROM users u
     WHERE ${where}
     ORDER BY u.email
     OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY`,
    params,
  );
}

/** Count agents in a group, optionally filtered by email. */
export async function countGroupMembers(groupId: string | number, search?: string): Promise<number> {
  const params: Array<string | number> = [groupId];
  let where = `group_id = @0 AND roles LIKE '%agent%'`;
  if (search) {
    where += ` AND email LIKE @${params.length}`;
    params.push(`%${search}%`);
  }
  const rows = await runQuery<Array<{ cnt: number }>>(
    `SELECT COUNT(*) AS cnt FROM users WHERE ${where}`,
    params,
  );
  return rows[0]?.cnt ?? 0;
}

/**
 * Load group claims for JWT signing — returns group_id, is_active, and all
 * allowed product key slugs for a given user (via their group_id on the users table).
 */
export async function getGroupClaimsForUser(userId: string | number): Promise<GroupClaimsRow[]> {
  return runQuery<GroupClaimsRow[]>(
    `SELECT ag.id AS group_id, ag.is_active, p.key_slug
     FROM users u
     INNER JOIN agent_groups ag ON ag.id = u.group_id
     INNER JOIN agent_group_products agp ON agp.group_id = ag.id
     INNER JOIN products p ON p.id = agp.product_id AND p.is_active = 1
     WHERE u.id = @0`,
    [userId],
  );
}

/**
 * Search all users by email prefix/substring for the add-member picker.
 * Returns up to 20 results, including their current group info (if any).
 */
export async function searchAgentUsers(term: string): Promise<AgentSearchRow[]> {
  return runQuery<AgentSearchRow[]>(
    `SELECT TOP 20
       u.id, u.email, u.username, u.agent_number, u.kyc_status,
       u.group_id AS current_group_id,
       ag.name    AS current_group_name
     FROM users u
     LEFT JOIN agent_groups ag ON ag.id = u.group_id
     WHERE u.email LIKE @0
     ORDER BY u.email`,
    [`%${term}%`],
  );
}

// ─── Write queries ────────────────────────────────────────────────────────────

/** Create a new agent group. Returns the new group ID. */
export async function createGroup(
  name: string,
  description: string | null,
): Promise<Array<{ id: string }>> {
  return runQuery<Array<{ id: string }>>(
    `INSERT INTO agent_groups (name, description, is_active)
     OUTPUT INSERTED.id
     VALUES (@0, @1, 1)`,
    [name, description],
  );
}

/** Update name, description, and/or is_active for a group. */
export async function updateGroup(
  groupId: string | number,
  fields: { name?: string; description?: string | null; isActive?: boolean },
): Promise<void> {
  const setClauses: string[] = [];
  const params: Array<string | number | boolean | null> = [];

  if (fields.name !== undefined) {
    setClauses.push(`name = @${params.length}`);
    params.push(fields.name);
  }
  if (fields.description !== undefined) {
    setClauses.push(`description = @${params.length}`);
    params.push(fields.description);
  }
  if (fields.isActive !== undefined) {
    setClauses.push(`is_active = @${params.length}`);
    params.push(fields.isActive ? 1 : 0);
  }

  if (setClauses.length === 0) return;

  setClauses.push(`updated_at = GETUTCDATE()`);
  params.push(groupId);

  await runQuery(
    `UPDATE agent_groups SET ${setClauses.join(', ')} WHERE id = @${params.length - 1}`,
    params,
  );
}

/**
 * Replace the full product set for a group.
 * Deletes all existing entries, then inserts the new product IDs.
 */
export async function setGroupProducts(
  groupId: string | number,
  productIds: Array<string | number>,
): Promise<void> {
  await runQuery(
    `DELETE FROM agent_group_products WHERE group_id = @0`,
    [groupId],
  );

  if (productIds.length === 0) return;

  const valueClauses = productIds.map((_, i) => `(@0, @${i + 1})`);
  const params: Array<string | number> = [groupId, ...productIds];

  await runQuery(
    `INSERT INTO agent_group_products (group_id, product_id) VALUES ${valueClauses.join(', ')}`,
    params,
  );
}

/** Assign a user to a group (or remove by passing null). */
export async function setUserGroup(
  userId: string | number,
  groupId: string | number | null,
): Promise<void> {
  await runQuery(
    `UPDATE users SET group_id = @0 WHERE id = @1`,
    [groupId, userId],
  );
}
