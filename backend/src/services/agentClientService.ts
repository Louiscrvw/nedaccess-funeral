import { users as QUsers } from '../queries';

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
 */
export async function ensureAgentClientRelationship(
  agentId: number,
  clientUserId: number
): Promise<void> {
  const existing = await QUsers.getAgentClientRelationship(agentId, clientUserId);
  if (existing.length > 0) return;

  const clientRows = await QUsers.getUserForAgentClientRelationship(clientUserId);
  const client = clientRows[0];
  if (!client) {
    throw new Error(`Client user not found: ${clientUserId}`);
  }

  await QUsers.insertAgentClientRelationship({
    agentId,
    clientUserId,
    fullName: client.full_name,
    email: client.email,
    phone: client.phone || null,
  });
}

/**
 * Check if an agent has access to a client.
 */
export async function hasAgentClientAccess(
  agentId: number,
  clientUserId: number
): Promise<boolean> {
  const result = await QUsers.getAgentClientRelationship(agentId, clientUserId);
  return result.length > 0;
}

/**
 * Get all agents associated with a client.
 */
export async function getClientAgents(clientUserId: number): Promise<number[]> {
  const rows = await QUsers.getClientAgentIds(clientUserId);
  return rows.map((r: any) => Number(r.agent_id));
}

/**
 * Get all clients for an agent.
 */
export async function getAgentClients(agentId: number): Promise<number[]> {
  const rows = await QUsers.getAgentClientIds(agentId);
  return rows.map((r: any) => Number(r.client_user_id));
}

/**
 * Get detailed agent-client relationships for an agent.
 */
export async function getAgentClientDetails(agentId: number) {
  return QUsers.getAgentClientDetails(agentId);
}
