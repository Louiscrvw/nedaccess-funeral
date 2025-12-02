import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get agent application by ID
 * @param applicationId - Application ID
 * @returns Application row with id and status
 */
export async function getAgentApplicationById(applicationId: number | string) {
  return runQuery<any>(
    'SELECT id, status FROM agent_applications WHERE id = @0',
    [applicationId]
  );
}

/**
 * Get agent application answers
 * @param applicationId - Application ID
 * @returns Array of answer rows with field_key and field_value
 */
export async function getAgentApplicationAnswers(applicationId: number | string) {
  return runQuery<any>(
    'SELECT field_key, field_value FROM agent_application_answers WHERE application_id = @0',
    [applicationId]
  );
}

/**
 * Get agent application with client and product info
 * @param applicationId - Application ID
 * @param userId - Optional user ID for access control
 * @param isAdminOrOps - Whether user is admin/ops (bypasses ownership check)
 * @returns Application row with client and product details
 */
export async function getAgentApplicationWithDetails(
  applicationId: number | string,
  userId?: number | string,
  isAdminOrOps: boolean = false
) {
  const whereClause = isAdminOrOps 
    ? 'WHERE aa.id = @0'
    : 'WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1';
  
  const params: (string | number)[] = isAdminOrOps ? [applicationId] : [applicationId, userId!];
  
  return runQuery<any>(
    `SELECT 
       aa.id,
       aa.status,
       aa.submitted_at,
       aa.created_at,
       aa.updated_at,
       aa.notes,
       u.id as client_id,
       u.email as client_email,
       u.cell_phone as client_phone,
       p.id as product_id,
       p.name as product_name,
       p.key_slug as product_key
     FROM agent_applications aa
     JOIN users u ON u.id = aa.client_id
     JOIN products p ON p.id = aa.product_id
     ${whereClause}`,
    params
  );
}

/**
 * List agent applications for a specific agent
 * @param agentId - Agent user ID
 * @returns Array of application rows with client and product info
 */
export async function listAgentApplicationsByAgentId(agentId: number | string) {
  return runQuery<any>(
    `SELECT 
       aa.id,
       aa.status,
       aa.submitted_at,
       aa.created_at,
       aa.updated_at,
       u.email as client_email,
       u.cell_phone as client_phone,
       i.first_name as client_first_name,
       i.last_name as client_last_name,
       p.name as product_name,
       p.key_slug as product_key
     FROM agent_applications aa
     JOIN users u ON u.id = aa.client_id
     LEFT JOIN identities i ON i.user_id = aa.client_id
     JOIN products p ON p.id = aa.product_id
     WHERE aa.agent_id = @0
     ORDER BY aa.created_at DESC`,
    [agentId]
  );
}

/**
 * Create agent application
 * @param params - Application creation parameters
 * @param runner - Optional query runner for transactions
 * @returns Created application ID
 */
export async function createAgentApplication(params: {
  agentId: number | string;
  clientId: number | string;
  productId: number | string;
  formDefinitionId: number | string;
}, runner?: QueryRunner) {
  return runQuery<any>(
    `INSERT INTO agent_applications (agent_id, client_id, product_id, form_definition_id, status)
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, 'DRAFT')`,
    [params.agentId, params.clientId, params.productId, params.formDefinitionId],
    runner
  );
}

/**
 * Update agent application
 * @param applicationId - Application ID
 * @param agentId - Agent ID for ownership verification
 * @param updates - Fields to update
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateAgentApplication(
  applicationId: number | string,
  agentId: number | string,
  updates: {
    status?: string;
    notes?: string;
  },
  runner?: QueryRunner
) {
  const fields: string[] = [];
  const values: SqlParams = [];
  let paramIndex = 0;
  
  if (updates.status !== undefined) {
    fields.push(`status = @${paramIndex}`);
    values.push(updates.status);
    paramIndex++;
    
    if (updates.status === 'SUBMITTED') {
      fields.push(`submitted_at = GETUTCDATE()`);
    }
  }
  
  if (updates.notes !== undefined) {
    fields.push(`notes = @${paramIndex}`);
    values.push(updates.notes);
    paramIndex++;
  }
  
  if (fields.length === 0) return Promise.resolve([]);
  
  fields.push(`updated_at = GETUTCDATE()`);
  values.push(applicationId, agentId);
  
  return runQuery<any>(
    `UPDATE agent_applications SET ${fields.join(', ')} WHERE id = @${paramIndex} AND agent_id = @${paramIndex + 1}`,
    values,
    runner
  );
}

/**
 * Get agent application for update verification
 * @param applicationId - Application ID
 * @param agentId - Agent ID for ownership verification
 * @returns Application row with id, status, and product_id
 */
export async function getAgentApplicationForUpdate(
  applicationId: number | string,
  agentId: number | string
) {
  return runQuery<any>(
    `SELECT TOP 1 aa.id, aa.status, aa.product_id 
     FROM agent_applications aa
     JOIN users u ON u.id = aa.client_id
     WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1`,
    [applicationId, agentId]
  );
}

/**
 * Delete agent application answers
 * @param applicationId - Application ID
 * @param runner - Optional query runner for transactions
 * @returns Deleted row count
 */
