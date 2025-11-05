import { AppDataSource } from '../config/typeorm.ops';

/**
 * Lookup an application by ID, checking both regular applications and agent applications.
 * Returns the application data and a flag indicating if it's an agent application.
 * Note: agent_applications uses client_id instead of user_id, so we map it for consistency
 */
export async function lookupApplication(
  applicationId: number | string,
  selectFields: string = 'id, user_id, product_id, status'
): Promise<{ app: any; isAgentApplication: boolean } | null> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  // Try regular applications first
  let rows = await AppDataSource.query(
    `SELECT TOP 1 ${selectFields} FROM applications WHERE id = @0`,
    [applicationId]
  );

  if (rows.length) {
    return { app: rows[0], isAgentApplication: false };
  }

  // Fallback to agent_applications (replace user_id with client_id)
  const agentSelectFields = selectFields.replace(/\buser_id\b/g, 'client_id as user_id');
  rows = await AppDataSource.query(
    `SELECT TOP 1 ${agentSelectFields} FROM agent_applications WHERE id = @0`,
    [applicationId]
  );

  if (rows.length) {
    return { app: rows[0], isAgentApplication: true };
  }

  return null;
}

/**
 * Get the table name for an application (either 'applications' or 'agent_applications')
 */
export async function getApplicationTableName(applicationId: number | string): Promise<string | null> {
  const result = await lookupApplication(applicationId, 'id');
  if (!result) return null;
  return result.isAgentApplication ? 'agent_applications' : 'applications';
}

