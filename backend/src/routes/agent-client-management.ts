import { Router, type Request, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { audit } from '../services/audit';
import { env } from '../config/env';
import { createOrUpdateIdentity } from '../services/identityService';
import { normalizeIdentityData } from '../services/normalizeIdentity';
import { 
	users as QUsers, 
	identities as QIdentities, 
	employmentDetails as QEmploymentDetails,
	addresses as QAddresses
} from '../queries';

// Extend Request interface to include user property
interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email?: string;
    roles?: string[];
  };
}

const router = Router() as ExpressRouter;

// POST /agents/clients - Create or upsert client (agent-only)
const createClientSchema = z.object({
  email: z.string().email().optional(), // Email is optional for agent-onboarded clients
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  mobile: z.string().regex(/^\+[1-9]\d{1,14}$/, 'Invalid E.164 format').optional(),
  idNumber: z.string().optional(), // Optional ID number for early conflict detection
  metadata: z.record(z.string(), z.any()).optional()
}).refine((data) => data.email || data.mobile, {
  message: 'Either email or mobile must be provided',
  path: ['email']
});

router.post('/agents/clients', requireAuth, requirePermission('agents.manage'), async (req: AuthenticatedRequest, res) => {
  const parse = createClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { email, firstName, lastName, mobile, idNumber, metadata } = parse.data;
  
  try {
    const agentId = req.user?.id;
    const emailLower = email ? email.toLowerCase() : null;
    
    // Check if user already exists (by email, phone, OR ID number)
    let existingUser;
    if (emailLower) {
      existingUser = await QUsers.checkEmailExists(emailLower);
    } else if (mobile) {
      existingUser = await QUsers.getUserByPhone(mobile);
    } else if (idNumber) {
      // Check by ID number (early detection before KYC submission)
      existingUser = await QUsers.getUserByIdNumber(idNumber);
    } else {
      existingUser = [];
    }
    
    if (existingUser.length) {
      const userId = existingUser[0].id;
      const userEmail = existingUser[0].email || emailLower;
      
    await audit({ 
        actorId: String(agentId), 
        action: 'agent_client_upsert', 
        resourceType: 'user', 
        resourceId: String(userId), 
        applicationId: null, 
        ip: req.ip || null, 
        meta: { 
          target_user_id: String(userId),
          created: false,
          email: emailLower,
          metadata 
        } 
      });

    // Ensure ownership is recorded on users table for listing endpoint
    // (agent_clients table is deprecated - clients are tracked via users.onboarded_by_agent_id)
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    await QUsers.linkUserToAgent(userId, agentId);
      
      return res.status(200).json({ 
        userId: userId, 
        created: false,
        email: userEmail,
        firstName: firstName,
        lastName: lastName
      });
    }
    
    // Create new user
    const roles = JSON.stringify(['user']);
    const passwordHash = '-'; // No password for agent-created users
    
    // Generate username: use email if available, otherwise use phone or firstName.lastName
    let username;
    if (emailLower) {
      username = emailLower.split('@')[0];
    } else if (mobile) {
      username = mobile.replace(/\+/g, '');
    } else {
      username = `${firstName.toLowerCase()}.${lastName.toLowerCase()}`;
    }
    
    // Try to insert user, handle duplicate username by adding suffix
    let userId;
    let attempts = 0;
    let finalUsername: string = username || '';
    const maxAttempts = 10;
    
    if (!finalUsername) {
      return res.status(400).json({ error: 'invalid_request', message: 'Cannot generate username' });
    }
    
    while (attempts < maxAttempts) {
      try {
        if (!agentId) {
          return res.status(401).json({ error: 'unauthorized' });
        }
        
        const result = await QUsers.insertUserForAgent({
          email: emailLower || null,
          username: finalUsername,
          passwordHash,
          rolesJson: roles,
          cellPhone: mobile || null,
          firstName,
          lastName,
          idNumber: null,
          onboardedByAgentId: agentId
        });
        
        userId = result[0]?.id;
        break; // Success, exit loop
      } catch (insertError: any) {
        // Check if it's a duplicate username error (SQL Server error 2627)
        if (insertError.number === 2627 && insertError.message?.includes('uq_users_username')) {
          attempts++;
          // Generate new username with suffix
          finalUsername = `${username}${attempts}`;
          console.log(`Username collision detected, trying: ${finalUsername}`);
        } else {
          // Different error, rethrow
          throw insertError;
        }
      }
    }
    
    if (!userId) {
      return res.status(409).json({ 
        error: 'username_conflict',
        message: 'Unable to generate unique username. Please try with a different email or phone number.'
      });
    }

    // Note: agent_clients table is deprecated - clients are tracked via users.onboarded_by_agent_id
    
    await audit({ 
      actorId: String(agentId), 
      action: 'agent_client_upsert', 
      resourceType: 'user', 
      resourceId: String(userId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { 
        target_user_id: String(userId),
        created: true,
        email: emailLower,
        firstName,
        lastName,
        mobile,
        metadata 
      } 
    });
    
    return res.status(201).json({ 
      userId: String(userId), 
      created: true,
      email: emailLower,
      firstName,
      lastName
    });
  } catch (error: any) {
    console.error('Error creating/upserting agent client:', error);
    
    // Handle specific SQL Server errors
    if (error.number === 2627) {
      // Duplicate key error
      if (error.message?.includes('uq_users_email')) {
        return res.status(409).json({ 
          error: 'email_already_exists',
          message: 'A user with this email address already exists.'
        });
      } else if (error.message?.includes('uq_users_username')) {
        return res.status(409).json({ 
          error: 'username_conflict',
          message: 'Unable to create user due to username conflict.'
        });
      } else {
        return res.status(409).json({ 
          error: 'duplicate_entry',
          message: 'A user with these details already exists.'
        });
      }
    }
    
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/clients/search?email=xxx or ?phone=xxx or ?id_number=xxx&id_type=xxx - Check if user exists
// IMPORTANT: This route MUST come BEFORE /agents/clients/:userId to avoid "search" being treated as :userId
router.get('/agents/clients/search', requireAuth, requirePermission('agents.manage'), async (req: AuthenticatedRequest, res) => {
  try {
    const email = req.query.email as string | undefined;
    const phone = req.query.phone as string | undefined;
    const idNumber = req.query.id_number as string | undefined;
    const idType = req.query.id_type as string | undefined;
    
    if (!email && !phone && !idNumber) {
      return res.status(400).json({ error: 'email_phone_or_id_number_required' });
    }
    
    const searchParams: { email?: string; phone?: string; idNumber?: string; idType?: string } = {};
    if (email) searchParams.email = email.toLowerCase();
    if (phone) searchParams.phone = phone;
    if (idNumber) searchParams.idNumber = idNumber;
    if (idType) searchParams.idType = idType;
    
    const user = await QUsers.getUserForAgentClientManagement(searchParams);
    
    if (!user || !user.length) {
      return res.json({ exists: false, user: null, identity: null, employment: null, address: null });
    }
    
    const userId = user[0].id;
    
    // Fetch identity data if exists (including extracted_data_json for any extra fields)
    const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);
    
    // Parse extracted_data_json if exists (for any additional fields not in columns)
    let extractedData: any = null;
    if (identityRows.length > 0 && identityRows[0].extracted_data_json) {
      try {
        extractedData = typeof identityRows[0].extracted_data_json === 'string' 
          ? JSON.parse(identityRows[0].extracted_data_json)
          : identityRows[0].extracted_data_json;
      } catch (e) {
        console.error('Failed to parse extracted_data_json:', e);
      }
    }
    
    const identity = identityRows.length > 0 ? {
      title: identityRows[0].title,
      firstName: identityRows[0].first_name,
      middleName: identityRows[0].middle_name,
      lastName: identityRows[0].last_name,
      dateOfBirth: identityRows[0].date_of_birth,
      sex: identityRows[0].sex,
      nationality: identityRows[0].nationality,
      placeOfBirth: identityRows[0].place_of_birth,
      countryOfBirth: identityRows[0].country_of_birth,
      residenceStatus: identityRows[0].residence_status,
      // marital_status is now a proper column (falls back to extractedData for old records)
      maritalStatus: identityRows[0].marital_status || extractedData?.maritalStatus || null,
      // Spouse details
      marriedInCommunityOfProperty: identityRows[0].married_in_community_of_property,
      spouseFirstName: identityRows[0].spouse_first_name,
      spouseLastName: identityRows[0].spouse_last_name,
      spouseIdNumber: identityRows[0].spouse_id_number,
      spouseDateOfBirth: identityRows[0].spouse_date_of_birth,
      idType: identityRows[0].id_type,
      idNumber: identityRows[0].id_number,
      verificationSource: identityRows[0].verification_source,
      verifiedAt: identityRows[0].verified_at,
      // Include full extracted data for any other fields not in columns
      extractedData
    } : null;
    
    // Fetch employment details if exists
    const employmentData = await QEmploymentDetails.getEmploymentDetailsByUserId(userId);
    
    const employment = employmentData ? {
      employmentStatus: employmentData.employment_status,
      occupation: employmentData.occupation,
      employerName: employmentData.employer_name,
      incomeFrequency: employmentData.income_frequency,
      totalMonthlyIncome: employmentData.total_monthly_income,
      marriedInCommunityOfProperty: employmentData.married_in_community_of_property,
      srcfundsSalary: employmentData.srcfunds_salary,
      srcfundsBusiness: employmentData.srcfunds_business,
      srcfundsInvestment: employmentData.srcfunds_investment,
      srcfundsPension: employmentData.srcfunds_pension,
      srcfundsOther: employmentData.srcfunds_other,
      srcfundsOtherDescription: employmentData.srcfunds_other_description
    } : null;
    
    // Fetch primary address if exists
    const addresses = await QAddresses.getAddressesByUserId(userId);
    const primaryAddress = addresses.find((a: any) => a.is_primary) || addresses[0] || null;
    
    const address = primaryAddress ? {
      addressType: primaryAddress.address_type,
      unitNumber: primaryAddress.unit_number,
      buildingName: primaryAddress.building_name,
      streetNumber: primaryAddress.street_number,
      streetName: primaryAddress.street_name,
      addressLine1: primaryAddress.address_line_1,
      addressLine2: primaryAddress.address_line_2,
      suburb: primaryAddress.suburb,
      city: primaryAddress.city,
      region: primaryAddress.region,
      postalCode: primaryAddress.postal_code,
      country: primaryAddress.country
    } : null;
    
    return res.json({ 
      exists: true, 
      user: {
        id: user[0].id,
        email: user[0].email,
        cellPhone: user[0].cell_phone,
        username: user[0].username,
        onboardedByAgentId: user[0].onboarded_by_agent_id,
        kycStatus: user[0].kyc_status,
        createdAt: user[0].created_at
      },
      identity,
      employment,
      address
    });
  } catch (error) {
    console.error('Error searching for user:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/clients - List agent's clients (with KYC status)
router.get('/agents/clients', requireAuth, requirePermission('agents.manage'), async (req: AuthenticatedRequest, res) => {
  try {
    const agentId = req.user?.id;
    const isOpsOrAdmin = req.user?.roles?.some(r => r === 'ops' || r === 'admin');
    const searchQuery = req.query.search as string | undefined;
    
    // OPS and ADMIN users see ALL agent-onboarded clients
    // Regular agents see only their own clients
    // Note: For ops/admin, we still filter by agentId - they should use admin endpoints for full access
    // This endpoint is agent-scoped
    const clients = await QUsers.getAgentClientsFull(agentId!, searchQuery);

    // Map to camelCase for consistency
    const formattedClients = clients.map((c: any) => ({
      id: c.id,
      email: c.email,
      cellPhone: c.cell_phone,
      firstName: c.first_name,
      lastName: c.last_name,
      onboardedByAgentId: c.onboarded_by_agent_id,
      kycStatus: c.kyc_status,
      kycPassedAt: c.kyc_passed_at,
      kycValidUntil: c.kyc_valid_until,
      lastKycSessionId: c.last_kyc_session_id,
      createdAt: c.created_at,
      updatedAt: c.updated_at
    }));

    return res
      .set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      })
      .json({ clients: formattedClients });
  } catch (error) {
    console.error('Error fetching agent clients:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/clients/:userId - Get specific client details
router.get('/agents/clients/:userId', requireAuth, requirePermission('agents.manage'), async (req: AuthenticatedRequest, res) => {
  const userId = req.params.userId;
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    const clientResults = await QUsers.getClientDetailsById(String(userId), String(agentId));
    
    if (!clientResults.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    return res
      .set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      })
      .json({ client: clientResults[0] });
  } catch (error) {
    console.error('Error fetching agent client:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /agents/clients/:userId/identity - Update client identity information
const identitySchema = z.object({
  title: z.string().optional(),
  first_name: z.string().min(1).max(160).optional(),
  middle_name: z.string().max(160).optional(),
  last_name: z.string().min(1).max(160).optional(),
  date_of_birth: z.string().optional(), // ISO date string
  sex: z.enum(['M', 'F', 'Other']).optional(),
  marital_status: z.string().max(50).optional(),
  nationality: z.string().max(100).optional(),
  place_of_birth: z.string().max(200).optional(),
  country_of_birth: z.string().max(100).optional(),
  residence_status: z.string().max(50).optional(),
  id_type: z.string().max(50).optional(),
  id_number: z.string().max(100).optional(),
  passport_issue_date: z.string().optional(),
  passport_expiry_date: z.string().optional(),
  passport_issue_place: z.string().max(200).optional(),
  passport_issue_country: z.string().max(100).optional(),
});

router.put('/agents/clients/:userId/identity', requireAuth, requirePermission('agents.manage'), async (req: AuthenticatedRequest, res) => {
  const userId = req.params.userId;
  const parsed = identitySchema.safeParse(req.body);
  
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Verify this client belongs to this agent
    const client = await QUsers.verifyClientBelongsToAgent(String(userId), String(agentId));
    
    if (!client.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }

    // Convert snake_case to camelCase for createOrUpdateIdentity
    const identityData = {
      title: parsed.data.title,
      firstName: parsed.data.first_name,
      middleName: parsed.data.middle_name,
      lastName: parsed.data.last_name,
      dateOfBirth: parsed.data.date_of_birth,
      sex: parsed.data.sex,
      nationality: parsed.data.nationality,
      placeOfBirth: parsed.data.place_of_birth,
      countryOfBirth: parsed.data.country_of_birth,
      residenceStatus: parsed.data.residence_status,
      idType: parsed.data.id_type,
      idNumber: parsed.data.id_number,
      passportIssueDate: parsed.data.passport_issue_date,
      passportExpiryDate: parsed.data.passport_expiry_date,
      passportIssuePlace: parsed.data.passport_issue_place,
      passportIssueCountry: parsed.data.passport_issue_country,
    };

    // Apply normalization to ensure consistent data format
    const normalizedIdentityData = normalizeIdentityData(identityData) as any;

    await createOrUpdateIdentity(
      String(userId),
      normalizedIdentityData,
      null, // No KYC session ID
      {
        verificationSource: 'AGENT',
        verifiedAt: new Date(),
      }
    );

    await audit({ 
      actorId: String(agentId), 
      action: 'agent.client.update_identity', 
      resourceType: 'user', 
      resourceId: String(userId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { updatedFields: Object.keys(parsed.data) } 
    });

    return res.json({ ok: true, message: 'Identity updated successfully' });
  } catch (error) {
    console.error('[agents/clients/:userId/identity] Error:', error);
    return res.status(500).json({ error: 'identity_update_failed' });
  }
});

export default router;
