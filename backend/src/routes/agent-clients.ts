import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';
import { users as QUsers, applications as QApplications, kycSessions as QKycSessions } from '../queries';

const router = Router();

// GET /agent-clients - List agent's clients with optional search
// Now queries the users table where onboarded_by_agent_id matches the agent
// Supports ?search= parameter to search ALL users (not just agent's clients)
router.get('/agent-clients', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const agentId = req.user!.id;
    const searchQuery = req.query.search as string | undefined;

    // If search parameter provided, search ALL users in system
    if (searchQuery && searchQuery.trim().length > 0) {
      const searchResults = await QUsers.searchUsersForAgent(searchQuery.trim(), agentId);
      return res.json(searchResults);
    }

    // Default: list only agent's linked clients
    const clientsRaw = await QUsers.listAgentClients(agentId);
    const clients = clientsRaw.map((c: any) => ({
      id: c.id,
      client_name: `${c.first_name || ''} ${c.last_name || ''}`.trim() || null,
      client_email: c.email,
      client_phone: c.cell_phone,
      client_id_number: c.id_number || null,
      notes: null,
      created_at: c.created_at,
      updated_at: c.updated_at
    }));

    return res.json({ clients });
  } catch (error) {
    console.error('Error fetching agent clients:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-clients - Create new client
// Redirects to creating a user account (deprecated - use POST /agents/clients instead)
const createClientSchema = z.object({
  clientName: z.string().min(1).max(200),
  clientEmail: z.string().email(),
  clientPhone: z.string().optional(),
  clientIdNumber: z.string().optional(),
  notes: z.string().optional()
});

router.post('/agent-clients', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const parse = createClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientName, clientEmail, clientPhone, clientIdNumber } = parse.data;
  
  try {
    const agentId = req.user!.id;
    
    // Check if user already exists with this email
    const existing = await QUsers.checkEmailExists(clientEmail.toLowerCase());
    
    if (existing.length) {
      // Get full user to check onboarded_by_agent_id
      const userFull = await QUsers.getUserByEmailForLogin(clientEmail.toLowerCase());
      if (userFull.length && userFull[0].onboarded_by_agent_id === null) {
        await QUsers.linkUserToAgent(userFull[0].id, agentId);
        
        return res.status(200).json({ 
          id: userFull[0].id, 
          clientName, 
          clientEmail: clientEmail.toLowerCase(), 
          clientPhone, 
          clientIdNumber,
          message: 'Existing user linked to agent'
        });
      }
      return res.status(409).json({ error: 'client_already_exists' });
    }
    
    // Parse client name into first/last
    const nameParts = clientName.trim().split(' ');
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';
    
    // Generate username from email
    const emailParts = clientEmail.toLowerCase().split('@');
    const username = emailParts[0] || clientEmail.toLowerCase();
    
    const roles = JSON.stringify(['user']);
    const passwordHash = '-'; // No password for agent-created users
    
    const result = await QUsers.insertUserForAgent({
      email: clientEmail.toLowerCase(),
      username,
      passwordHash,
      rolesJson: roles,
      cellPhone: clientPhone || null,
      firstName,
      lastName,
      idNumber: clientIdNumber || null,
      onboardedByAgentId: agentId
    });
    
    const clientId = result[0]?.id;
    
    await audit({ 
      actorId: String(agentId), 
      action: 'agent.client.create', 
      resourceType: 'user', 
      resourceId: String(clientId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { clientEmail: clientEmail.toLowerCase() } 
    });
    
    return res.status(201).json({ 
      id: clientId, 
      clientName, 
      clientEmail: clientEmail.toLowerCase(), 
      clientPhone, 
      clientIdNumber
    });
  } catch (error: any) {
    console.error('Error creating agent client:', error);
    
    // Handle duplicate username
    if (error.number === 2627 && error.message?.includes('uq_users_username')) {
      return res.status(409).json({ error: 'username_conflict', message: 'Unable to create user with this email' });
    }
    
    return res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /agent-clients/:id - Update client
const updateClientSchema = z.object({
  clientName: z.string().min(1).max(200).optional(),
  clientEmail: z.string().email().optional(),
  clientPhone: z.string().optional(),
  clientIdNumber: z.string().optional(),
  notes: z.string().optional()
});

router.put('/agent-clients/:id', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const parse = updateClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientName, clientEmail, clientPhone, clientIdNumber } = parse.data;
  const clientId = req.params.id;
  
  try {
    const agentId = req.user!.id;
    
    // Check if user exists and belongs to agent
    const { users: QUsers } = await import('../queries');
    const existing = await QUsers.verifyClientBelongsToAgent(String(clientId), String(agentId));
    
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check for email conflicts if email is being updated
    if (clientEmail) {
      const emailConflict = await QUsers.checkEmailExistsExcludingUserId(clientEmail, String(clientId));
      
      if (emailConflict && emailConflict.length > 0) {
        return res.status(409).json({ error: 'client_email_already_exists' });
      }
    }
    
    // Prepare update fields
    const updateFields: {
      firstName?: string;
      lastName?: string;
      email?: string;
      cellPhone?: string | null;
      idNumber?: string | null;
    } = {};
    
    if (clientName) {
      const nameParts = clientName.trim().split(' ');
      updateFields.firstName = nameParts[0] || '';
      updateFields.lastName = nameParts.slice(1).join(' ') || '';
    }
    if (clientEmail) {
      updateFields.email = clientEmail;
    }
    if (clientPhone !== undefined) {
      updateFields.cellPhone = clientPhone;
    }
    if (clientIdNumber !== undefined) {
      updateFields.idNumber = clientIdNumber;
    }
    
    if (Object.keys(updateFields).length === 0) {
      return res.status(400).json({ error: 'no_fields_to_update' });
    }
    
    await QUsers.updateClientFields(String(clientId), String(agentId), updateFields);
    
    await audit({ 
      actorId: String(agentId), 
      action: 'agent.client.update', 
      resourceType: 'user', 
      resourceId: String(clientId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { updatedFields: Object.keys(parse.data) } 
    });
    
    return res.json({ success: true });
  } catch (error) {
    console.error('Error updating agent client:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// DELETE /agent-clients/:id - Unlink client from agent (does not delete user)
router.delete('/agent-clients/:id', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const clientId = req.params.id;
  
  try {
    const agentId = req.user!.id;
    
    // Check if user exists and belongs to agent
    const existing = await QUsers.verifyClientBelongsToAgent(String(clientId), String(agentId));
    
    if (!existing.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check if client has applications (using unified applications table)
    const applications = await QApplications.getApplicationsByClientId(String(agentId), String(clientId));
    
    if (applications.length) {
      return res.status(409).json({ error: 'client_has_applications', message: 'Cannot unlink client with existing applications' });
    }
    
    // Unlink the client from the agent (don't delete the user)
    await QUsers.unlinkClientFromAgent(String(clientId), String(agentId));
    
    await audit({ 
      actorId: String(agentId), 
      action: 'agent.client.unlink', 
      resourceType: 'user', 
      resourceId: String(clientId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: {} 
    });
    
    return res.json({ success: true, message: 'Client unlinked from agent' });
  } catch (error) {
    console.error('Error unlinking agent client:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-clients/:id/reset-kyc - Reset all KYC data for a client so the agent can restart the wizard
router.post('/agent-clients/:id/reset-kyc', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const clientId = req.params.id;

  try {
    const agentId = req.user!.id;

    // Verify client belongs to this agent
    const existing = await QUsers.verifyClientBelongsToAgent(String(clientId), String(agentId));
    if (!existing || existing.length === 0) {
      return res.status(404).json({ error: 'client_not_found' });
    }

    // Block if client has any active (non-terminal) applications
    const allApps = await QApplications.getApplicationsByClientId(String(agentId), String(clientId));
    const terminalStates = ['COMPLETED', 'CANCELLED', 'OFFER_REJECTED', 'OFFER_EXPIRED', 'CREDIT_DECLINED', 'DISBURSEMENT', 'ONBOARDED'];
    const activeApps = allApps.filter((app: any) => {
      const state = app.current_state || app.status;
      return state && !terminalStates.includes(state);
    });

    if (activeApps.length > 0) {
      return res.status(409).json({
        error: 'client_has_active_applications',
        message: 'Cannot reset KYC — client has active applications that must be cancelled first',
      });
    }

    await QKycSessions.resetKycForUser(String(clientId));

    await audit({
      actorId: String(agentId),
      action: 'agent.client.kyc.reset',
      resourceType: 'user',
      resourceId: String(clientId),
      applicationId: null,
      ip: req.ip || null,
      meta: {},
    });

    return res.json({ success: true });
  } catch (error) {
    console.error('Error resetting client KYC:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-clients/link - Link existing user to agent's client list
const linkClientSchema = z.object({
  userIdToLink: z.string().min(1)
});

router.post('/agent-clients/link', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const parse = linkClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { userIdToLink } = parse.data;
  const agentId = req.user!.id;

  try {
    // Verify user exists
    const userRows = await QUsers.getUserById(userIdToLink);
    if (!userRows || userRows.length === 0) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    const user = userRows[0];

    // REMOVED: KYC status check - allow linking regardless of KYC status
    // The agent will complete KYC after linking if needed

    // Check if user already belongs to this agent
    const existing = await QUsers.verifyClientBelongsToAgent(userIdToLink, agentId);

    if (existing.length) {
      return res.status(409).json({ 
        error: 'already_linked',
        message: 'This user is already your client'
      });
    }

    // Link user to agent by updating onboarded_by_agent_id
    await QUsers.linkUserToAgent(userIdToLink, agentId);

    // Audit log
    await audit({
      actorId: String(agentId),
      action: 'agent.client.linked',
      resourceType: 'user',
      resourceId: String(userIdToLink),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        userEmail: user.email,
        linkType: 'existing_user',
        previousKycStatus: user.kyc_status
      }
    });

    return res.status(200).json({
      success: true,
      message: 'User linked successfully',
      clientUserId: userIdToLink,
      kycStatus: user.kyc_status
    });

  } catch (error) {
    console.error('Error linking user:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
