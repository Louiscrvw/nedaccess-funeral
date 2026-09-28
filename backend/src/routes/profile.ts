import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import {
	users as QUsers,
	userProfiles as QUserProfiles,
	identities as QIdentities,
	contactDetails as QContactDetails,
	addresses as QAddresses,
	employmentDetails as QEmploymentDetails,
	userProductAccess as QUserProductAccess,
	agentGroups as QAgentGroups,
	adminCapabilities as QAdminCapabilities,
} from '../queries';
import { createOrUpdateIdentity } from '../services/identityService';
import { upsertContactDetails } from '../services/contactService';
import { upsertAddress } from '../services/addressService';
import { upsertEmployment } from '../services/employmentService';
import { checkProfileCompleteness } from '../services/profileCompletenessService';
import { normalizeIdentityData } from '../services/normalizeIdentity';
import { audit } from '../services/audit';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { validatePasswordStrength } from '../services/passwordValidation';
import { sendPasswordChanged, sendEmailChangeInitiated, sendEmailChangeConfirmed } from '../services/notificationsService';
import { config } from '../config/config';

const router = Router();

// ============================================================================
// LEGACY ENDPOINTS (for backward compatibility - will be deprecated)
// ============================================================================

// GET /profile — returns merged user + profile (legacy) and dynamic KYC answers snapshot
router.get('/profile', requireAuth, async (req, res) => {
  try {
    const uid = req.user!.id;
    const uResult = await QUsers.getUserBasicForProfile(uid);
    const [u] = uResult || [];
    const pResult = await QUserProfiles.getUserProfile(uid);
    const [p] = pResult || [];

    // Parse roles from JSON string to array (roles are stored as JSON string in database)
    const roles: string[] = u?.roles 
      ? (Array.isArray(u.roles) ? u.roles : JSON.parse(u.roles || '[]'))
      : [];

    // KYC data is now in normalized tables (identities, contact_details, addresses, employment_details)
    // Use /profile/complete endpoint for normalized data

    // SQL Server BIT type can return either number (1/0) or boolean (true/false) depending on driver
    const passwordResetRequired = u?.password_reset_required === 1 || u?.password_reset_required === true;

    // For OPS users only, expose the list of product key slugs they have
    // access to. Used by the frontend to conditionally show feature tabs
    // (e.g. Income Verification). Admins get `undefined` (full access).
    let authorizedProductKeys: string[] | undefined;
    if (roles.includes('ops')) {
      const products = await QUserProductAccess.getAuthorizedProducts(uid);
      authorizedProductKeys = products.map((p) => p.key_slug);
    }

    // For agents: resolve group claims so the frontend can gate product UI.
    let agentGroupId: string | null = null;
    let agentGroupActive: boolean | null = null;
    let allowedProductSlugs: string[] | null = null;
    if (roles.includes('agent')) {
      const groupRows = await QAgentGroups.getGroupClaimsForUser(uid);
      if (groupRows.length > 0 && groupRows[0]) {
        agentGroupId = String(groupRows[0].group_id);
        agentGroupActive = Boolean(groupRows[0].is_active);
        allowedProductSlugs = [...new Set(groupRows.map((r) => r.key_slug))];
      } else {
        agentGroupActive = false;
        allowedProductSlugs = [];
      }
    }

    // For admins (non-super_admin): expose granted capability slugs.
    let adminCapabilities: string[] | null = null;
    if (roles.includes('admin') && !roles.includes('super_admin')) {
      adminCapabilities = await QAdminCapabilities.getCapabilitiesForUser(uid);
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.view',
      resourceType: 'user_profile',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      id: u?.id,
      email: u?.email,
      cellPhone: u?.cell_phone || null,
      roles, // Include roles so user maintains their role after hard refresh
      authorizedProductKeys,
      agentGroupId,
      agentGroupActive,
      allowedProductSlugs,
      adminCapabilities,
      profile: p || null,
      passwordResetRequired,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'profile_read_failed' });
  }
});

// PUT /profile — upsert profile + update cell phone
// Note: For KYC data, use /profile/identity, /profile/contact, /profile/address, /profile/employment
const bodySchema = z.object({
  cellphone_number: z.string().min(6).max(30).optional(),
});

router.put('/profile', requireAuth, async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  try {
    const uid = req.user!.id;

    // Update cell phone on users
    if (parsed.data.cellphone_number !== undefined) {
      await QUsers.updateUserCellPhone(uid, parsed.data.cellphone_number || null);
    }

    await audit({
      actorId: String(uid),
      action: 'profile.update',
      resourceType: 'user_profile',
      resourceId: String(uid),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'profile_update_failed' });
  }
});

