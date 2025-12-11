import { Router, type Request, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { audit } from '../services/audit';
import { env } from '../config/env';
import { createOrUpdateIdentity } from '../services/identityService';
import { normalizeIdentityData } from '../services/normalizeIdentity';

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
  metadata: z.record(z.string(), z.any()).optional()
}).refine((data) => data.email || data.mobile, {
  message: 'Either email or mobile must be provided',
  path: ['email']
});

router.post('/agents/clients', requireAuth, requireAgentOrOwner(), async (req: AuthenticatedRequest, res) => {
  const parse = createClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { email, firstName, lastName, mobile, metadata } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user?.id;
    const emailLower = email ? email.toLowerCase() : null;
    
    // Check if user already exists (by email if provided, or by phone)
    let existingUser;
    if (emailLower) {
      existingUser = await AppDataSource.query(`
        SELECT TOP 1 id, email FROM users WHERE email = @0
      `, [emailLower]);
    } else if (mobile) {
      existingUser = await AppDataSource.query(`
        SELECT TOP 1 id, email FROM users WHERE cell_phone = @0
      `, [mobile]);
    } else {
      existingUser = [];
    }
    
    if (existingUser.length) {
      const user = existingUser[0];
      
    await audit({ 
        actorId: String(agentId), 
        action: 'agent_client_upsert', 
        resourceType: 'user', 
        resourceId: String(user.id), 
        applicationId: null, 
        ip: req.ip || null, 
        meta: { 
          target_user_id: String(user.id),
          created: false,
          email: emailLower,
          metadata 
        } 
      });

    // Ensure mirror record exists in agent_clients for reporting/CRM views
    const displayName = `${firstName} ${lastName}`.trim();
    
    // Search by email if provided, otherwise by phone
    let exists;
    if (emailLower) {
      exists = await AppDataSource.query(`
        SELECT TOP 1 id FROM agent_clients 
        WHERE agent_id = @0 AND client_email = @1
      `, [agentId, emailLower]);
    } else if (mobile) {
      exists = await AppDataSource.query(`
        SELECT TOP 1 id FROM agent_clients 
        WHERE agent_id = @0 AND client_phone = @1
      `, [agentId, mobile]);
    } else {
      exists = [];
    }
    
    if (!exists || !exists.length) {
      await AppDataSource.query(`
        INSERT INTO agent_clients (agent_id, client_name, client_email, client_phone, client_id_number, notes)
        VALUES (@0, @1, @2, @3, NULL, NULL)
      `, [agentId, displayName, emailLower, mobile || null]);
    } else {
      // Optionally refresh name/phone on existing record
      await AppDataSource.query(`
        UPDATE agent_clients 
        SET client_name = @0, client_phone = @1, client_email = @2, updated_at = GETUTCDATE()
        WHERE id = @3
      `, [displayName, mobile || null, emailLower, exists[0].id]);
    }

    // Ensure ownership is recorded on users table for listing endpoint
    await AppDataSource.query(`
      UPDATE users 
      SET onboarded_by_agent_id = @0
      WHERE id = @1 AND onboarded_by_agent_id IS NULL
    `, [agentId, user.id]);
      
      return res.status(200).json({ 
        userId: user.id, 
        created: false,
        email: user.email,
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
    let finalUsername = username;
    const maxAttempts = 10;
    
    while (attempts < maxAttempts) {
      try {
        const result = await AppDataSource.query(`
          INSERT INTO users (email, username, password_hash, roles, cell_phone, email_verified_at, onboarded_by_agent_id)
          OUTPUT INSERTED.id
          VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), @5)
        `, [emailLower, finalUsername, passwordHash, roles, mobile || null, agentId]);
        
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

  // Mirror to agent_clients for reporting/CRM
  const displayName = `${firstName} ${lastName}`.trim();
  
  // Search by email if provided, otherwise by phone
  let acExisting;
  if (emailLower) {
    acExisting = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_clients 
      WHERE agent_id = @0 AND client_email = @1
    `, [agentId, emailLower]);
  } else if (mobile) {
    acExisting = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_clients 
      WHERE agent_id = @0 AND client_phone = @1
    `, [agentId, mobile]);
  } else {
    acExisting = [];
  }
  
  if (!acExisting || !acExisting.length) {
    await AppDataSource.query(`
      INSERT INTO agent_clients (agent_id, client_name, client_email, client_phone, client_id_number, notes)
      VALUES (@0, @1, @2, @3, NULL, NULL)
    `, [agentId, displayName, emailLower, mobile || null]);
  }
    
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
router.get('/agents/clients/search', requireAuth, requireAgentOrOwner(), async (req: AuthenticatedRequest, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const email = req.query.email as string | undefined;
    const phone = req.query.phone as string | undefined;
    const idNumber = req.query.id_number as string | undefined;
    const idType = req.query.id_type as string | undefined;
    
    if (!email && !phone && !idNumber) {
      return res.status(400).json({ error: 'email_phone_or_id_number_required' });
    }
    
    let user;
    if (email) {
      const emailLower = email.toLowerCase();
      user = await AppDataSource.query(`
        SELECT TOP 1 
          id,
          email,
          cell_phone,
          username,
          onboarded_by_agent_id,
          kyc_status,
          created_at
        FROM users 
        WHERE email = @0
      `, [emailLower]);
    } else if (phone) {
      user = await AppDataSource.query(`
        SELECT TOP 1 
          id,
          email,
          cell_phone,
          username,
          onboarded_by_agent_id,
          kyc_status,
          created_at
        FROM users 
        WHERE cell_phone = @0
      `, [phone]);
    } else if (idNumber) {
      // Search by ID number with optional ID type filter
      if (idType) {
        // For NATIONAL_ID, also match ID_CARD (both represent Namibian National ID)
        // Database may have ID_CARD or NATIONAL_ID depending on how identity was created
        if (idType === 'NATIONAL_ID') {
          user = await AppDataSource.query(`
            SELECT TOP 1 
              u.id,
              u.email,
              u.cell_phone,
              u.username,
              u.onboarded_by_agent_id,
              u.kyc_status,
              u.created_at
            FROM users u
            INNER JOIN identities i ON i.user_id = u.id
            WHERE i.id_number = @0 AND i.id_type IN ('NATIONAL_ID', 'ID_CARD')
          `, [idNumber]);
        } else {
          // Search with specific ID type for other types (PASSPORT, DRIVER_LICENCE)
          user = await AppDataSource.query(`
            SELECT TOP 1 
              u.id,
              u.email,
              u.cell_phone,
              u.username,
              u.onboarded_by_agent_id,
              u.kyc_status,
              u.created_at
            FROM users u
            INNER JOIN identities i ON i.user_id = u.id
            WHERE i.id_number = @0 AND i.id_type = @1
          `, [idNumber, idType]);
        }
      } else {
        // Search across all ID types (backward compatibility)
        user = await AppDataSource.query(`
          SELECT TOP 1 
            u.id,
            u.email,
            u.cell_phone,
            u.username,
            u.onboarded_by_agent_id,
            u.kyc_status,
            u.created_at
          FROM users u
          INNER JOIN identities i ON i.user_id = u.id
          WHERE i.id_number = @0
        `, [idNumber]);
      }
    }
    
    if (!user || !user.length) {
      return res.json({ exists: false, user: null, identity: null, employment: null, address: null });
    }
    
    const userId = user[0].id;
    
    // Fetch identity data if exists (including extracted_data_json for any extra fields)
    const identityRows = await AppDataSource.query(`
      SELECT TOP 1
        title,
        first_name,
        middle_name,
        last_name,
        date_of_birth,
        sex,
        nationality,
        place_of_birth,
        country_of_birth,
        residence_status,
        marital_status,
        married_in_community_of_property,
        spouse_first_name,
        spouse_last_name,
        spouse_id_number,
        spouse_date_of_birth,
        id_type,
        id_number,
        verification_source,
        verified_at,
        extracted_data_json
      FROM identities
      WHERE user_id = @0
      ORDER BY created_at DESC
    `, [userId]);
    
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
    const employmentRows = await AppDataSource.query(`
      SELECT TOP 1
        employment_status,
        occupation,
        employer_name,
        income_frequency,
        total_monthly_income,
        married_in_community_of_property,
        srcfunds_salary,
        srcfunds_business,
        srcfunds_investment,
        srcfunds_pension,
        srcfunds_other,
        srcfunds_other_description
      FROM employment_details
      WHERE user_id = @0
      ORDER BY created_at DESC
    `, [userId]);
    
    const employment = employmentRows.length > 0 ? {
      employmentStatus: employmentRows[0].employment_status,
      occupation: employmentRows[0].occupation,
      employerName: employmentRows[0].employer_name,
      incomeFrequency: employmentRows[0].income_frequency,
      totalMonthlyIncome: employmentRows[0].total_monthly_income,
      marriedInCommunityOfProperty: employmentRows[0].married_in_community_of_property,
      srcfundsSalary: employmentRows[0].srcfunds_salary,
      srcfundsBusiness: employmentRows[0].srcfunds_business,
      srcfundsInvestment: employmentRows[0].srcfunds_investment,
      srcfundsPension: employmentRows[0].srcfunds_pension,
      srcfundsOther: employmentRows[0].srcfunds_other,
      srcfundsOtherDescription: employmentRows[0].srcfunds_other_description
    } : null;
    
    // Fetch primary address if exists
    const addressRows = await AppDataSource.query(`
      SELECT TOP 1
        address_type,
        unit_number,
        building_name,
        street_number,
        street_name,
        address_line_1,
        address_line_2,
        suburb,
        city,
        region,
        postal_code,
        country
      FROM addresses
      WHERE user_id = @0
      ORDER BY is_primary DESC, created_at DESC
    `, [userId]);
    
    const address = addressRows.length > 0 ? {
      addressType: addressRows[0].address_type,
      unitNumber: addressRows[0].unit_number,
      buildingName: addressRows[0].building_name,
      streetNumber: addressRows[0].street_number,
      streetName: addressRows[0].street_name,
      addressLine1: addressRows[0].address_line_1,
      addressLine2: addressRows[0].address_line_2,
      suburb: addressRows[0].suburb,
      city: addressRows[0].city,
      region: addressRows[0].region,
      postalCode: addressRows[0].postal_code,
      country: addressRows[0].country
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
router.get('/agents/clients', requireAuth, requireAgentOrOwner(), async (req: AuthenticatedRequest, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user?.id;
    const isOpsOrAdmin = req.user?.roles?.some(r => r === 'ops' || r === 'admin');
    
    // OPS and ADMIN users see ALL agent-onboarded clients
    // Regular agents see only their own clients
    let query: string;
    let params: any[];
    
    if (isOpsOrAdmin) {
      // Show ALL agent-onboarded clients (no agent filter)
      query = `
        SELECT 
          u.id,
          u.email,
          u.cell_phone,
          u.onboarded_by_agent_id,
          u.kyc_status,
          CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
          CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
          u.last_kyc_session_id,
          CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
          CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at
        FROM users u
        WHERE u.onboarded_by_agent_id IS NOT NULL
        ORDER BY u.created_at DESC
      `;
      params = [];
    } else {
      // Show only this agent's clients
      query = `
        SELECT 
          u.id,
          u.email,
          u.cell_phone,
          u.onboarded_by_agent_id,
          u.kyc_status,
          CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
          CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
          u.last_kyc_session_id,
          CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
          CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at
        FROM users u
        WHERE u.onboarded_by_agent_id = @0
        ORDER BY u.created_at DESC
      `;
      params = [agentId];
    }
    
    const clients = await AppDataSource.query(query, params);

    // Map to camelCase for consistency
    const formattedClients = clients.map((c: any) => ({
      id: c.id,
      email: c.email,
      cellPhone: c.cell_phone,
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
router.get('/agents/clients/:userId', requireAuth, requireAgentOrOwner(), async (req: AuthenticatedRequest, res) => {
  const userId = req.params.userId;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user?.id;
    
    const client = await AppDataSource.query(`
      SELECT 
        u.id,
        u.email,
        u.cell_phone,
        u.onboarded_by_agent_id,
        u.kyc_status,
        CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
        CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
        u.last_kyc_session_id,
        CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
        CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at
      FROM users u
      WHERE u.id = @0 AND u.onboarded_by_agent_id = @1
    `, [userId, agentId]);
    
    if (!client.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    return res
      .set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      })
      .json({ client: client[0] });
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

router.put('/agents/clients/:userId/identity', requireAuth, requireAgentOrOwner(), async (req: AuthenticatedRequest, res) => {
  const userId = req.params.userId;
  const parsed = identitySchema.safeParse(req.body);
  
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user?.id;
    
    // Verify this client belongs to this agent
    const client = await AppDataSource.query(`
      SELECT TOP 1 id 
      FROM users 
      WHERE id = @0 AND onboarded_by_agent_id = @1
    `, [userId, agentId]);
    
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
