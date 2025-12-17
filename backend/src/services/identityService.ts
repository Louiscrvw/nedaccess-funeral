import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

/**
 * Normalize sex/gender value to match database constraint: 'M', 'F', 'Other', or null
 * Handles various inputs from AWS Textract and manual entry
 */
export function normalizeSex(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') {
    return null;
  }
  
  const upper = value.trim().toUpperCase();
  
  // Handle full words
  if (upper === 'MALE' || upper === 'MAN' || upper === 'M') {
    return 'M';
  }
  if (upper === 'FEMALE' || upper === 'WOMAN' || upper === 'F') {
    return 'F';
  }
  
  // Handle if it starts with M or F
  if (upper.startsWith('M')) {
    return 'M';
  }
  if (upper.startsWith('F')) {
    return 'F';
  }
  
  // Handle 'Other' or unknown values
  if (upper === 'OTHER' || upper === 'O' || upper === 'X' || upper === 'NON-BINARY' || upper === 'NONBINARY') {
    return 'Other';
  }
  
  // Return null for unrecognized values (constraint allows null)
  return null;
}

export interface IdentityData {
  title?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string;
  sex?: string;
  nationality?: string;
  placeOfBirth?: string;
  countryOfBirth?: string;
  residenceStatus?: string;
  maritalStatus?: string;
  qualificationLevel?: 'Graduate' | 'Other' | 'Postgraduate degree (Other)' | 'Postgraduate degree in a specialised field';
  // Spouse details (for married in community of property)
  marriedInCommunityOfProperty?: boolean;
  spouseFirstName?: string;
  spouseLastName?: string;
  spouseIdNumber?: string;
  spouseDateOfBirth?: string;
  idType?: string;
  idNumber?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  passportIssuePlace?: string;
  passportIssueCountry?: string;
  // Compliance fields
  hasMultipleCitizenships?: boolean;
  isUsCitizen?: boolean;
  hasForeignTaxObligations?: boolean;
  complianceDetails?: string;
}

export interface IdentityVerification {
  verificationSource: 'AWS' | 'AGENT';
  verifiedAt?: Date;
  verifiedByAgentId?: string;
  confidenceScore?: number;
  extractedDataJson?: string;
}

/**
 * Create or update identity record for a user
 */