// ============================================================================
// PROFILE COMPLETENESS ENDPOINTS
// ============================================================================

/**
 * GET /profile/completeness
 * Check if user's profile is complete and what steps are missing
 */
router.get('/profile/completeness', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);
    const check = await checkProfileCompleteness(userId);

    return res.json(check);
  } catch (error) {
    console.error('[GET /profile/completeness] Error:', error);
    return res.status(500).json({ error: 'completeness_check_failed' });
  }
});

/**
 * PUT /profile/complete/identity-extended
 * Complete extended identity details after KYC
 */
const identityExtendedSchema = z.object({
  title: z.string().min(1).max(20).optional(),
  middle_name: z.string().max(160).optional(),
  marital_status: z.string().max(50).optional(),
  qualification_level: z.enum(['Graduate', 'Other', 'Postgraduate degree (Other)', 'Postgraduate degree in a specialised field']).optional(),
  place_of_birth: z.string().max(200).optional(),
  country_of_birth: z.string().max(100).optional(),
  residence_status: z.string().max(50).optional(),
  has_multiple_citizenships: z.boolean().optional(),
  is_us_citizen: z.boolean().optional(),
  has_foreign_tax_obligations: z.boolean().optional(),
  compliance_details: z.string().max(1000).optional(),
});

router.put('/profile/complete/identity-extended', requireAuth, async (req, res) => {
  const userId = String(req.user!.id);
  
  const parsed = identityExtendedSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ 
      error: 'invalid_body', 
      details: parsed.error.format() 
    });
  }

  try {
    // Get existing identity to check if it exists
    const existingResult = await QIdentities.getIdentityByUserId(userId);
    const [existing] = existingResult || [];

    if (!existing) {
      return res.status(404).json({ 
        error: 'identity_not_found',
        message: 'Please complete KYC first' 
      });
    }

    // Note: Extended identity fields (title, marital_status, place_of_birth, etc.) 
    // are not yet in the database schema. This endpoint is prepared for when those
    // columns are added via migration. For now, we just acknowledge the request.
    
    await audit({
      actorId: userId,
      action: 'profile.update_identity_extended',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: req.ip || null,
      meta: { 
        note: 'Extended identity fields not yet in schema',
        requestedFields: Object.keys(parsed.data) 
      }
    });

    return res.json({ 
      ok: true, 
      message: 'Identity details acknowledged (extended fields will be added in future update)' 
    });
  } catch (error) {
    console.error('[PUT /profile/complete/identity-extended] Error:', error);
    return res.status(500).json({ error: 'update_failed' });
  }
});

/**
 * PUT /profile/complete/contact
 * Complete contact details after KYC
 */
const completeContactSchema = z.object({
  mobile_country_code: z.string().min(1).max(10),
  mobile_number: z.string().min(1).max(20),
  allow_email: z.boolean().optional().default(true),
  allow_sms: z.boolean().optional().default(true),
  allow_phone: z.boolean().optional().default(false),
  allow_direct_mail: z.boolean().optional().default(false),
});

router.put('/profile/complete/contact', requireAuth, async (req, res) => {
  const userId = String(req.user!.id);
  
  const parsed = completeContactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ 
      error: 'invalid_body', 
      details: parsed.error.format() 
    });
  }

  try {
    // Get user email
    const userResult = await QUsers.getUserEmail(userId);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    await upsertContactDetails(userId, {
      mobileCountryCode: parsed.data.mobile_country_code,
      mobileNumber: parsed.data.mobile_number,
      email: user.email,
      allowEmail: parsed.data.allow_email,
      allowSms: parsed.data.allow_sms,
      allowPhone: parsed.data.allow_phone,
      allowDirectMail: parsed.data.allow_direct_mail,
    });

    // Update cell_phone on users table
    const fullNumber = `${parsed.data.mobile_country_code}${parsed.data.mobile_number}`;
    await QUsers.updateUserCellPhone(userId, fullNumber);

    await audit({
      actorId: userId,
      action: 'profile.update_contact',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: req.ip || null,
      meta: null
    });

    return res.json({ ok: true, message: 'Contact details updated successfully' });
  } catch (error) {
    console.error('[PUT /profile/complete/contact] Error:', error);
    return res.status(500).json({ error: 'update_failed' });
  }
});

