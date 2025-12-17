import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { createOrUpdateIdentity } from '../services/identityService';
import { upsertContactDetails } from '../services/contactService';
import { upsertAddress } from '../services/addressService';
import { upsertEmployment } from '../services/employmentService';
import { checkProfileCompleteness } from '../services/profileCompletenessService';
import { normalizeIdentityData } from '../services/normalizeIdentity';
import { audit } from '../services/audit';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { validatePasswordStrength } from '../services/passwordValidation';
import { sendMail } from '../services/mailer';
import { config } from '../config/config';

const router = Router();

// ============================================================================
// LEGACY ENDPOINTS (for backward compatibility - will be deprecated)
// ============================================================================

// GET /profile — returns merged user + profile (legacy) and dynamic KYC answers snapshot
router.get('/profile', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const uid = req.user!.id;
    const [u] = await AppDataSource.query('SELECT TOP 1 id, email, cell_phone, roles, password_reset_required FROM users WHERE id=@0', [uid]);
    const [p] = await AppDataSource.query('SELECT TOP 1 * FROM user_profiles WHERE user_id=@0', [uid]);

    // Parse roles from JSON string to array (roles are stored as JSON string in database)
    const roles: string[] = u?.roles 
      ? (Array.isArray(u.roles) ? u.roles : JSON.parse(u.roles || '[]'))
      : [];

    // KYC data is now in normalized tables (identities, contact_details, addresses, employment_details)
    // Use /profile/complete endpoint for normalized data

    // SQL Server BIT type can return either number (1/0) or boolean (true/false) depending on driver
    const passwordResetRequired = u?.password_reset_required === 1 || u?.password_reset_required === true;
    
    return res.json({
      id: u?.id,
      email: u?.email,
      cellPhone: u?.cell_phone || null,
      roles, // Include roles so user maintains their role after hard refresh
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const uid = req.user!.id;

    // Update cell phone on users
    if (parsed.data.cellphone_number !== undefined) {
      await AppDataSource.query('UPDATE users SET cell_phone=@1 WHERE id=@0', [uid, parsed.data.cellphone_number || null]);
    }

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Get existing identity to check if it exists
    const [existing] = await AppDataSource.query(
      'SELECT TOP 1 id FROM identities WHERE user_id = @0',
      [userId]
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Get user email
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 email FROM users WHERE id = @0',
      [userId]
    );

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
    await AppDataSource.query(
      'UPDATE users SET cell_phone=@1, updated_at=GETUTCDATE() WHERE id=@0',
      [userId, fullNumber]
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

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
  employment_status: z.enum(['EMPLOYED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'STUDENT']),
  occupation: z.string().max(200).optional(),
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Validate: at least one source of funds must be selected
    const hasSrcFunds = parsed.data.srcfunds_salary || 
                        parsed.data.srcfunds_business || 
                        parsed.data.srcfunds_investment || 
                        parsed.data.srcfunds_pension || 
                        parsed.data.srcfunds_other;
    
    if (!hasSrcFunds) {
      return res.status(400).json({ 
        error: 'invalid_body',
        message: 'Please select at least one source of funds' 
      });
    }

    await upsertEmployment(userId, {
      employmentStatus: parsed.data.employment_status,
      ...(parsed.data.occupation && { occupation: parsed.data.occupation }),
      ...(parsed.data.employer_name && { employerName: parsed.data.employer_name }),
      ...(parsed.data.income_frequency && { incomeFrequency: parsed.data.income_frequency }),
      totalMonthlyIncome: parsed.data.total_monthly_income,
      marriedInCommunityOfProperty: parsed.data.married_in_community_of_property,
      srcfundsSalary: parsed.data.srcfunds_salary,
      srcfundsBusiness: parsed.data.srcfunds_business,
      srcfundsInvestment: parsed.data.srcfunds_investment,
      srcfundsPension: parsed.data.srcfunds_pension,
      srcfundsOther: parsed.data.srcfunds_other,
      ...(parsed.data.srcfunds_other_description && { srcfundsOtherDescription: parsed.data.srcfunds_other_description }),
    });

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    // Get basic user info
    const [user] = await AppDataSource.query(
      `SELECT id, email, cell_phone, roles, kyc_status, kyc_passed_at, kyc_valid_until, 
              email_verified_at, created_at, updated_at
       FROM users WHERE id=@0`,
      [userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Get identity from normalized table
    const [identity] = await AppDataSource.query(
      `SELECT id, title, first_name, middle_name, last_name, date_of_birth, sex, 
              nationality, place_of_birth, country_of_birth, residence_status,
              id_type, id_number, passport_issue_date, passport_expiry_date,
              passport_issue_place, passport_issue_country,
              verification_source, verified_at, confidence_score, created_at, updated_at
       FROM identities WHERE user_id=@0 
       ORDER BY created_at DESC`,
      [userId]
    );

    // Get contact details
    const [contact] = await AppDataSource.query(
      `SELECT id, mobile_country_code, mobile_number, email,
              allow_email, allow_sms, allow_phone, allow_direct_mail,
              created_at, updated_at
       FROM contact_details WHERE user_id=@0`,
      [userId]
    );

    // Get addresses
    const addresses = await AppDataSource.query(
      `SELECT id, address_type, unit_number, building_name, street_number, street_name,
              address_line_1, address_line_2, suburb, city, region, postal_code, country, 
              is_primary, created_at, updated_at
       FROM addresses WHERE user_id=@0
       ORDER BY is_primary DESC, created_at DESC`,
      [userId]
    );

    // Get employment
    const [employment] = await AppDataSource.query(
      `SELECT id, employment_status, occupation, employer_name, income_frequency,
              total_monthly_income, married_in_community_of_property,
              srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
              srcfunds_other, srcfunds_other_description,
              created_at, updated_at
       FROM employment_details WHERE user_id=@0`,
      [userId]
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    // Security: Block changes to sensitive fields
    if (parsed.data.idNumber !== undefined || parsed.data.dateOfBirth !== undefined) {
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
  email: z.string().email().optional(),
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    // Filter out undefined values for exactOptionalPropertyTypes
    const contactData: any = {};
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        contactData[key] = value;
      }
    }

    await upsertContactDetails(userId, contactData);

    // Also update cell_phone on users table if mobile number provided
    if (parsed.data.mobileNumber) {
      const fullNumber = `${parsed.data.mobileCountryCode || '+264'}${parsed.data.mobileNumber}`;
      await AppDataSource.query(
        'UPDATE users SET cell_phone=@1, updated_at=GETUTCDATE() WHERE id=@0',
        [userId, fullNumber]
      );
    }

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    // Use validated data directly - required fields are now enforced by schema
    const addressId = await upsertAddress(userId, parsed.data);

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
  employmentStatus: z.string().max(50).optional(),
  occupation: z.string().max(200).optional(),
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);
    const now = new Date();

    // Check if employment details exist
    const [existing] = await AppDataSource.query(
      'SELECT TOP 1 id FROM employment_details WHERE user_id=@0',
      [userId]
    );

    if (existing) {
      // Update existing
      await AppDataSource.query(
        `UPDATE employment_details 
         SET employment_status = COALESCE(@1, employment_status),
             occupation = COALESCE(@2, occupation),
             employer_name = COALESCE(@3, employer_name),
             income_frequency = COALESCE(@4, income_frequency),
             total_monthly_income = COALESCE(@5, total_monthly_income),
             married_in_community_of_property = COALESCE(@6, married_in_community_of_property),
             srcfunds_salary = COALESCE(@7, srcfunds_salary),
             srcfunds_business = COALESCE(@8, srcfunds_business),
             srcfunds_investment = COALESCE(@9, srcfunds_investment),
             srcfunds_pension = COALESCE(@10, srcfunds_pension),
             srcfunds_other = COALESCE(@11, srcfunds_other),
             srcfunds_other_description = COALESCE(@12, srcfunds_other_description),
             updated_at = @13
         WHERE user_id = @0`,
        [
          userId,
          parsed.data.employmentStatus || null,
          parsed.data.occupation || null,
          parsed.data.employerName || null,
          parsed.data.incomeFrequency || null,
          parsed.data.totalMonthlyIncome || null,
          parsed.data.marriedInCommunityOfProperty !== undefined ? (parsed.data.marriedInCommunityOfProperty ? 1 : 0) : null,
          parsed.data.srcfundsSalary !== undefined ? (parsed.data.srcfundsSalary ? 1 : 0) : null,
          parsed.data.srcfundsBusiness !== undefined ? (parsed.data.srcfundsBusiness ? 1 : 0) : null,
          parsed.data.srcfundsInvestment !== undefined ? (parsed.data.srcfundsInvestment ? 1 : 0) : null,
          parsed.data.srcfundsPension !== undefined ? (parsed.data.srcfundsPension ? 1 : 0) : null,
          parsed.data.srcfundsOther !== undefined ? (parsed.data.srcfundsOther ? 1 : 0) : null,
          parsed.data.srcfundsOtherDescription || null,
          now
        ]
      );
    } else {
      // Insert new
      await AppDataSource.query(
        `INSERT INTO employment_details (
          user_id, employment_status, occupation, employer_name, income_frequency,
          total_monthly_income, married_in_community_of_property,
          srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
          srcfunds_other, srcfunds_other_description, created_at, updated_at
        ) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14)`,
        [
          userId,
          parsed.data.employmentStatus || null,
          parsed.data.occupation || null,
          parsed.data.employerName || null,
          parsed.data.incomeFrequency || null,
          parsed.data.totalMonthlyIncome || null,
          parsed.data.marriedInCommunityOfProperty ? 1 : 0,
          parsed.data.srcfundsSalary ? 1 : 0,
          parsed.data.srcfundsBusiness ? 1 : 0,
          parsed.data.srcfundsInvestment ? 1 : 0,
          parsed.data.srcfundsPension ? 1 : 0,
          parsed.data.srcfundsOther ? 1 : 0,
          parsed.data.srcfundsOtherDescription || null,
          now,
          now
        ]
      );
    }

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    const [user] = await AppDataSource.query(
      'SELECT TOP 1 password_hash, paytoday_user_id FROM users WHERE id=@0',
      [userId]
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);
    const { currentPassword, newPassword } = parsed.data;

    // Get user
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 id, email, password_hash, paytoday_user_id FROM users WHERE id=@0',
      [userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if PayToday user
    if (user.password_hash === '-' || user.paytoday_user_id) {
      return res.status(403).json({ 
        error: 'paytoday_user_cannot_change_password',
        message: 'Your password is managed by PayToday. Please use PayToday to change your password.'
      });
    }

    // Verify current password
    const passwordValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!passwordValid) {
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
    await AppDataSource.query(
      'UPDATE users SET password_hash=@1, updated_at=GETUTCDATE() WHERE id=@0',
      [userId, newPasswordHash]
    );

    // Send confirmation email
    try {
      await sendMail({
        to: user.email,
        subject: 'Password Changed Successfully',
        text: `Your password has been changed successfully. If you did not make this change, please contact support immediately.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">Password Changed</h2>
            <p>Your password has been changed successfully.</p>
            <p>If you did not make this change, please contact support immediately.</p>
            <p style="margin-top: 30px; color: #666; font-size: 12px;">
              This is an automated message from NedAccess. Please do not reply to this email.
            </p>
          </div>
        `,
        from: config.email.sendgrid.fromEmail || config.email.fromAddress,
      });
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);
    const { newEmail } = parsed.data;
    const newEmailLower = newEmail.toLowerCase();

    // Get current user
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 id, email FROM users WHERE id=@0',
      [userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    // Check if email is the same
    if (user.email.toLowerCase() === newEmailLower) {
      return res.status(400).json({ error: 'same_email', message: 'New email is the same as current email' });
    }

    // Check if email already exists
    const [existingUser] = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE email=@0 AND id!=@1',
      [newEmailLower, userId]
    );

    if (existingUser) {
      return res.status(409).json({ error: 'email_already_exists', message: 'This email is already in use' });
    }

    // Generate verification token
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Store pending email change
    await AppDataSource.query(
      `UPDATE users 
       SET pending_email=@1, email_change_token=@2, email_change_token_expires_at=@3, updated_at=GETUTCDATE() 
       WHERE id=@0`,
      [userId, newEmailLower, token, expiresAt]
    );

    // Send verification email
    const frontendUrl = config.urls.frontend || config.urls.nextPublicApi || 'http://localhost:3000';
    const verificationUrl = `${frontendUrl}/verify-email-change?token=${token}`;

    try {
      await sendMail({
        to: newEmailLower,
        subject: 'Verify Your New Email Address',
        text: `Please verify your new email address by clicking the following link: ${verificationUrl}\n\nThis link will expire in 24 hours.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">Verify Your New Email Address</h2>
            <p>You requested to change your email address. Please click the button below to verify your new email address.</p>
            <div style="text-align: center; margin: 30px 0;">
              <a href="${verificationUrl}" style="background-color: #007bff; color: white; padding: 12px 30px; text-decoration: none; border-radius: 4px; display: inline-block;">
                Verify Email Address
              </a>
            </div>
            <p>Or copy and paste this link into your browser:</p>
            <p style="word-break: break-all; color: #666;">${verificationUrl}</p>
            <p style="color: #999; font-size: 12px; margin-top: 30px;">
              This link will expire in 24 hours. If you did not request this change, please ignore this email.
            </p>
          </div>
        `,
        from: config.email.sendgrid.fromEmail || config.email.fromAddress,
      });
    } catch (emailErr) {
      console.error('[profile/change-email] Failed to send verification email:', emailErr);
      // Rollback pending email change
      await AppDataSource.query(
        'UPDATE users SET pending_email=NULL, email_change_token=NULL, email_change_token_expires_at=NULL WHERE id=@0',
        [userId]
      );
      return res.status(500).json({ error: 'email_send_failed', message: 'Failed to send verification email' });
    }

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const { token } = parsed.data;

    // Find user with this token
    const [user] = await AppDataSource.query(
      `SELECT TOP 1 id, email, pending_email, email_change_token_expires_at 
       FROM users 
       WHERE email_change_token=@0`,
      [token]
    );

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

    // Update email in users table
    await AppDataSource.query(
      `UPDATE users 
       SET email=@1, pending_email=NULL, email_change_token=NULL, email_change_token_expires_at=NULL, 
           email_verified_at=GETUTCDATE(), updated_at=GETUTCDATE() 
       WHERE id=@0`,
      [user.id, newEmail]
    );

    // Update email in contact_details if exists
    await AppDataSource.query(
      'UPDATE contact_details SET email=@1, updated_at=GETUTCDATE() WHERE user_id=@0',
      [user.id, newEmail]
    );

    // Send confirmation to old email
    try {
      await sendMail({
        to: oldEmail,
        subject: 'Email Address Changed',
        text: `Your email address has been changed to ${newEmail}. If you did not make this change, please contact support immediately.`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">Email Address Changed</h2>
            <p>Your email address has been successfully changed to <strong>${newEmail}</strong>.</p>
            <p>If you did not make this change, please contact support immediately.</p>
          </div>
        `,
        from: config.email.sendgrid.fromEmail || config.email.fromAddress,
      });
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

