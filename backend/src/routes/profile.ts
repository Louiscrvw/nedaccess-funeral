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

const router = Router();

// ============================================================================
// LEGACY ENDPOINTS (for backward compatibility - will be deprecated)
// ============================================================================

// GET /profile — returns merged user + profile (legacy) and dynamic KYC answers snapshot
router.get('/profile', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const uid = req.user!.id;
    const [u] = await AppDataSource.query('SELECT TOP 1 id, email, cell_phone FROM users WHERE id=@0', [uid]);
    const [p] = await AppDataSource.query('SELECT TOP 1 * FROM user_profiles WHERE user_id=@0', [uid]);

    // KYC data is now in normalized tables (identities, contact_details, addresses, employment_details)
    // Use /profile/complete endpoint for normalized data

    return res.json({
      id: u?.id,
      email: u?.email,
      cellPhone: u?.cell_phone || null,
      profile: p || null,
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
  place_of_birth: z.string().max(200).optional(),
  country_of_birth: z.string().max(100).optional(),
  residence_status: z.string().max(50).optional(),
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
      unitNumber: residential.unit_number,
      buildingName: residential.building_name,
      streetNumber: residential.street_number,
      streetName: residential.street_name,
      addressLine1: residential.address_line_1 || `${residential.street_number || ''} ${residential.street_name || ''}`.trim(),
      addressLine2: residential.address_line_2,
      suburb: residential.suburb,
      city: residential.city,
      region: residential.region || 'Unknown',
      postalCode: residential.postal_code,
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
          unitNumber: residential.unit_number,
          buildingName: residential.building_name,
          streetNumber: residential.street_number,
          streetName: residential.street_name,
          addressLine1: residential.address_line_1 || `${residential.street_number || ''} ${residential.street_name || ''}`.trim(),
          addressLine2: residential.address_line_2,
          suburb: residential.suburb,
          city: residential.city,
          region: residential.region || 'Unknown',
          postalCode: residential.postal_code,
          country: residential.country,
          isPrimary: false,
        });
      } else if (postal.city && postal.postal_code && postal.country) {
        // Different postal address
        await upsertAddress(userId, {
          addressType: 'POSTAL',
          addressLine1: postal.address_line_1 || '',
          addressLine2: postal.address_line_2,
          suburb: postal.suburb,
          city: postal.city,
          region: postal.region || 'Unknown',
          postalCode: postal.postal_code,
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
      occupation: parsed.data.occupation,
      employerName: parsed.data.employer_name,
      incomeFrequency: parsed.data.income_frequency,
      totalMonthlyIncome: parsed.data.total_monthly_income,
      marriedInCommunityOfProperty: parsed.data.married_in_community_of_property,
      srcfundsSalary: parsed.data.srcfunds_salary,
      srcfundsBusiness: parsed.data.srcfunds_business,
      srcfundsInvestment: parsed.data.srcfunds_investment,
      srcfundsPension: parsed.data.srcfunds_pension,
      srcfundsOther: parsed.data.srcfunds_other,
      srcfundsOtherDescription: parsed.data.srcfunds_other_description,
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
       FROM identities WHERE user_id=@0`,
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
  idType: z.string().max(50).optional(),
  idNumber: z.string().max(100).optional(),
  passportIssueDate: z.string().optional(),
  passportExpiryDate: z.string().optional(),
  passportIssuePlace: z.string().max(200).optional(),
  passportIssueCountry: z.string().max(100).optional(),
});

router.put('/profile/identity', requireAuth, async (req, res) => {
  const parsed = identitySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String(req.user!.id);

    await createOrUpdateIdentity(
      userId,
      parsed.data,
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

    await upsertContactDetails(userId, parsed.data);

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
  city: z.string().max(200).optional(),
  region: z.string().max(200).optional(),
  postalCode: z.string().max(20).optional(),
  country: z.string().max(100).optional(),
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

    // Ensure required fields are present
    const addressData = {
      ...parsed.data,
      city: parsed.data.city || '',
      region: parsed.data.region || '',
      country: parsed.data.country || 'Namibia'
    };
    const addressId = await upsertAddress(userId, addressData as any);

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

export default router;

