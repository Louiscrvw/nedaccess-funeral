import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';

const router = Router();

/**
 * Get prefilled data for a form based on user's KYC/profile data
 * 
 * This endpoint returns prefilled values WITHOUT requiring an application to exist.
 * Frontend can use this to prefill form fields before the user creates/submits the application.
 * 
 * GET /api/forms/:productKey/prefill
 * GET /api/forms/:productKey/prefill?clientId=123  (for agents)
 */
router.get('/forms/:productKey/prefill', requireAuth, async (req, res) => {
  const productKey = String(req.params.productKey);
  const clientId = req.query.clientId ? String(req.query.clientId) : null;
  const loggedInUserId = req.user!.id;
  const userRoles = req.user?.roles || [];
  
  // Diagnostic logging for debugging role check issues
  console.log('[PREFILL] Request received:', { 
    productKey,
    clientId,
    userId: loggedInUserId, 
    userRoles,
    hasAgentRole: userRoles.includes('agent'),
    hasAdminRole: userRoles.includes('admin'),
    hasOpsRole: userRoles.includes('ops')
  });
  
  // Determine which user's data to fetch
  let targetUserId = loggedInUserId;
  
  // If clientId is provided, verify the requester is an agent with access
  if (clientId) {
    const isAgent = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
    
    console.log('[PREFILL] Agent check:', { 
      clientId, 
      loggedInUserId, 
      isAgent,
      rolesFromToken: userRoles
    });
    
    if (!isAgent) {
      console.log('[PREFILL] DENIED - User is not an agent:', { 
        userId: loggedInUserId, 
        roles: userRoles 
      });
      return res.status(403).json({ 
        error: 'forbidden', 
        message: 'Only agents can fetch client prefill data' 
      });
    }
    
    // Verify the client exists and the agent has access
    // Note: agent_clients table only stores contact info, not user account links
    // The actual relationship is through users.onboarded_by_agent_id
    const clientCheck = await AppDataSource.query(
      `SELECT id, onboarded_by_agent_id
       FROM users
       WHERE id = @0 AND onboarded_by_agent_id = @1`,
      [clientId, loggedInUserId]
    );
    
    console.log('[PREFILL] Client access check:', {
      clientId,
      agentId: loggedInUserId,
      clientFound: clientCheck.length > 0,
      clientOnboardedByAgent: clientCheck.length > 0 ? clientCheck[0].onboarded_by_agent_id : null
    });
    
    if (clientCheck.length === 0) {
      console.log('[PREFILL] DENIED - Client not found or not onboarded by this agent:', {
        clientId,
        agentId: loggedInUserId
      });
      return res.status(404).json({ 
        error: 'client_not_found', 
        message: 'Client not found or you do not have access to this client' 
      });
    }
    
    targetUserId = clientId;
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Get form definition to know what to prefill
    const formRows = await AppDataSource.query(
      `SELECT TOP 1 fd.json_schema
       FROM form_definitions fd
       JOIN products p ON p.id = fd.product_id
       WHERE p.key_slug = @0 AND fd.is_active = 1
       ORDER BY fd.version DESC`,
      [productKey]
    );

    if (formRows.length === 0) {
      return res.status(404).json({ error: 'form_not_found' });
    }

    const form = JSON.parse(formRows[0].json_schema);

    // Collect all prefillFromKyc mappings from the form with field metadata
    const prefillMappings: Array<{ 
      fieldPath: string; 
      sourceKey: string; 
      userside: boolean | undefined;
    }> = [];
    
    for (const section of form.sections || []) {
      if (!section.fields) continue; // Skip sections without fields (e.g., T&Cs)
      
      for (const field of section.fields) {
        if (field.prefillFromKyc) {
          // For regular users (no clientId), skip agent-only fields
          if (!clientId && field.userside === false) {
            continue; // Don't prefill agent-only fields for regular users
          }
          
          prefillMappings.push({
            fieldPath: `${section.key}.${field.key}`,
            sourceKey: field.prefillFromKyc,
            userside: field.userside
          });
        }
      }
    }

    // If no prefill mappings, return empty
    if (prefillMappings.length === 0) {
      return res.json({ prefilled: {}, mappings: [] });
    }

    // Fetch data based on context:
    // - Regular users (no clientId): Only fetch their own data
    // - Agents (with clientId): Fetch BOTH client and agent data
    const userSourceData = await fetchUserSourceData(targetUserId, req.user?.roles || []);
    let agentSourceData: any = null;
    
    // Only fetch agent data when agent is filling form for a client
    // This ensures regular users never get agent data prefilled
    if (clientId && loggedInUserId !== targetUserId) {
      agentSourceData = await fetchUserSourceData(loggedInUserId, req.user?.roles || []);
    }

    // Map source data to form fields
    const prefilled: Record<string, any> = {};
    const applied: string[] = [];

    for (const mapping of prefillMappings) {
      // Determine which data source to use:
      // - Agent-only fields (userside: false) → use agent's data (only when clientId provided)
      // - User fields (userside: true/undefined) → use user's data (client or logged-in user)
      let sourceData = userSourceData;
      
      // Only use agent data for agent-only fields when agent is filling for client
      if (mapping.userside === false && agentSourceData) {
        sourceData = agentSourceData;
      }
      
      const value = getNestedValue(sourceData, mapping.sourceKey);
      if (value !== undefined && value !== null) {
        prefilled[mapping.fieldPath] = value;
        applied.push(mapping.fieldPath);
      }
    }

    return res.json({
      prefilled,
      applied,
      availableSources: Object.keys(userSourceData),
      agentSources: agentSourceData ? Object.keys(agentSourceData) : []
    });

  } catch (error: any) {
    console.error('[Forms Prefill] Error:', error);
    return res.status(500).json({ 
      error: 'prefill_failed', 
      message: error.message 
    });
  }
});