/**
 * PUT /profile/complete/address
 * Complete address details after KYC
 */
const completeAddressSchema = z.object({
  residential: z.object({
    unit_number: z.string().max(20).optional(),
    building_name: z.string().max(200).optional(),
    street_number: z.string().max(20).optional(),
    street_name: z.string().max(200).optional(),
    address_line_1: z.string().max(500).optional(),
    address_line_2: z.string().max(500).optional(),
    suburb: z.string().max(200).optional(),
    city: z.string().min(1).max(200),
    region: z.string().max(200).optional(),
    postal_code: z.string().min(1).max(20),
    country: z.string().min(1).max(100),
  }),
  postal: z.object({
    sameAsResidential: z.boolean(),
    address_line_1: z.string().max(500).optional(),
    address_line_2: z.string().max(500).optional(),
    suburb: z.string().max(200).optional(),
    city: z.string().max(200).optional(),
    region: z.string().max(200).optional(),
    postal_code: z.string().max(20).optional(),
    country: z.string().max(100).optional(),
  }).optional(),
});

router.put('/profile/complete/address', requireAuth, async (req, res) => {
  const userId = String(req.user!.id);
  
  const parsed = completeAddressSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ 
      error: 'invalid_body', 
      details: parsed.error.format() 
    });
  }

  try {
    const residential = parsed.data.residential;
    
    // Update residential address
    await upsertAddress(userId, {
      addressType: 'RESIDENTIAL',
      ...(residential.unit_number && { unitNumber: residential.unit_number }),
      ...(residential.building_name && { buildingName: residential.building_name }),
      ...(residential.street_number && { streetNumber: residential.street_number }),
      ...(residential.street_name && { streetName: residential.street_name }),
      ...(residential.address_line_1 && { addressLine1: residential.address_line_1 }),
      ...(residential.address_line_2 && { addressLine2: residential.address_line_2 }),
      ...(residential.suburb && { suburb: residential.suburb }),
      city: residential.city,
      region: residential.region || 'Unknown',
      ...(residential.postal_code && { postalCode: residential.postal_code }),
      country: residential.country,
      isPrimary: true,
    });

    // Update postal address if provided
    if (parsed.data.postal) {
      const postal = parsed.data.postal;
      
      if (postal.sameAsResidential) {
        // Copy residential address as postal
        await upsertAddress(userId, {
          addressType: 'POSTAL',
          ...(residential.unit_number && { unitNumber: residential.unit_number }),
          ...(residential.building_name && { buildingName: residential.building_name }),
          ...(residential.street_number && { streetNumber: residential.street_number }),
          ...(residential.street_name && { streetName: residential.street_name }),
          ...(residential.address_line_1 && { addressLine1: residential.address_line_1 }),
          ...(residential.address_line_2 && { addressLine2: residential.address_line_2 }),
          ...(residential.suburb && { suburb: residential.suburb }),
          city: residential.city,
          region: residential.region || 'Unknown',
          ...(residential.postal_code && { postalCode: residential.postal_code }),
          country: residential.country,
          isPrimary: false,
        });
      } else if (postal.city && postal.postal_code && postal.country) {
        // Different postal address
        await upsertAddress(userId, {
          addressType: 'POSTAL',
          ...(postal.address_line_1 && { addressLine1: postal.address_line_1 }),
          ...(postal.address_line_2 && { addressLine2: postal.address_line_2 }),
          ...(postal.suburb && { suburb: postal.suburb }),
          city: postal.city,
          region: postal.region || 'Unknown',
          ...(postal.postal_code && { postalCode: postal.postal_code }),
          country: postal.country,
          isPrimary: false,
        });
      }
    }

    await audit({
      actorId: userId,
      action: 'profile.update_address',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: req.ip || null,
      meta: null
    });

    return res.json({ ok: true, message: 'Address updated successfully' });
  } catch (error) {
    console.error('[PUT /profile/complete/address] Error:', error);
    return res.status(500).json({ error: 'update_failed' });
  }
});

/**
 * PUT /profile/complete/employment
 * Complete employment details after KYC
 */