export async function deleteAgentApplicationAnswers(
  applicationId: number | string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'DELETE FROM agent_application_answers WHERE application_id = @0',
    [applicationId],
    runner
  );
}

/**
 * Insert agent application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertAgentApplicationAnswer(
  applicationId: number | string,
  fieldKey: string,
  fieldValue: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'INSERT INTO agent_application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
    [applicationId, fieldKey, fieldValue],
    runner
  );
}

/**
 * Delete agent application
 * @param applicationId - Application ID
 * @returns Deleted row count
 */
export async function deleteAgentApplication(applicationId: number | string) {
  return runQuery<any>(
    'DELETE FROM agent_applications WHERE id = @0',
    [applicationId]
  );
}

/**
 * Get agent application status (for workflow/status checks)
 * Note: This does NOT include answers column - answers are in separate table
 * @param applicationId - Application ID
 * @param runner - Optional query runner for transactions
 * @returns Application row with status
 */
export async function getAgentApplicationStatus(
  applicationId: number | string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'SELECT status FROM agent_applications WHERE id = @0',
    [applicationId],
    runner
  );
}

/**
 * Get agent application with form definition schema
 * @param applicationId - Application ID
 * @param userId - Optional user ID for access control
 * @param isAdminOrOps - Whether user is admin/ops (bypasses ownership check)
 * @returns Application row with client, product, and form definition details
 */
export async function getAgentApplicationWithFormDefinition(
  applicationId: number | string,
  userId?: number | string,
  isAdminOrOps: boolean = false
) {
  const whereClause = isAdminOrOps 
    ? 'WHERE aa.id = @0'
    : 'WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1';
  
  const params: (string | number)[] = isAdminOrOps ? [applicationId] : [applicationId, userId!];
  
  return runQuery<any>(
    `SELECT 
       aa.id,
       aa.status,
       aa.submitted_at,
       aa.rejection_reason,
       aa.notes,
       aa.created_at,
       aa.updated_at,
       u.email as client_email,
       u.cell_phone as client_phone,
       p.name as product_name,
       p.key_slug as product_key,
       afd.json_schema
     FROM agent_applications aa
     JOIN users u ON u.id = aa.client_id
     JOIN products p ON p.id = aa.product_id
     LEFT JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
     ${whereClause}`,
    params
  );
}

/**
 * Get agent application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param runner - Optional query runner for transactions
 * @returns Section answer row
 */
export async function getAgentApplicationSectionAnswer(
  applicationId: number | string,
  sectionKey: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'SELECT id, section_data FROM agent_application_section_answers WHERE application_id = @0 AND section_key = @1',
    [applicationId, sectionKey],
    runner
  );
}

/**
 * Update agent application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionData - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateAgentApplicationSectionAnswer(
  applicationId: number | string,
  sectionKey: string,
  sectionData: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE agent_application_section_answers SET section_data = @0, updated_at = GETUTCDATE() WHERE application_id = @1 AND section_key = @2',
    [sectionData, applicationId, sectionKey],
    runner
  );
}

/**
 * Insert agent application section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionData - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertAgentApplicationSectionAnswer(
  applicationId: number | string,
  sectionKey: string,
  sectionData: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'INSERT INTO agent_application_section_answers (application_id, section_key, section_data) VALUES (@0, @1, @2)',
    [applicationId, sectionKey, sectionData],
    runner
  );
}

/**
 * Delete agent application section answers
 * @param applicationId - Application ID
 * @param runner - Optional query runner for transactions
 * @returns Deleted row count
 */
export async function deleteAgentApplicationSectionAnswers(
  applicationId: number | string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'DELETE FROM agent_application_section_answers WHERE application_id = @0',
    [applicationId],
    runner
  );
}

/**
 * Update agent application status
 * @param applicationId - Application ID
 * @param status - New status
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateAgentApplicationStatus(
  applicationId: number | string,
  status: string,
  runner?: QueryRunner
): Promise<void> {
  const sql = `UPDATE agent_applications SET status = @0, updated_at = GETUTCDATE() WHERE id = @1`;
  await runQuery<void>(sql, [status, applicationId], runner);
}

/**
 * Check if agent application answer exists
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param runner - Optional query runner for transactions
 * @returns Array with id if exists, empty array if not
 */
export async function checkAgentApplicationAnswerExists(
  applicationId: number | string,
  fieldKey: string,
  runner?: QueryRunner
): Promise<any[]> {
  const sql = `SELECT id FROM agent_application_answers WHERE application_id = @0 AND field_key = @1`;
  return runQuery<any[]>(sql, [applicationId, fieldKey], runner);
}

/**
 * Update agent application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateAgentApplicationAnswer(
  applicationId: number | string,
  fieldKey: string,
  fieldValue: string,
  runner?: QueryRunner
): Promise<void> {
  const sql = `
    UPDATE agent_application_answers 
    SET field_value = @0, updated_at = GETUTCDATE() 
    WHERE application_id = @1 AND field_key = @2
  `;
  await runQuery<void>(sql, [fieldValue, applicationId, fieldKey], runner);
}

