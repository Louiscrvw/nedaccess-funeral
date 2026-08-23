import { runQuery, SqlParams } from './base';

// ============================================================================
// TYPES
// ============================================================================

export interface AgentProfileFieldDefinition {
  id: number;
  field_key: string;
  field_label: string;
  field_type: string;
  options_category: string | null;
  required: boolean;
  helper_text: string | null;
  display_order: number;
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface AgentProfileValue {
  id: number;
  user_id: number;
  field_key: string;
  field_value: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface CreateFieldDefinitionParams {
  field_key: string;
  field_label: string;
  field_type?: string;
  options_category?: string | null;
  required?: boolean;
  helper_text?: string | null;
  display_order?: number;
}

export interface UpdateFieldDefinitionParams {
  field_label?: string;
  field_type?: string;
  options_category?: string | null;
  required?: boolean;
  helper_text?: string | null;
  display_order?: number;
  active?: boolean;
}

// ============================================================================
// FIELD DEFINITIONS QUERIES
// ============================================================================

/**
 * Get all field definitions, optionally filtering by active status
 */
export async function getFieldDefinitions(activeOnly: boolean = true): Promise<AgentProfileFieldDefinition[]> {
  const whereClause = activeOnly ? 'WHERE active = 1' : '';
  return runQuery<AgentProfileFieldDefinition[]>(
    `SELECT id, field_key, field_label, field_type, options_category, required, helper_text, display_order, active, created_at, updated_at
     FROM agent_profile_field_definitions
     ${whereClause}
     ORDER BY display_order, field_key`
  );
}

/**
 * Get a single field definition by key
 */
export async function getFieldDefinitionByKey(key: string): Promise<AgentProfileFieldDefinition | null> {
  const rows = await runQuery<AgentProfileFieldDefinition[]>(
    `SELECT TOP 1 id, field_key, field_label, field_type, options_category, required, helper_text, display_order, active, created_at, updated_at
     FROM agent_profile_field_definitions
     WHERE field_key = @0`,
    [key]
  );
  return rows.length > 0 ? rows[0] ?? null : null;
}

/**
 * Get a single field definition by ID
 */
export async function getFieldDefinitionById(id: number): Promise<AgentProfileFieldDefinition | null> {
  const rows = await runQuery<AgentProfileFieldDefinition[]>(
    `SELECT TOP 1 id, field_key, field_label, field_type, options_category, required, helper_text, display_order, active, created_at, updated_at
     FROM agent_profile_field_definitions
     WHERE id = @0`,
    [id]
  );
  return rows.length > 0 ? rows[0] ?? null : null;
}

/**
 * Create a new field definition
 */
export async function createFieldDefinition(params: CreateFieldDefinitionParams): Promise<{ id: number }> {
  const result = await runQuery<{ id: number }[]>(
    `INSERT INTO agent_profile_field_definitions (field_key, field_label, field_type, options_category, required, helper_text, display_order)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, @4, @5, @6)`,
    [
      params.field_key,
      params.field_label,
      params.field_type ?? 'text',
      params.options_category ?? null,
      params.required ? 1 : 0,
      params.helper_text ?? null,
      params.display_order ?? 0,
    ]
  );
  const row = result[0];
  if (!row) {
    throw new Error('Failed to create field definition');
  }
  return { id: row.id };
}

/**
 * Update a field definition
 */
export async function updateFieldDefinition(id: number, params: UpdateFieldDefinitionParams): Promise<void> {
  const setClauses: string[] = [];
  const queryParams: SqlParams = [];
  let paramIndex = 0;

  if (params.field_label !== undefined) {
    setClauses.push(`field_label = @${paramIndex}`);
    queryParams.push(params.field_label);
    paramIndex++;
  }
  if (params.field_type !== undefined) {
    setClauses.push(`field_type = @${paramIndex}`);
    queryParams.push(params.field_type);
    paramIndex++;
  }
  if (params.options_category !== undefined) {
    setClauses.push(`options_category = @${paramIndex}`);
    queryParams.push(params.options_category);
    paramIndex++;
  }
  if (params.required !== undefined) {
    setClauses.push(`required = @${paramIndex}`);
    queryParams.push(params.required ? 1 : 0);
    paramIndex++;
  }
  if (params.helper_text !== undefined) {
    setClauses.push(`helper_text = @${paramIndex}`);
    queryParams.push(params.helper_text);
    paramIndex++;
  }
  if (params.display_order !== undefined) {
    setClauses.push(`display_order = @${paramIndex}`);
    queryParams.push(params.display_order);
    paramIndex++;
  }
  if (params.active !== undefined) {
    setClauses.push(`active = @${paramIndex}`);
    queryParams.push(params.active ? 1 : 0);
    paramIndex++;
  }

  if (setClauses.length === 0) {
    return; // Nothing to update
  }

  setClauses.push(`updated_at = GETUTCDATE()`);
  queryParams.push(id);

  await runQuery(
    `UPDATE agent_profile_field_definitions SET ${setClauses.join(', ')} WHERE id = @${paramIndex}`,
    queryParams
  );
}

/**
 * Soft delete a field definition (sets active = 0)
 */
export async function deleteFieldDefinition(id: number): Promise<void> {
  await runQuery(
    `UPDATE agent_profile_field_definitions SET active = 0, updated_at = GETUTCDATE() WHERE id = @0`,
    [id]
  );
}

/**
 * Hard delete a field definition
 */
export async function hardDeleteFieldDefinition(id: number): Promise<void> {
  await runQuery(`DELETE FROM agent_profile_field_definitions WHERE id = @0`, [id]);
}

// ============================================================================
// AGENT PROFILE VALUES QUERIES
// ============================================================================

/**
 * Get all profile values for a specific user
 */
export async function getAgentProfileValues(userId: number): Promise<AgentProfileValue[]> {
  return runQuery<AgentProfileValue[]>(
    `SELECT id, user_id, field_key, field_value, created_at, updated_at
     FROM agent_profile_values
     WHERE user_id = @0
     ORDER BY field_key`,
    [userId]
  );
}

/**
 * Get a single profile value for a user and field key
 */
export async function getAgentProfileValue(userId: number, fieldKey: string): Promise<AgentProfileValue | null> {
  const rows = await runQuery<AgentProfileValue[]>(
    `SELECT TOP 1 id, user_id, field_key, field_value, created_at, updated_at
     FROM agent_profile_values
     WHERE user_id = @0 AND field_key = @1`,
    [userId, fieldKey]
  );
  return rows.length > 0 ? rows[0] ?? null : null;
}

/**
 * Insert or update a profile value for a user
 */
export async function upsertAgentProfileValue(userId: number, fieldKey: string, fieldValue: string | null): Promise<void> {
  // Check if exists
  const existing = await getAgentProfileValue(userId, fieldKey);
  
  if (existing) {
    // Update
    await runQuery(
      `UPDATE agent_profile_values SET field_value = @0, updated_at = GETUTCDATE() WHERE user_id = @1 AND field_key = @2`,
      [fieldValue, userId, fieldKey]
    );
  } else {
    // Insert
    await runQuery(
      `INSERT INTO agent_profile_values (user_id, field_key, field_value) VALUES (@0, @1, @2)`,
      [userId, fieldKey, fieldValue]
    );
  }
}

/**
 * Bulk upsert profile values for a user
 */
export async function bulkUpsertAgentProfileValues(
  userId: number,
  values: Record<string, string | null>
): Promise<void> {
  for (const [fieldKey, fieldValue] of Object.entries(values)) {
    await upsertAgentProfileValue(userId, fieldKey, fieldValue);
  }
}

/**
 * Delete a profile value
 */
export async function deleteAgentProfileValue(userId: number, fieldKey: string): Promise<void> {
  await runQuery(
    `DELETE FROM agent_profile_values WHERE user_id = @0 AND field_key = @1`,
    [userId, fieldKey]
  );
}

/**
 * Get agent profile values as a key-value map (for prefill)
 */
export async function getAgentProfileForPrefill(userId: number): Promise<Record<string, string | null>> {
  const values = await getAgentProfileValues(userId);
  const map: Record<string, string | null> = {};
  for (const v of values) {
    map[v.field_key] = v.field_value;
  }
  return map;
}

/**
 * Get fixed agent details for third-party integration response.
 * Returns name, phone, email, branch from profile values; null for any unset field.
 */
export async function getAgentDetailsForIntegration(agentId: number): Promise<{
  name: string | null;
  phone: string | null;
  email: string | null;
  branch: string | null;
}> {
  const rows = await runQuery<{ field_key: string; field_value: string | null }[]>(
    `SELECT field_key, field_value FROM agent_profile_values
     WHERE user_id = @0 AND field_key IN ('consultant_name', 'consultant_phone', 'consultant_email', 'branch')`,
    [agentId]
  );
  const map: Record<string, string | null> = {};
  for (const r of rows) map[r.field_key] = r.field_value;
  return {
    name: map['consultant_name'] ?? null,
    phone: map['consultant_phone'] ?? null,
    email: map['consultant_email'] ?? null,
    branch: map['branch'] ?? null,
  };
}

/**
 * Get profile with field definitions (for profile editor)
 */
export async function getAgentProfileWithDefinitions(userId: number): Promise<{
  definitions: AgentProfileFieldDefinition[];
  values: Record<string, string | null>;
}> {
  const [definitions, profileValues] = await Promise.all([
    getFieldDefinitions(true),
    getAgentProfileValues(userId),
  ]);

  const values: Record<string, string | null> = {};
  for (const v of profileValues) {
    values[v.field_key] = v.field_value;
  }

  return { definitions, values };
}