const completeEmploymentSchema = z.object({
  // New field: array of income source keys (replaces employment_status + srcfunds_*)
  income_sources: z.array(z.string().max(50)).min(1, 'Please select at least one source of income').optional(),
  // Legacy fields kept for backward compatibility
  employment_status: z.enum(['EMPLOYED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'STUDENT']).optional(),
  occupation: z.string().max(200).optional(),
  designation: z.string().max(200).optional(),
  employer_name: z.string().max(200).optional(),
  income_frequency: z.enum(['MONTHLY', 'WEEKLY', 'ANNUALLY']).optional(),
  total_monthly_income: z.number().min(0),
  married_in_community_of_property: z.boolean(),
  srcfunds_salary: z.boolean().optional().default(false),
  srcfunds_business: z.boolean().optional().default(false),
  srcfunds_investment: z.boolean().optional().default(false),
  srcfunds_pension: z.boolean().optional().default(false),
  srcfunds_other: z.boolean().optional().default(false),
  srcfunds_other_description: z.string().max(500).optional(),
});

router.put('/profile/complete/employment', requireAuth, async (req, res) => {
  const userId = String(req.user!.id);
  
  const parsed = completeEmploymentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ 
      error: 'invalid_body', 
      details: parsed.error.format() 
    });
  }

  try {
    // Validate: must have either income_sources OR at least one srcfunds_* flag
    const hasIncomeSources = parsed.data.income_sources && parsed.data.income_sources.length > 0;
    const hasSrcFunds = parsed.data.srcfunds_salary || 
                        parsed.data.srcfunds_business || 
                        parsed.data.srcfunds_investment || 
                        parsed.data.srcfunds_pension || 
                        parsed.data.srcfunds_other;
    
    if (!hasIncomeSources && !hasSrcFunds) {
      return res.status(400).json({ 
        error: 'invalid_body',
        message: 'Please select at least one source of income' 
      });
    }

    const employmentPayload: Parameters<typeof upsertEmployment>[1] = {
      totalMonthlyIncome: parsed.data.total_monthly_income,
      marriedInCommunityOfProperty: parsed.data.married_in_community_of_property,
    };

    if (hasIncomeSources) {
      employmentPayload.incomeSources = parsed.data.income_sources!;
    } else {
      // Legacy path
      if (parsed.data.employment_status) employmentPayload.employmentStatus = parsed.data.employment_status;
      employmentPayload.srcfundsSalary    = parsed.data.srcfunds_salary;
      employmentPayload.srcfundsBusiness  = parsed.data.srcfunds_business;
      employmentPayload.srcfundsInvestment = parsed.data.srcfunds_investment;
      employmentPayload.srcfundsPension   = parsed.data.srcfunds_pension;
      employmentPayload.srcfundsOther     = parsed.data.srcfunds_other;
    }

    if (parsed.data.occupation)                   employmentPayload.occupation = parsed.data.occupation;
    if (parsed.data.designation)                  employmentPayload.designation = parsed.data.designation;
    if (parsed.data.employer_name)                employmentPayload.employerName = parsed.data.employer_name;
    if (parsed.data.income_frequency)             employmentPayload.incomeFrequency = parsed.data.income_frequency;
    if (parsed.data.srcfunds_other_description)   employmentPayload.srcfundsOtherDescription = parsed.data.srcfunds_other_description;

    await upsertEmployment(userId, employmentPayload);

    await audit({
      actorId: userId,
      action: 'profile.update_employment',
      resourceType: 'user',
      resourceId: userId,
      applicationId: null,
      ip: req.ip || null,
      meta: null
    });

    return res.json({ ok: true, message: 'Employment details updated successfully' });
  } catch (error) {
    console.error('[PUT /profile/complete/employment] Error:', error);
    return res.status(500).json({ error: 'update_failed' });
  }
});

// ============================================================================
// NEW ENDPOINTS (using normalized tables - RECOMMENDED)
// ============================================================================

/**
 * GET /profile/complete
 * Returns complete user profile from normalized tables
 * Replaces the legacy /profile endpoint
 */
