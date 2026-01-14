import { AppDataSource } from '../config/typeorm.ops';

/**
 * Agent-Client Relationship Service
 * 
 * Manages the many-to-many relationship between agents and clients,
 * enabling multi-agent support where multiple agents can serve the same client.
 */

/**
 * Ensure an agent-client relationship exists.
 * Auto-creates the relationship if it doesn't exist.
 * Used when agent creates first application for a client.
 * 
 * @param agentId - The agent's user ID
 * @param clientUserId - The client's user ID
 */
export async function ensureAgentClientRelationship(
  agentId: number,
  clientUserId: number
): Promise<void> {
  // Check if relationship already exists
  const existing = await AppDataSource.query(
    'SELECT 1 FROM agent_clients WHERE agent_id = @0 AND client_user_id = @1',
    [agentId, clientUserId]
  );
  
  if (existing.length > 0) {
    return; // Relationship already exists
  }
  
  // Get client details for relationship record
  const [client] = await AppDataSource.query(
    `SELECT 
      id, 
      email, 
      COALESCE(first_name + ' ' + last_name, email) as full_name,
      phone 
    FROM users 
    WHERE id = @0`,
    [clientUserId]
  );
  
  if (!client) {
    throw new Error(`Client user not found: ${clientUserId}`);
  }
  
  // Create agent-client relationship
  await AppDataSource.query(
    `INSERT INTO agent_clients (
      agent_id, 
      client_user_id, 
      client_name, 
      client_email, 
      client_phone, 
      created_at, 
      updated_at
    ) VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
    [agentId, clientUserId, client.full_name, client.email, client.phone || null]
  );
}

/**
 * Check if an agent has access to a client.
 * Returns true if agent-client relationship exists.
 * 
 * @param agentId - The agent's user ID
 * @param clientUserId - The client's user ID
 * @returns True if agent has access to client
 */
export async function hasAgentClientAccess(
  agentId: number,
  clientUserId: number
): Promise<boolean> {
  const result = await AppDataSource.query(
    'SELECT 1 FROM agent_clients WHERE agent_id = @0 AND client_user_id = @1',
    [agentId, clientUserId]
  );
  return result.length > 0;
}

/**
 * Get all agents associated with a client.
 * Used for multi-agent scenarios where multiple agents serve the same client.
 * 
 * @param clientUserId - The client's user ID
 * @returns Array of agent user IDs
 */
export async function getClientAgents(clientUserId: number): Promise<number[]> {
  const rows = await AppDataSource.query(
    'SELECT agent_id FROM agent_clients WHERE client_user_id = @0',
    [clientUserId]
  );
  return rows.map((r: any) => Number(r.agent_id));
}

/**
 * Get all clients for an agent.
 * Returns list of client user IDs that the agent has access to.
 * 
 * @param agentId - The agent's user ID
 * @returns Array of client user IDs
 */
export async function getAgentClients(agentId: number): Promise<number[]> {
  const rows = await AppDataSource.query(
    'SELECT client_user_id FROM agent_clients WHERE agent_id = @0',
    [agentId]
  );
  return rows.map((r: any) => Number(r.client_user_id));
}

/**
 * Get detailed agent-client relationships for an agent.
 * Returns client information for all clients the agent has access to.
 * 
 * @param agentId - The agent's user ID
 * @returns Array of client details
 */
export async function getAgentClientDetails(agentId: number) {
  return await AppDataSource.query(
    `SELECT 
      ac.id,
      ac.client_user_id,
      ac.client_name,
      ac.client_email,
      ac.client_phone,
      ac.notes,
      ac.created_at,
      u.first_name,
      u.last_name,
      u.email as user_email
    FROM agent_clients ac
    LEFT JOIN users u ON u.id = ac.client_user_id
    WHERE ac.agent_id = @0
    ORDER BY ac.created_at DESC`,
    [agentId]
  );
}
