import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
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
  
  
  // Determine which user's data to fetch
  let targetUserId = loggedInUserId;
  
  // If clientId is provided, verify the requester is an agent with access
  if (clientId) {
    const isAgent = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
    
    if (!isAgent) {
      return res.status(403).json({ 
        error: 'forbidden', 
        message: 'Only agents can fetch client prefill data' 
      });
    }
    
    // Verify the caller has access to the client.
    // Admin/ops can access any client; agents can access any existing non-deleted client
    // (not restricted to clients they personally onboarded — prefill only exposes KYC profile data).
    const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
    const { users: QUsers } = await import('../queries');

    // For both admin/ops and agents: verify the client exists.
    // Any authenticated agent can get prefill for an existing client — prefill only
    // exposes KYC profile tables (identities, employment_details, etc.), not application data.
    // Admin/ops are also no longer restricted to clients they personally onboarded.
    const clientRows = await QUsers.getUserById(Number(clientId)) as any[];
    if (!clientRows || clientRows.length === 0) {
      return res.status(404).json({
        error: 'client_not_found',
        message: isAdminOrOps
          ? 'Client not found'
          : 'Client not found or you do not have access to this client',
      });
    }
    
    targetUserId = clientId;
  }

  try {
    // Get form definition to know what to prefill
    const { forms: QForms } = await import('../queries');
    const formRows = await QForms.getActiveFormByProductKey(productKey);

    if (!formRows || formRows.length === 0) {
      return res.status(404).json({ error: 'form_not_found' });
    }

    const form = JSON.parse(formRows[0].json_schema);

    // Collect all prefillFromKyc mappings from the form with field metadata
    const prefillMappings: Array<{ 
      fieldPath: string; 
      sourceKey: string; 
      userside: boolean | undefined;
      fieldType: string | undefined;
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
            userside: field.userside,
            fieldType: field.type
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
      
      let value = getNestedValue(sourceData, mapping.sourceKey);
      if (value !== undefined && value !== null) {
        // HTML <input type="date"> requires YYYY-MM-DD; the DB returns Date objects
        // which serialize to full ISO strings (e.g. "1990-01-15T00:00:00.000Z").
        if (mapping.fieldType === 'date' && value instanceof Date) {
          value = value.toISOString().slice(0, 10);
        } else if (mapping.fieldType === 'date' && typeof value === 'string' && value.includes('T')) {
          value = value.slice(0, 10);
        }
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
  const { users: QUsers } = await import('../queries');
  const userRows = await QUsers.getUserForPrefill(userId);

  if (userRows && userRows.length > 0) {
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
  const { identities: QIdentities } = await import('../queries');
  const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);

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
  const { contactDetails: QContactDetails } = await import('../queries');
  const contactRows = await QContactDetails.getContactDetailsByUserId(userId);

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
  const { addresses: QAddresses } = await import('../queries');
  const addressRows = await QAddresses.getAddressesByUserId(Number(userId));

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
  const { employmentDetails: QEmploymentDetails } = await import('../queries');
  const employmentResult = await QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId));
  const employmentRows = employmentResult ? [employmentResult] : [];

  if (employmentRows.length > 0) {
    const emp = employmentRows[0];
    if (emp) {
      // Derive source_of_funds label string (mirrors logic in prefillFromKyc.ts)
      const sources: string[] = [];
      if (emp.srcfunds_salary)     sources.push('Salary');
      if (emp.srcfunds_business)   sources.push('Business');
      if (emp.srcfunds_investment) sources.push('Investment');
      if (emp.srcfunds_pension)    sources.push('Pension');
      if (emp.srcfunds_other)      sources.push(emp.srcfunds_other_description || 'Other');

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
        srcfunds_other_description: emp.srcfunds_other_description,
        ...(sources.length > 0 ? { source_of_funds: sources.join(', ') } : {}),
      };
    }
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

