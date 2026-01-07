import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { AppDataSource } from '../config/typeorm.ops';
import { validateCountry } from '../services/dropdownValidation';

const router = Router();

const addressSchema = z.object({
  addressType: z.enum(['RESIDENTIAL', 'POSTAL']),
  unitNumber: z.string().optional(),
  buildingName: z.string().optional(),
  streetNumber: z.string().optional(),
  streetName: z.string().optional(),
  addressLine1: z.string().optional(),
  addressLine2: z.string().optional(),
  suburb: z.string().optional(),
  city: z.string().min(1),
  region: z.string().min(1),
  postalCode: z.string().optional(),
  country: z.string().min(1).refine(
    async (val) => await validateCountry(val),
    { message: 'invalid_country_code' }
  ),
  isPrimary: z.boolean().optional()
});

// POST /agents/clients/:userId/address - Save address for client
router.post('/agents/clients/:userId/address', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const { userId } = req.params;
  const agentId = req.user?.id;
  
  // Verify client belongs to agent
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const clientRows = await AppDataSource.query(
    'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1',
    [userId, agentId]
  );
  
  if (!clientRows.length) {
    return res.status(404).json({ error: 'client_not_found_or_not_yours' });
  }
  
  const parse = await addressSchema.safeParseAsync(req.body);
  if (!parse.success) {
    return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  }
  
  try {
    const { upsertAddress } = await import('../services/addressService');
    await upsertAddress(String(userId), parse.data);
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error saving address:', error);
    res.status(500).json({ error: 'failed_to_save_address' });
  }
});

export default router;
