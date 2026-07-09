import { Router, type Request as ExpressRequest, type Router as ExpressRouter } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';
import { env } from '../config/env';
import { createOrUpdateIdentity } from '../services/identityService';
import { normalizeIdentityData } from '../services/normalizeIdentity';
import { 
	users as QUsers, 
	identities as QIdentities, 
	employmentDetails as QEmploymentDetails,
	addresses as QAddresses,
	contactDetails as QContactDetails,
	systemSettings as QSystemSettings
} from '../queries';

const router = Router() as ExpressRouter;

/** Identity, employment, address, contact for agent client search + GET detail (hydrate KYC wizard). */
async function buildAgentClientProfile(
	userId: number,
	existingUserRow?: {
		id: number;
		email: string | null;
		cell_phone: string | null;
		username: string | null;
		onboarded_by_agent_id: number | null;
		kyc_status: string | null;
		created_at: Date | string | null;
	}
): Promise<{
	user: {
		id: number;
		email: string | null;
		cellPhone: string | null;
		username: string | null;
		onboardedByAgentId: number | null;
		kycStatus: string | null;
		createdAt: Date | string | null;
	};
	identity: Record<string, unknown> | null;
	employment: Record<string, unknown> | null;
	address: Record<string, unknown> | null;
	contact: Record<string, unknown> | null;
} | null> {
	const u =
		existingUserRow ?? ((await QUsers.getUserForAgentClientLookup(userId))[0] as typeof existingUserRow);
	if (!u) return null;

	const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);

	let extractedData: any = null;
	if (identityRows.length > 0 && identityRows[0].extracted_data_json) {
		try {
			extractedData =
				typeof identityRows[0].extracted_data_json === 'string'
					? JSON.parse(identityRows[0].extracted_data_json)
					: identityRows[0].extracted_data_json;
		} catch (e) {
			console.error('Failed to parse extracted_data_json:', e);
		}
	}

	const identity =
		identityRows.length > 0
			? {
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
					maritalStatus: identityRows[0].marital_status || extractedData?.maritalStatus || null,
					marriedInCommunityOfProperty: identityRows[0].married_in_community_of_property,
					spouseFirstName: identityRows[0].spouse_first_name,
					spouseLastName: identityRows[0].spouse_last_name,
					spouseIdNumber: identityRows[0].spouse_id_number,
					spouseDateOfBirth: identityRows[0].spouse_date_of_birth,
					idType: identityRows[0].id_type,
					idNumber: identityRows[0].id_number,
					verificationSource: identityRows[0].verification_source,
					verifiedAt: identityRows[0].verified_at,
					extractedData
				}
			: null;

	const employmentData = await QEmploymentDetails.getEmploymentDetailsByUserId(userId);

	const employment = employmentData
		? {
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
			}
		: null;

	const addresses = await QAddresses.getAddressesByUserId(userId);
	const primaryAddress = addresses.find((a: any) => a.is_primary) || addresses[0] || null;

	const address = primaryAddress
		? {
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
			}
		: null;

	const contactRows = await QContactDetails.getContactDetailsByUserId(userId);
	const c = contactRows[0];
	const contact = c
		? {
				mobileCountryCode: c.mobile_country_code,
				mobileNumber: c.mobile_number,
				email: c.email,
				allowEmail: c.allow_email,
				allowSms: c.allow_sms,
				allowPhone: c.allow_phone,
				allowDirectMail: c.allow_direct_mail
			}
		: null;

	return {
		user: {
			id: u.id,
			email: u.email,
			cellPhone: u.cell_phone,
			username: u.username,
			onboardedByAgentId: u.onboarded_by_agent_id,
			kycStatus: u.kyc_status,
			createdAt: u.created_at
		},
		identity,
		employment,
		address,
		contact
	};
}

// POST /agents/clients - Create or upsert client (agent-only)
const createClientSchema = z.object({
  email: z.string().email().optional(), // Optional when useAliasEmail is true
  useAliasEmail: z.boolean().optional(), // Auto-generate alias email for clients without an email
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  mobile: z.string().regex(/^\+[1-9]\d{1,14}$/, 'Invalid E.164 format').optional(), // Stored only, not used for matching
  idNumber: z.string().min(1), // Required - used as secondary identifier check
  metadata: z.record(z.string(), z.any()).optional()
}).refine(
  (data) => data.email || data.useAliasEmail,
  { message: 'Either email or useAliasEmail must be provided', path: ['email'] }
);

