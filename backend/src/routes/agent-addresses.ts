import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { validateCountry } from '../services/dropdownValidation';
import { audit } from '../services/audit';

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
router.post('/agents/clients/:userId/address', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  const userId = String(req.params.userId);
  const agentId = req.user?.id;
  
  // Verify client belongs to agent
  if (!agentId) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  const QUsers = (await import('../queries')).users;
  const clientRows = await QUsers.verifyClientBelongsToAgent(userId, Number(agentId));
  
  if (!clientRows.length) {
    return res.status(404).json({ error: 'client_not_found_or_not_yours' });
  }
  
  const parse = await addressSchema.safeParseAsync(req.body);
  if (!parse.success) {
    return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  }
  
  try {
    const { upsertAddress } = await import('../services/addressService');
    // Filter out undefined values for exactOptionalPropertyTypes compliance
    const addressData: any = {
      addressType: parse.data.addressType,
      city: parse.data.city,
      region: parse.data.region,
      country: parse.data.country,
    };
    if (parse.data.unitNumber !== undefined) addressData.unitNumber = parse.data.unitNumber;
    if (parse.data.buildingName !== undefined) addressData.buildingName = parse.data.buildingName;
    if (parse.data.streetNumber !== undefined) addressData.streetNumber = parse.data.streetNumber;
    if (parse.data.streetName !== undefined) addressData.streetName = parse.data.streetName;
    if (parse.data.addressLine1 !== undefined) addressData.addressLine1 = parse.data.addressLine1;
    if (parse.data.addressLine2 !== undefined) addressData.addressLine2 = parse.data.addressLine2;
    if (parse.data.suburb !== undefined) addressData.suburb = parse.data.suburb;
    if (parse.data.postalCode !== undefined) addressData.postalCode = parse.data.postalCode;
    if (parse.data.isPrimary !== undefined) addressData.isPrimary = parse.data.isPrimary;
    await upsertAddress(String(userId), addressData);

    await audit({
      actorId: String(agentId),
      action: 'agent.client.address.upsert',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { addressType: parse.data.addressType },
    });
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error saving address:', error);
    res.status(500).json({ error: 'failed_to_save_address' });
  }
});

export default router;