router.get('/profile/complete', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);

    // Get basic user info
    const userResult = await QUsers.getUserCompleteProfile(userId);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Get identity from normalized table
    const identityResult = await QIdentities.getIdentityForProfile(userId);
    const [identity] = identityResult || [];

    // Get contact details
    const contactResult = await QContactDetails.getContactDetailsByUserId(userId);
    let [contact] = contactResult || [];

    // Sync mobile number from users.cell_phone if contact.mobile_number is null
    if (contact && !contact.mobile_number && user.cell_phone) {
      // Parse cell_phone to extract country code and number
      const cellPhone = String(user.cell_phone);
      let mobileCountryCode = '+264'; // Default to Namibia
      let mobileNumber = cellPhone;
      
      // Try to extract country code (assumes format: +264812345678)
      if (cellPhone.startsWith('+')) {
        const match = cellPhone.match(/^(\+\d{1,4})(.+)$/);
        if (match && match[1] && match[2]) {
          mobileCountryCode = match[1];
          mobileNumber = match[2];
        }
      }
      
      // Return synced values in response (don't update DB here to avoid side effects on read)
      contact = {
        ...contact,
        mobile_country_code: mobileCountryCode,
        mobile_number: mobileNumber
      };
    }

    // Get addresses
    const addresses = await QAddresses.getAddressesByUserId(Number(userId));

    // Get employment
    const employment = await QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId));

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        cellPhone: user.cell_phone,
        roles: Array.isArray(user.roles) ? user.roles : JSON.parse(user.roles || '[]'),
        kycStatus: user.kyc_status,
        kycPassedAt: user.kyc_passed_at,
        kycValidUntil: user.kyc_valid_until,
        emailVerifiedAt: user.email_verified_at,
        createdAt: user.created_at,
        updatedAt: user.updated_at
      },
      identity: identity || null,
      contact: contact || null,
      addresses: addresses || [],
      employment: employment || null
    });
  } catch (err) {
    console.error('[profile/complete] Error:', err);
    return res.status(500).json({ error: 'profile_read_failed' });
  }
});

/**
 * PUT /profile/identity
 * Update identity information
 */
const identitySchema = z.object({
  title: z.string().optional(),
  firstName: z.string().min(1).max(160).optional(),
  middleName: z.string().max(160).optional(),
  lastName: z.string().min(1).max(160).optional(),
  dateOfBirth: z.string().optional(), // ISO date string
  sex: z.enum(['M', 'F', 'Other']).optional(),
  nationality: z.string().max(100).optional(),
  placeOfBirth: z.string().max(200).optional(),
  countryOfBirth: z.string().max(100).optional(),
  residenceStatus: z.string().max(50).optional(),
  qualificationLevel: z.enum(['Graduate', 'Other', 'Postgraduate degree (Other)', 'Postgraduate degree in a specialised field']).optional(),
  idType: z.string().max(50).optional(),
  idNumber: z.string().max(100).optional(),
  passportIssueDate: z.string().optional(),
  passportExpiryDate: z.string().optional(),
  passportIssuePlace: z.string().max(200).optional(),
  passportIssueCountry: z.string().max(100).optional(),
  maritalStatus: z.string().max(50).optional(),
  marriedInCommunityOfProperty: z.boolean().optional(),
  spouseFirstName: z.string().max(160).optional(),
  spouseLastName: z.string().max(160).optional(),
  spouseIdNumber: z.string().max(100).optional(),
  spouseDateOfBirth: z.string().optional(),
  hasMultipleCitizenships: z.boolean().optional(),
  isUsCitizen: z.boolean().optional(),
  hasForeignTaxObligations: z.boolean().optional(),
  complianceDetails: z.string().max(1000).optional(),
});

router.put('/profile/identity', requireAuth, async (req, res) => {
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);

    // Security: Block changes to sensitive fields
    if (parsed.data.idNumber !== undefined || parsed.data.dateOfBirth !== undefined) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(req.user?.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'sensitive_fields_locked',
        metadata: {
          attemptedFields: Object.keys(parsed.data).filter(k => ['idNumber', 'dateOfBirth'].includes(k)),
        },
      });
      return res.status(403).json({ 
        error: 'sensitive_fields_locked',
        message: 'ID number and date of birth cannot be changed after verification. Please contact support if you need to update these fields.'
      });
    }

    // Filter out undefined values for exactOptionalPropertyTypes
    const identityData: any = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        identityData[key] = value;
      }
    }

    await createOrUpdateIdentity(
      userId,
      identityData,
      null,
      {
        verificationSource: 'AGENT', // User self-updated
        verifiedAt: new Date(),
      }
    );

    // Mirror first_name / last_name back to the users table so the canonical
    // name columns are always in sync with what the user entered.
    if (identityData.firstName !== undefined || identityData.lastName !== undefined) {
      await QUsers.updateUserName(userId, identityData.firstName, identityData.lastName);
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.identity.update',
      resourceType: 'identity',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ ok: true, message: 'Identity updated successfully' });
  } catch (err) {
    console.error('[profile/identity] Error:', err);
    return res.status(500).json({ error: 'identity_update_failed' });
  }
});

/**
 * PUT /profile/contact
 * Update contact details
 */
