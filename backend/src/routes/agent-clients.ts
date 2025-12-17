import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { audit } from '../services/audit';

const router = Router();

// GET /agent-clients - List agent's clients
// Now queries the users table where onboarded_by_agent_id matches the agent
router.get('/agent-clients', requireAuth, requireAgentOrOwner(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    const clients = await AppDataSource.query(`
      SELECT 
        id,
        CONCAT(ISNULL(first_name, ''), ' ', ISNULL(last_name, '')) as client_name,
        email as client_email,
        cell_phone as client_phone,
        id_number as client_id_number,
        NULL as notes,
        created_at,
        updated_at
      FROM users 
      WHERE onboarded_by_agent_id = @0 
      ORDER BY created_at DESC
    `, [agentId]);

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

router.post('/agent-clients', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = createClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientName, clientEmail, clientPhone, clientIdNumber } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    
    // Check if user already exists with this email
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id, onboarded_by_agent_id FROM users 
      WHERE email = @0
    `, [clientEmail.toLowerCase()]);
    
    if (existing.length) {
      // If user exists but isn't linked to this agent, link them
      if (existing[0].onboarded_by_agent_id === null) {
        await AppDataSource.query(`
          UPDATE users SET onboarded_by_agent_id = @0 WHERE id = @1
        `, [agentId, existing[0].id]);
        
        return res.status(200).json({ 
          id: existing[0].id, 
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
    
    const result = await AppDataSource.query(`
      INSERT INTO users (email, username, password_hash, roles, first_name, last_name, cell_phone, id_number, email_verified_at, onboarded_by_agent_id)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, @5, @6, @7, GETUTCDATE(), @8)
    `, [clientEmail.toLowerCase(), username, passwordHash, roles, firstName, lastName, clientPhone || null, clientIdNumber || null, agentId]);
    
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

router.put('/agent-clients/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = updateClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientName, clientEmail, clientPhone, clientIdNumber } = parse.data;
  const clientId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    
    // Check if user exists and belongs to agent
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM users 
      WHERE id = @0 AND onboarded_by_agent_id = @1
    `, [clientId, agentId]);
    
    if (!existing.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check for email conflicts if email is being updated
    if (clientEmail) {
      const emailConflict = await AppDataSource.query(`
        SELECT TOP 1 id FROM users 
        WHERE email = @0 AND id != @1
      `, [clientEmail.toLowerCase(), clientId]);
      
      if (emailConflict.length) {
        return res.status(409).json({ error: 'client_email_already_exists' });
      }
    }
    
    const updateFields: string[] = [];
    const updateValues: (string | null | undefined)[] = [];
    let paramIndex = 0;
    
    if (clientName) {
      const nameParts = clientName.trim().split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';
      
      updateFields.push(`first_name = @${paramIndex}`);
      updateValues.push(firstName);
      paramIndex++;
      
      updateFields.push(`last_name = @${paramIndex}`);
      updateValues.push(lastName);
      paramIndex++;
    }
    if (clientEmail) {
      updateFields.push(`email = @${paramIndex}`);
      updateValues.push(clientEmail.toLowerCase());
      paramIndex++;
    }
    if (clientPhone !== undefined) {
      updateFields.push(`cell_phone = @${paramIndex}`);
      updateValues.push(clientPhone);
      paramIndex++;
    }
    if (clientIdNumber !== undefined) {
      updateFields.push(`id_number = @${paramIndex}`);
      updateValues.push(clientIdNumber);
      paramIndex++;
    }
    
    if (updateFields.length === 0) {
      return res.status(400).json({ error: 'no_fields_to_update' });
    }
    
    updateFields.push(`updated_at = GETUTCDATE()`);
    updateValues.push(clientId, agentId);
    
    await AppDataSource.query(`
      UPDATE users 
      SET ${updateFields.join(', ')}
      WHERE id = @${paramIndex} AND onboarded_by_agent_id = @${paramIndex + 1}
    `, updateValues);
    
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
router.delete('/agent-clients/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const clientId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    
    // Check if user exists and belongs to agent
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM users 
      WHERE id = @0 AND onboarded_by_agent_id = @1
    `, [clientId, agentId]);
    
    if (!existing.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check if client has applications
    const applications = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_applications 
      WHERE client_id = @0
    `, [clientId]);
    
    if (applications.length) {
      return res.status(409).json({ error: 'client_has_applications', message: 'Cannot unlink client with existing applications' });
    }
    
    // Unlink the client from the agent (don't delete the user)
    await AppDataSource.query(`
      UPDATE users 
      SET onboarded_by_agent_id = NULL, updated_at = GETUTCDATE()
      WHERE id = @0 AND onboarded_by_agent_id = @1
    `, [clientId, agentId]);
    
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

// POST /agent-clients/link - Link existing user to agent's client list
const linkClientSchema = z.object({
  userIdToLink: z.string().min(1)
});

router.post('/agent-clients/link', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = linkClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { userIdToLink } = parse.data;
  const agentId = req.user!.id;

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Verify user exists and has passed KYC
    const [user] = await AppDataSource.query(
      'SELECT id, email, kyc_status FROM users WHERE id = @0',
      [userIdToLink]
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    if (user.kyc_status !== 'PASSED') {
      return res.status(400).json({ 
        error: 'user_kyc_not_passed',
        message: 'User must complete KYC before linking'
      });
    }

    // Check if user already belongs to this agent
    const [existing] = await AppDataSource.query(
      'SELECT id FROM users WHERE id = @0 AND onboarded_by_agent_id = @1',
      [userIdToLink, agentId]
    );

    if (existing) {
      return res.status(409).json({ 
        error: 'already_linked',
        message: 'This user is already your client'
      });
    }

    // Link user to agent by updating onboarded_by_agent_id
    await AppDataSource.query(
      `UPDATE users 
       SET onboarded_by_agent_id = @0, updated_at = GETUTCDATE()
       WHERE id = @1`,
      [agentId, userIdToLink]
    );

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
        linkType: 'existing_user'
      }
    });

    return res.status(200).json({
      success: true,
      message: 'User linked successfully',
      clientUserId: userIdToLink
    });

  } catch (error) {
    console.error('Error linking user:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