router.post('/agents/clients', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
  const parse = createClientSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { email, useAliasEmail, firstName, lastName, mobile, idNumber, metadata } = parse.data;
  
  try {
    const agentId = req.user?.id;
    const emailLower = email ? email.toLowerCase() : '';

    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    // Check by email first (primary identifier) — skip if useAliasEmail (no email to match yet)
    const emailMatch = emailLower ? await QUsers.checkEmailExistsWithIdNumbers(emailLower) : [];
    if (emailMatch.length) {
      const matchedUser = emailMatch[0];
      const userId = matchedUser.id;

      // Determine on-file ID number: prefer identities (live source of truth),
      // fall back to users.id_number (denormalized copy set at insert time).
      const onFileIdNumber: string | null = matchedUser.identities_id_number ?? matchedUser.users_id_number ?? null;
      const hadIdNumberOnFile = onFileIdNumber !== null;

      // If there is a known on-file ID number and it doesn't match the submitted one,
      // this email belongs to a different person — hard reject to prevent silent merging.
      if (hadIdNumberOnFile && onFileIdNumber !== idNumber) {
        return res.status(409).json({
          error: 'email_id_mismatch',
          message: 'This email is already registered to a different client.'
        });
      }

      await QUsers.linkUserToAgent(userId, agentId);
      await audit({
        actorId: String(agentId),
        action: 'agent_client_upsert',
        resourceType: 'user',
        resourceId: String(userId),
        applicationId: null,
        ip: req.ip || null,
        meta: { target_user_id: String(userId), created: false, match_by: 'email', email: emailLower, had_id_number_on_file: hadIdNumberOnFile, metadata }
      });
      return res.status(200).json({
        userId: userId,
        created: false,
        email: matchedUser.email || emailLower,
        firstName,
        lastName
      });
    }

    // Check by ID number (secondary identifier)
    const idMatch = await QUsers.getUserByIdNumber(idNumber);
    if (idMatch.length) {
      const userId = idMatch[0].id;
      await QUsers.linkUserToAgent(userId, agentId);
      await audit({
        actorId: String(agentId),
        action: 'agent_client_upsert',
        resourceType: 'user',
        resourceId: String(userId),
        applicationId: null,
        ip: req.ip || null,
        meta: { target_user_id: String(userId), created: false, match_by: 'id_number', email: emailLower, metadata }
      });
      return res.status(200).json({
        userId: userId,
        created: false,
        email: idMatch[0].email || emailLower,
        firstName,
        lastName
      });
    }
    
    // Create new user
    const roles = JSON.stringify(['user']);
    const passwordHash = '-'; // No password for agent-created users

    // When using alias email, derive username from first+last name; otherwise use email prefix
    let username: string;
    if (useAliasEmail) {
      username = `${firstName.toLowerCase()}_${lastName.toLowerCase()}`.replace(/[^a-z0-9_]/g, '');
    } else {
      username = emailLower.split('@')[0] || '';
    }
    
    if (!username) {
      return res.status(400).json({ error: 'invalid_request', message: 'Cannot generate username' });
    }

    // Use a temporary placeholder email when alias email is requested — we'll update it after insert
    const insertEmail = useAliasEmail
      ? `alias_pending_${Date.now()}@nedbank.internal`
      : emailLower;
    
    // Try to insert user, handle duplicate username by adding suffix
    let userId: number | undefined;
    let attempts = 0;
    let finalUsername: string = username;
    const maxAttempts = 10;
    
    while (attempts < maxAttempts) {
      try {
        const result = await QUsers.insertUserForAgent({
          email: insertEmail,
          username: finalUsername,
          passwordHash,
          rolesJson: roles,
          cellPhone: mobile || null,
          firstName,
          lastName,
          idNumber: idNumber || null,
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

    // If alias email was requested: fetch the base setting, construct alias, and update user email atomically
    let finalEmail = emailLower;
    if (useAliasEmail) {
      const setting = await QSystemSettings.getSystemSetting('kyc_default_email_base');
      const baseEmail: string = setting?.setting_value || 'info@nedbank.com.na';
      const atIdx = baseEmail.lastIndexOf('@');
      const localPart = baseEmail.substring(0, atIdx);
      const domain = baseEmail.substring(atIdx + 1);
      finalEmail = `${localPart}.${userId}@${domain}`.toLowerCase();
      await QUsers.updateUserEmail(userId, finalEmail);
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
        email: finalEmail,
        useAliasEmail: !!useAliasEmail,
        firstName,
        lastName,
        mobile,
        metadata 
      } 
    });
    
    return res.status(201).json({ 
      userId: String(userId), 
      created: true,
      email: finalEmail,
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
router.get('/agents/clients/search', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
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
      return res.json({ exists: false, user: null, identity: null, employment: null, address: null, contact: null });
    }
    
    const userId = user[0].id;
    const profile = await buildAgentClientProfile(userId, user[0]);
    if (!profile) {
      return res.status(500).json({ error: 'profile_build_failed' });
    }

    return res.json({
      exists: true,
      ...profile
    });
  } catch (error) {
    console.error('Error searching for user:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/clients - List agent's clients (with KYC status)
router.get('/agents/clients', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
  try {
    const agentId = req.user?.id;
    const searchQuery = req.query.search as string | undefined;
    
    // OPS users are no longer permitted on this endpoint (see requireRole above) -
    // they are backoffice-only. Admins acting in support flows still see only the
    // agent-scoped client list here; for cross-product visibility they should use
    // the dedicated admin endpoints.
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

// POST /agents/clients/:userId/cis-number — backfill identities.cis_number from ICON (only if empty)
const cisNumberBodySchema = z.object({ cisNumber: z.string().min(1).max(50) });

router.post('/agents/clients/:userId/cis-number', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
  const parsed = cisNumberBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }
  try {
    const agentId = req.user?.id;
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    const owns = await QUsers.verifyClientBelongsToAgent(String(req.params.userId), String(agentId));
    if (!owns.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    await QIdentities.setCisNumberIfMissing(Number(req.params.userId), parsed.data.cisNumber);
    return res.json({ ok: true });
  } catch (error) {
    console.error('Error updating cis_number:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/clients/:userId - Full client profile for agent (hydrate KYC wizard + detail header)
router.get('/agents/clients/:userId', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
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

    const row = clientResults[0] as any;
    const profile = await buildAgentClientProfile(Number(userId));
    if (!profile) {
      return res.status(500).json({ error: 'profile_build_failed' });
    }

    const client = {
      id: String(row.id),
      email: row.email,
      cell_phone: row.cell_phone,
      first_name: (profile.identity?.firstName as string | undefined) || row.first_name || null,
      last_name: (profile.identity?.lastName as string | undefined) || row.last_name || null,
      id_number: (profile.identity?.idNumber as string | undefined) || row.id_number || null,
      kyc_status: row.kyc_status,
      kyc_passed_at: row.kyc_passed_at,
      kyc_valid_until: row.kyc_valid_until,
      last_kyc_session_id: row.last_kyc_session_id,
      created_at: row.created_at,
      updated_at: row.updated_at
    };

    return res
      .set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      })
      .json({
        client,
        exists: true,
        user: profile.user,
        identity: profile.identity,
        employment: profile.employment,
        address: profile.address,
        contact: profile.contact
      });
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
  qualification_level: z.string().max(100).optional(),
  has_multiple_citizenships: z.boolean().optional(),
  is_us_citizen: z.boolean().optional(),
  has_foreign_tax_obligations: z.boolean().optional(),
  compliance_details: z.string().max(1000).optional(),
});

router.put('/agents/clients/:userId/identity', requireAuth, requireRole('agent', 'admin'), async (req: ExpressRequest, res) => {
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
      maritalStatus: parsed.data.marital_status,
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
      qualificationLevel: parsed.data.qualification_level as any,
      hasMultipleCitizenships: parsed.data.has_multiple_citizenships,
      isUsCitizen: parsed.data.is_us_citizen,
      hasForeignTaxObligations: parsed.data.has_foreign_tax_obligations,
      complianceDetails: parsed.data.compliance_details,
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