const contactSchema = z.object({
  mobileCountryCode: z.string().max(10).optional(),
  mobileNumber: z.string().max(30).optional(),
  // Blank is allowed: the contact form shows account email as read-only and
  // sends "" when contact_details.email has not been filled yet.
  email: z.union([z.literal(''), z.string().email()]).optional(),
  allowEmail: z.boolean().optional(),
  allowSms: z.boolean().optional(),
  allowPhone: z.boolean().optional(),
  allowDirectMail: z.boolean().optional(),
});

router.put('/profile/contact', requireAuth, async (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);

    // Filter out undefined values for exactOptionalPropertyTypes
    const contactData: any = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined && value !== '') {
        contactData[key] = value;
      }
    }

    await upsertContactDetails(userId, contactData);

    // Also update cell_phone on users table if mobile number provided
    if (parsed.data.mobileNumber) {
      const fullNumber = `${parsed.data.mobileCountryCode || '+264'}${parsed.data.mobileNumber}`;
      await QUsers.updateUserCellPhone(userId, fullNumber);
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.contact.update',
      resourceType: 'contact_details',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ ok: true, message: 'Contact details updated successfully' });
  } catch (err) {
    console.error('[profile/contact] Error:', err);
    return res.status(500).json({ error: 'contact_update_failed' });
  }
});

/**
 * PUT /profile/address
 * Create or update an address
 */
const addressSchema = z.object({
  addressType: z.enum(['POSTAL', 'RESIDENTIAL']),
  unitNumber: z.string().max(50).optional(),
  buildingName: z.string().max(200).optional(),
  streetNumber: z.string().max(50).optional(),
  streetName: z.string().max(200).optional(),
  addressLine1: z.string().max(500).optional(),
  addressLine2: z.string().max(500).optional(),
  suburb: z.string().max(200).optional(),
  city: z.string().min(1, 'City is required').max(200),
  region: z.string().min(1, 'Region is required').max(200),
  postalCode: z.string().max(20).optional(),
  country: z.string().min(1, 'Country is required').max(100),
  isPrimary: z.boolean().optional(),
});

router.put('/profile/address', requireAuth, async (req, res) => {
  const parsed = addressSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);

    // Filter out undefined values for exactOptionalPropertyTypes compliance
    const addressData: any = {
      addressType: parsed.data.addressType,
      city: parsed.data.city,
      region: parsed.data.region,
      country: parsed.data.country,
    };
    if (parsed.data.unitNumber !== undefined) addressData.unitNumber = parsed.data.unitNumber;
    if (parsed.data.buildingName !== undefined) addressData.buildingName = parsed.data.buildingName;
    if (parsed.data.streetNumber !== undefined) addressData.streetNumber = parsed.data.streetNumber;
    if (parsed.data.streetName !== undefined) addressData.streetName = parsed.data.streetName;
    if (parsed.data.addressLine1 !== undefined) addressData.addressLine1 = parsed.data.addressLine1;
    if (parsed.data.addressLine2 !== undefined) addressData.addressLine2 = parsed.data.addressLine2;
    if (parsed.data.suburb !== undefined) addressData.suburb = parsed.data.suburb;
    if (parsed.data.postalCode !== undefined) addressData.postalCode = parsed.data.postalCode;
    if (parsed.data.isPrimary !== undefined) addressData.isPrimary = parsed.data.isPrimary;
    const addressId = await upsertAddress(userId, addressData);

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.address.update',
      resourceType: 'address',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, addressId, addressType: parsed.data.addressType },
    });
    return res.json({ 
      ok: true, 
      message: 'Address updated successfully',
      addressId 
    });
  } catch (err) {
    console.error('[profile/address] Error:', err);
    return res.status(500).json({ error: 'address_update_failed' });
  }
});

/**
 * PUT /profile/employment
 * Update employment details
 */
const employmentSchema = z.object({
  // New field: array of income source keys
  incomeSources: z.array(z.string().max(50)).optional(),
  // Legacy fields kept for backward compatibility
  employmentStatus: z.string().max(50).optional(),
  occupation: z.string().max(200).optional(),
  designation: z.string().max(200).optional(),
  employerName: z.string().max(200).optional(),
  incomeFrequency: z.string().max(50).optional(),
  totalMonthlyIncome: z.number().optional(),
  marriedInCommunityOfProperty: z.boolean().optional(),
  srcfundsSalary: z.boolean().optional(),
  srcfundsBusiness: z.boolean().optional(),
  srcfundsInvestment: z.boolean().optional(),
  srcfundsPension: z.boolean().optional(),
  srcfundsOther: z.boolean().optional(),
  srcfundsOtherDescription: z.string().max(500).optional(),
});