/**
 * Fetch all user source data from KYC/profile tables
 */
async function fetchUserSourceData(userId: string, userRoles: string[]): Promise<any> {
  const sourceData: any = {
    user: {},
    identities: {},
    contact_details: {},
    addresses: {
      postal: {},
      residential: {}
    },
    employment: {},
    users: {} // For agent_number when user is agent
  };

  // Get user basic info
  const userRows = await AppDataSource.query(
    'SELECT id, email, cell_phone, agent_number, first_name, last_name FROM users WHERE id = @0',
    [userId]
  );

  if (userRows.length > 0) {
    const user = userRows[0];
    sourceData.user.id = user.id;
    sourceData.user.email = user.email;
    sourceData.user.cell_phone = user.cell_phone;
    sourceData.user.agent_number = user.agent_number;
    sourceData.user.first_name = user.first_name;
    sourceData.user.last_name = user.last_name;
    
    // Construct full_name from users table (for agents who may not have KYC data)
    // Use first_name + last_name, or fallback to email (before @), or agent_number
    if (user.first_name || user.last_name) {
      const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ');
      sourceData.users.full_name = fullName;
    } else if (user.email) {
      // Fallback: use email before @ symbol
      sourceData.users.full_name = user.email.split('@')[0];
    } else if (user.agent_number) {
      // Last resort: use agent number
      sourceData.users.full_name = user.agent_number;
    }
    
    // Also populate users.agent_number for backward compatibility
    sourceData.users.agent_number = user.agent_number;
  }

  // Get identity data
  const identityRows = await AppDataSource.query(
    `SELECT title, first_name, middle_name, last_name, date_of_birth, sex,
            nationality, place_of_birth, country_of_birth, residence_status,
            id_type, id_number, passport_issue_date, passport_expiry_date,
            passport_issue_place, passport_issue_country
     FROM identities WHERE user_id = @0`,
    [userId]
  );

  if (identityRows.length > 0) {
    const identity = identityRows[0];
    const firstName = identity.first_name || '';
    const middleName = identity.middle_name || '';
    const lastName = identity.last_name || '';
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
    
    sourceData.identities = {
      title: identity.title,
      first_name: firstName,
      middle_name: middleName,
      last_name: lastName,
      date_of_birth: identity.date_of_birth,
      dob: identity.date_of_birth, // Alias
      sex: identity.sex,
      nationality: identity.nationality,
      place_of_birth: identity.place_of_birth,
      country_of_birth: identity.country_of_birth,
      residence_status: identity.residence_status,
      id_type: identity.id_type,
      id_number: identity.id_number,
      passport_issue_date: identity.passport_issue_date,
      passport_expiry_date: identity.passport_expiry_date,
      passport_issue_place: identity.passport_issue_place,
      passport_issue_country: identity.passport_issue_country,
      // Legacy mappings
      surname: lastName,
      first_names: firstName + (middleName ? ` ${middleName}` : '')
    };
    
    // Add full_name to users object for agent_name prefill (only if we got a valid name from identities)
    if (fullName.trim()) {
      sourceData.users.full_name = fullName;
    }
  }

  // Get contact details
  const contactRows = await AppDataSource.query(
    `SELECT mobile_country_code, mobile_number, email,
            allow_email, allow_sms, allow_phone, allow_direct_mail
     FROM contact_details WHERE user_id = @0`,
    [userId]
  );

  if (contactRows.length > 0) {
    const contact = contactRows[0];
    sourceData.contact_details = {
      mobile_country_code: contact.mobile_country_code,
      mobile_number: contact.mobile_number,
      email: contact.email,
      allow_email: contact.allow_email,
      allow_sms: contact.allow_sms,
      allow_phone: contact.allow_phone,
      allow_direct_mail: contact.allow_direct_mail
    };
  }

  // Get addresses (postal and residential)
  const addressRows = await AppDataSource.query(
    `SELECT address_type, unit_number, building_name, street_number, street_name,
            address_line_1, address_line_2, suburb, city, region, postal_code, country
     FROM addresses WHERE user_id = @0`,
    [userId]
  );

  for (const addr of addressRows) {
    const addressData = {
      unit_number: addr.unit_number,
      building_name: addr.building_name,
      street_number: addr.street_number,
      street_name: addr.street_name,
      address_line_1: addr.address_line_1,
      address_line_2: addr.address_line_2,
      suburb: addr.suburb,
      city: addr.city,
      region: addr.region,
      postal_code: addr.postal_code,
      country: addr.country
    };

    if (addr.address_type === 'POSTAL') {
      sourceData.addresses.postal = addressData;
    } else if (addr.address_type === 'RESIDENTIAL') {
      sourceData.addresses.residential = addressData;
    }
  }

  // Get employment details
  const employmentRows = await AppDataSource.query(
    `SELECT employment_status, occupation, employer_name, income_frequency,
            total_monthly_income, married_in_community_of_property,
            srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
            srcfunds_other, srcfunds_other_description
     FROM employment_details WHERE user_id = @0`,
    [userId]
  );

  if (employmentRows.length > 0) {
    const emp = employmentRows[0];
    sourceData.employment = {
      employment_status: emp.employment_status,
      occupation: emp.occupation,
      employer_name: emp.employer_name,
      income_frequency: emp.income_frequency,
      total_monthly_income: emp.total_monthly_income,
      married_in_community_of_property: emp.married_in_community_of_property,
      srcfunds_salary: emp.srcfunds_salary,
      srcfunds_business: emp.srcfunds_business,
      srcfunds_investment: emp.srcfunds_investment,
      srcfunds_pension: emp.srcfunds_pension,
      srcfunds_other: emp.srcfunds_other,
      srcfunds_other_description: emp.srcfunds_other_description
    };
  }

  return sourceData;
}

/**
 * Get nested value from object using dot notation path
 * Example: "identities.first_name" -> sourceData.identities.first_name
 */
function getNestedValue(obj: any, path: string): any {
  const parts = path.split('.');
  let current = obj;
  
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return undefined;
    }
  }
  
  return current;
}

export default router;