export async function createOrUpdateIdentity(
  userId: string,
  identityData: IdentityData,
  kycSessionId: string | null,
  verification: IdentityVerification,
  queryRunner?: QueryRunner
): Promise<void> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  console.log('[IDENTITY_SERVICE] createOrUpdateIdentity called for user', userId, 'with kycSessionId', kycSessionId);

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const now = new Date();

    // Check if identity exists by user_id only (not by id_number to prevent stealing)
    console.log('[IDENTITY_SERVICE] Checking for existing identity with userId:', userId);
    const existing = await qr.query(
      'SELECT TOP 1 id, user_id FROM identities WHERE user_id=@0',
      [userId]
    );
    console.log('[IDENTITY_SERVICE] Existing identity check result:', existing?.length ? 'Found' : 'Not found');

    // Check if ID number belongs to a different user (prevent cross-user overwrites)
    if (identityData.idNumber) {
      const duplicateIdCheck = await qr.query(
        'SELECT TOP 1 user_id FROM identities WHERE id_number=@0 AND user_id != @1',
        [identityData.idNumber, userId]
      );
      
      if (duplicateIdCheck.length > 0) {
        console.error('[IDENTITY_SERVICE] ID number', identityData.idNumber, 'already belongs to user', duplicateIdCheck[0].user_id);
        throw new Error('ID_NUMBER_BELONGS_TO_ANOTHER_USER');
      }
    }

    // Normalize sex value to match database constraint ('M', 'F', 'Other', or null)
    const normalizedSex = normalizeSex(identityData.sex);

    if (existing && existing.length > 0) {
      // Update existing identity - only update fields that are actually provided
      // IMPORTANT: Only update kyc_session_id if explicitly provided (not null)
      // This prevents profile updates from wiping out the KYC session link
      const updates: string[] = ['user_id = @0', 'updated_at = @1'];
      const params: any[] = [userId, now];
      let paramIndex = 2;
      
      // Only update kyc_session_id if a non-null value is provided
      if (kycSessionId !== null) {
        updates.push(`kyc_session_id = @${paramIndex}`);
        params.push(kycSessionId);
        paramIndex++;
      }
      
      // Always update verification fields
      updates.push(`verification_source = @${paramIndex}`);
      params.push(verification.verificationSource);
      paramIndex++;
      
      updates.push(`verified_at = @${paramIndex}`);
      params.push(verification.verifiedAt || now);
      paramIndex++;

      // Only add fields that are actually provided (not undefined)
      const addField = (field: string, value: any) => {
        if (value !== undefined) {
          updates.push(`${field} = @${paramIndex}`);
          params.push(value === '' ? null : value);
          paramIndex++;
        }
      };

      addField('title', identityData.title);
      addField('first_name', identityData.firstName);
      addField('middle_name', identityData.middleName);
      addField('last_name', identityData.lastName);
      addField('date_of_birth', identityData.dateOfBirth);
      if (identityData.sex !== undefined) {
        addField('sex', normalizedSex);
      }
      addField('nationality', identityData.nationality);
      addField('place_of_birth', identityData.placeOfBirth);
      addField('country_of_birth', identityData.countryOfBirth);
      addField('residence_status', identityData.residenceStatus);
      addField('marital_status', identityData.maritalStatus);
      addField('qualification_level', identityData.qualificationLevel);
      if (identityData.marriedInCommunityOfProperty !== undefined) {
        addField('married_in_community_of_property', identityData.marriedInCommunityOfProperty);
      }
      addField('spouse_first_name', identityData.spouseFirstName);
      addField('spouse_last_name', identityData.spouseLastName);
      addField('spouse_id_number', identityData.spouseIdNumber);
      addField('spouse_date_of_birth', identityData.spouseDateOfBirth);
      addField('id_type', identityData.idType);
      addField('id_number', identityData.idNumber);
      addField('passport_issue_date', identityData.passportIssueDate);
      addField('passport_expiry_date', identityData.passportExpiryDate);
      addField('passport_issue_place', identityData.passportIssuePlace);
      addField('passport_issue_country', identityData.passportIssueCountry);
      if (identityData.hasMultipleCitizenships !== undefined) {
        addField('has_multiple_citizenships', identityData.hasMultipleCitizenships);
      }
      if (identityData.isUsCitizen !== undefined) {
        addField('is_us_citizen', identityData.isUsCitizen);
      }
      if (identityData.hasForeignTaxObligations !== undefined) {
        addField('has_foreign_tax_obligations', identityData.hasForeignTaxObligations);
      }
      addField('compliance_details', identityData.complianceDetails);
      
      if (verification.verifiedByAgentId !== undefined) {
        addField('verified_by_agent_id', verification.verifiedByAgentId);
      }
      if (verification.confidenceScore !== undefined) {
        addField('confidence_score', verification.confidenceScore);
      }
      if (verification.extractedDataJson !== undefined) {
        addField('extracted_data_json', verification.extractedDataJson);
      }

      params.push(existing[0].id);
      
      await qr.query(
        `UPDATE identities SET ${updates.join(', ')} WHERE id = @${paramIndex}`,
        params
      );
    } else {
      // Insert new identity
      console.log('[IDENTITY_SERVICE] Inserting new identity for user', userId, 'with:', {
        firstName: identityData.firstName,
        lastName: identityData.lastName,
        idNumber: identityData.idNumber,
        sex: normalizedSex,
        verificationSource: verification.verificationSource,
      });
      try {
        await qr.query(
          `INSERT INTO identities (
            user_id, kyc_session_id, title, first_name, middle_name, last_name,
            date_of_birth, sex, nationality, place_of_birth, country_of_birth, 
            residence_status, marital_status, qualification_level, married_in_community_of_property,
            spouse_first_name, spouse_last_name, spouse_id_number, spouse_date_of_birth,
            id_type, id_number,
            passport_issue_date, passport_expiry_date, passport_issue_place, passport_issue_country,
            has_multiple_citizenships, is_us_citizen, has_foreign_tax_obligations, compliance_details,
            verification_source, verified_at, verified_by_agent_id, confidence_score, 
            extracted_data_json, created_at, updated_at
          ) VALUES (
            @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16, @17, @18, @19, @20, @21, @22, @23, @24, @25, @26, @27, @28, @29, @30, @31, @32, @33, @34, @35
          )`,
          [
            userId,
            kycSessionId,
            identityData.title || null,
            identityData.firstName || null,
            identityData.middleName || null,
            identityData.lastName || null,
            identityData.dateOfBirth || null,
            normalizedSex,
            identityData.nationality || null,
            identityData.placeOfBirth || null,
            identityData.countryOfBirth || null,
            identityData.residenceStatus || null,
            identityData.maritalStatus || null,
            identityData.qualificationLevel || null,
            identityData.marriedInCommunityOfProperty ?? null,
            identityData.spouseFirstName || null,
            identityData.spouseLastName || null,
            identityData.spouseIdNumber || null,
            identityData.spouseDateOfBirth || null,
            identityData.idType || null,
            identityData.idNumber || null,
            identityData.passportIssueDate || null,
            identityData.passportExpiryDate || null,
            identityData.passportIssuePlace || null,
            identityData.passportIssueCountry || null,
            identityData.hasMultipleCitizenships ?? null,
            identityData.isUsCitizen ?? null,
            identityData.hasForeignTaxObligations ?? null,
            identityData.complianceDetails || null,
            verification.verificationSource,
            verification.verifiedAt || now,
            verification.verifiedByAgentId || null,
            verification.confidenceScore || null,
            verification.extractedDataJson || null,
            now,
            now
          ]
        );
        console.log('[IDENTITY_SERVICE] Identity INSERT successful for user', userId);
      } catch (insertError) {
        console.error('[IDENTITY_SERVICE] Identity INSERT failed for user', userId, ':', insertError);
        throw insertError;
      }
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Get identity by user ID
 */
export async function getIdentityByUserId(userId: string): Promise<any | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    'SELECT TOP 1 * FROM identities WHERE user_id=@0',
    [userId]
  );

  return result && result.length > 0 ? result[0] : null;
}

/**
 * Check if identity is complete (has all required fields)
 */
export function verifyIdentityComplete(identity: any): { complete: boolean; missing: string[] } {
  const required = ['first_name', 'last_name', 'date_of_birth', 'nationality', 'id_type', 'id_number'];
  const missing: string[] = [];

  for (const field of required) {
    if (!identity[field]) {
      missing.push(field);
    }
  }

  return {
    complete: missing.length === 0,
    missing
  };
}

/**
 * Check if ID number is already in use by another user
 */
export async function isIdNumberInUse(idNumber: string, excludeUserId?: string): Promise<boolean> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  let query = 'SELECT TOP 1 1 FROM identities WHERE id_number=@0';
  const params: any[] = [idNumber];

  if (excludeUserId) {
    query += ' AND user_id <> @1';
    params.push(excludeUserId);
  }

  const result = await AppDataSource.query(query, params);
  return result && result.length > 0;
}