router.put('/profile/employment', requireAuth, async (req, res) => {
  const parsed = employmentSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);

    const employmentData: Parameters<typeof upsertEmployment>[1] = {};
    if (parsed.data.incomeSources !== undefined)            employmentData.incomeSources = parsed.data.incomeSources;
    if (parsed.data.employmentStatus !== undefined)         employmentData.employmentStatus = parsed.data.employmentStatus;
    if (parsed.data.occupation !== undefined)               employmentData.occupation = parsed.data.occupation;
    if (parsed.data.designation !== undefined)              employmentData.designation = parsed.data.designation;
    if (parsed.data.employerName !== undefined)             employmentData.employerName = parsed.data.employerName;
    if (parsed.data.incomeFrequency !== undefined)          employmentData.incomeFrequency = parsed.data.incomeFrequency;
    if (parsed.data.totalMonthlyIncome !== undefined)       employmentData.totalMonthlyIncome = parsed.data.totalMonthlyIncome;
    if (parsed.data.marriedInCommunityOfProperty !== undefined) employmentData.marriedInCommunityOfProperty = parsed.data.marriedInCommunityOfProperty;
    if (parsed.data.srcfundsSalary !== undefined)           employmentData.srcfundsSalary = parsed.data.srcfundsSalary;
    if (parsed.data.srcfundsBusiness !== undefined)         employmentData.srcfundsBusiness = parsed.data.srcfundsBusiness;
    if (parsed.data.srcfundsInvestment !== undefined)       employmentData.srcfundsInvestment = parsed.data.srcfundsInvestment;
    if (parsed.data.srcfundsPension !== undefined)          employmentData.srcfundsPension = parsed.data.srcfundsPension;
    if (parsed.data.srcfundsOther !== undefined)            employmentData.srcfundsOther = parsed.data.srcfundsOther;
    if (parsed.data.srcfundsOtherDescription !== undefined) employmentData.srcfundsOtherDescription = parsed.data.srcfundsOtherDescription;

    await upsertEmployment(userId, employmentData);

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.employment.update',
      resourceType: 'employment_details',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ ok: true, message: 'Employment details updated successfully' });
  } catch (err) {
    console.error('[profile/employment] Error:', err);
    return res.status(500).json({ error: 'employment_update_failed' });
  }
});

// ============================================================================
// PROFILE SECURITY ENDPOINTS
// ============================================================================

/**
 * GET /profile/can-change-password
 * Check if user can change their password (PayToday users cannot)
 */
router.get('/profile/can-change-password', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user!.id);

    const userResult = await QUsers.getUserPasswordAndPayTodayId(userId);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // PayToday users have password_hash = '-' or have paytoday_user_id set
    const canChange = user.password_hash !== '-' && !user.paytoday_user_id;

    return res.json({ 
      canChangePassword: canChange,
      isPayTodayUser: !!user.paytoday_user_id || user.password_hash === '-'
    });
  } catch (err) {
    console.error('[profile/can-change-password] Error:', err);
    return res.status(500).json({ error: 'check_failed' });
  }
});

/**
 * POST /profile/change-password
 * Change user password with current password verification
 */
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

router.post('/profile/change-password', requireAuth, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);
    const { currentPassword, newPassword } = parsed.data;

    // Get user
    const userResult = await QUsers.getUserForPasswordChange(userId);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if PayToday user
    if (user.password_hash === '-' || user.paytoday_user_id) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(userId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'paytoday_user_cannot_change_password',
      });
      return res.status(403).json({ 
        error: 'paytoday_user_cannot_change_password',
        message: 'Your password is managed by PayToday. Please use PayToday to change your password.'
      });
    }

    // Verify current password
    const passwordValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!passwordValid) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        userId: String(userId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'invalid_current_password',
      });
      return res.status(401).json({ error: 'invalid_current_password' });
    }

    // Validate new password
    const validation = await validatePasswordStrength(newPassword);
    if (!validation.isValid) {
      return res.status(400).json({ error: 'weak_password', message: validation.reason });
    }

    // Hash new password
    const newPasswordHash = await bcrypt.hash(newPassword, 12);

    // Update password
    await QUsers.updatePasswordHash(userId, newPasswordHash);

    // Send confirmation email
    try {
      await sendPasswordChanged({ email: user.email });
    } catch (emailErr) {
      console.error('[profile/change-password] Failed to send confirmation email:', emailErr);
      // Continue even if email fails
    }

    // Log audit event
    await audit({
      actorId: userId,
      action: 'PASSWORD_CHANGED',
      resourceType: 'user',
      resourceId: userId,
      meta: { method: 'profile_settings' },
    });

    return res.json({ ok: true, message: 'Password changed successfully' });
  } catch (err) {
    console.error('[profile/change-password] Error:', err);
    return res.status(500).json({ error: 'password_change_failed' });
  }
});

