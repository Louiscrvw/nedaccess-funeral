import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops.minimal';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { audit } from '../services/audit';

const router = Router();

// GET /agent-clients - List agent's clients
router.get('/agent-clients', requireAuth, requireAgentOrOwner(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    const clients = await AppDataSource.query(`
      SELECT id, client_name, client_email, client_phone, client_id_number, notes, created_at, updated_at
      FROM agent_clients 
      WHERE agent_id = @0 
      ORDER BY created_at DESC
    `, [userId]);

    return res.json({ clients });
  } catch (error) {
    console.error('Error fetching agent clients:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-clients - Create new client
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
  
  const { clientName, clientEmail, clientPhone, clientIdNumber, notes } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Check if client already exists for this agent
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_clients 
      WHERE agent_id = @0 AND client_email = @1
    `, [userId, clientEmail.toLowerCase()]);
    
    if (existing.length) {
      return res.status(409).json({ error: 'client_already_exists' });
    }
    
    const result = await AppDataSource.query(`
      INSERT INTO agent_clients (agent_id, client_name, client_email, client_phone, client_id_number, notes)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, @5)
    `, [userId, clientName, clientEmail.toLowerCase(), clientPhone || null, clientIdNumber || null, notes || null]);
    
    const clientId = result[0]?.id;
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.client.create', 
      resourceType: 'agent_client', 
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
      clientIdNumber, 
      notes 
    });
  } catch (error) {
    console.error('Error creating agent client:', error);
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
  
  const { clientName, clientEmail, clientPhone, clientIdNumber, notes } = parse.data;
  const clientId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Check if client exists and belongs to agent
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_clients 
      WHERE id = @0 AND agent_id = @1
    `, [clientId, userId]);
    
    if (!existing.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check for email conflicts if email is being updated
    if (clientEmail) {
      const emailConflict = await AppDataSource.query(`
        SELECT TOP 1 id FROM agent_clients 
        WHERE agent_id = @0 AND client_email = @1 AND id != @2
      `, [userId, clientEmail.toLowerCase(), clientId]);
      
      if (emailConflict.length) {
        return res.status(409).json({ error: 'client_email_already_exists' });
      }
    }
    
    const updateFields = [];
    const updateValues = [];
    let paramIndex = 0;
    
    if (clientName) {
      updateFields.push(`client_name = @${paramIndex}`);
      updateValues.push(clientName);
      paramIndex++;
    }
    if (clientEmail) {
      updateFields.push(`client_email = @${paramIndex}`);
      updateValues.push(clientEmail.toLowerCase());
      paramIndex++;
    }
    if (clientPhone !== undefined) {
      updateFields.push(`client_phone = @${paramIndex}`);
      updateValues.push(clientPhone);
      paramIndex++;
    }
    if (clientIdNumber !== undefined) {
      updateFields.push(`client_id_number = @${paramIndex}`);
      updateValues.push(clientIdNumber);
      paramIndex++;
    }
    if (notes !== undefined) {
      updateFields.push(`notes = @${paramIndex}`);
      updateValues.push(notes);
      paramIndex++;
    }
    
    if (updateFields.length === 0) {
      return res.status(400).json({ error: 'no_fields_to_update' });
    }
    
    updateFields.push(`updated_at = GETUTCDATE()`);
    updateValues.push(clientId, userId);
    
    await AppDataSource.query(`
      UPDATE agent_clients 
      SET ${updateFields.join(', ')}
      WHERE id = @${paramIndex} AND agent_id = @${paramIndex + 1}
    `, updateValues);
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.client.update', 
      resourceType: 'agent_client', 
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

// DELETE /agent-clients/:id - Delete client
router.delete('/agent-clients/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const clientId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Check if client exists and belongs to agent
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_clients 
      WHERE id = @0 AND agent_id = @1
    `, [clientId, userId]);
    
    if (!existing.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Check if client has applications
    const applications = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_applications 
      WHERE client_id = @0
    `, [clientId]);
    
    if (applications.length) {
      return res.status(409).json({ error: 'client_has_applications' });
    }
    
    await AppDataSource.query(`
      DELETE FROM agent_clients 
      WHERE id = @0 AND agent_id = @1
    `, [clientId, userId]);
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.client.delete', 
      resourceType: 'agent_client', 
      resourceId: String(clientId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: {} 
    });
    
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting agent client:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