/**
 * POST /profile/change-email
 * Request email change with verification
 */
const changeEmailSchema = z.object({
  newEmail: z.string().email(),
});

router.post('/profile/change-email', requireAuth, async (req, res) => {
  const parsed = changeEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const userId = String(req.user!.id);
    const { newEmail } = parsed.data;
    const newEmailLower = newEmail.toLowerCase();

    // Get current user
    const userResult = await QUsers.getUserForEmailChange(userId);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if email is the same
    if (user.email.toLowerCase() === newEmailLower) {
      return res.status(400).json({ error: 'same_email', message: 'New email is the same as current email' });
    }

    // Check if email already exists
    const existingUserResult = await QUsers.checkEmailExistsExcludingUser(newEmailLower, userId);
    const [existingUser] = existingUserResult || [];

    if (existingUser) {
      return res.status(409).json({ error: 'email_already_exists', message: 'This email is already in use' });
    }

    // Generate verification token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Store pending email change
    await QUsers.setPendingEmailChange(userId, newEmailLower, token, expiresAt);

    // Send verification email
    const frontendUrl = config.urls.frontend || config.urls.nextPublicApi || 'http://localhost:3000';
    const verificationUrl = `${frontendUrl}/verify-email-change?token=${token}`;

    try {
      await sendEmailChangeInitiated({ email: newEmailLower, newEmail: newEmailLower, verificationUrl });
    } catch (emailErr) {
      console.error('[profile/change-email] Failed to send verification email:', emailErr);
      // Rollback pending email change
      await QUsers.clearPendingEmailChange(userId);
      return res.status(500).json({ error: 'email_send_failed', message: 'Failed to send verification email' });
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'profile.email_change.request',
      resourceType: 'user',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ 
      ok: true, 
      message: 'Verification email sent. Please check your new email address.',
      pendingEmail: newEmailLower
    });
  } catch (err) {
    console.error('[profile/change-email] Error:', err);
    return res.status(500).json({ error: 'email_change_request_failed' });
  }
});

/**
 * POST /profile/verify-email-change
 * Verify email change with token
 */
const verifyEmailChangeSchema = z.object({
  token: z.string().min(1),
});

router.post('/profile/verify-email-change', async (req, res) => {
  const parsed = verifyEmailChangeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    const { users: QUsers } = await import('../queries');
    const { token } = parsed.data;

    // Find user with this token
    const userResult = await QUsers.getUserByEmailChangeToken(token);
    const [user] = userResult || [];

    if (!user) {
      return res.status(404).json({ error: 'invalid_token', message: 'Invalid or expired verification token' });
    }

    // Check if token is expired
    if (new Date() > new Date(user.email_change_token_expires_at)) {
      return res.status(400).json({ error: 'token_expired', message: 'Verification token has expired' });
    }

    if (!user.pending_email) {
      return res.status(400).json({ error: 'no_pending_email', message: 'No pending email change found' });
    }

    const oldEmail = user.email;
    const newEmail = user.pending_email;

    // Update email in users table (clears pending email fields automatically)
    await QUsers.updateUserEmail(user.id, newEmail);

    // Update email in contact_details if exists
    await QUsers.updateContactDetailsEmail(user.id, newEmail);

    // Send confirmation to old email
    try {
      await sendEmailChangeConfirmed({ email: oldEmail, newEmail });
    } catch (emailErr) {
      console.error('[profile/verify-email-change] Failed to send confirmation to old email:', emailErr);
    }

    // Log audit event
    await audit({
      actorId: user.id,
      action: 'EMAIL_CHANGED',
      resourceType: 'user',
      resourceId: user.id,
      meta: { oldEmail, newEmail },
    });

    return res.json({ 
      ok: true, 
      message: 'Email address changed successfully',
      newEmail
    });
  } catch (err) {
    console.error('[profile/verify-email-change] Error:', err);
    return res.status(500).json({ error: 'email_verification_failed' });
  }
});

export default router;

