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

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const now = new Date();

    // Check if identity exists by id_number (globally unique) or user_id
    const existing = await qr.query(
      'SELECT TOP 1 id, user_id FROM identities WHERE id_number=@0 OR user_id=@1',
      [identityData.idNumber || null, userId]
    );

    // Normalize sex value to match database constraint ('M', 'F', 'Other', or null)
    const normalizedSex = normalizeSex(identityData.sex);

    if (existing && existing.length > 0) {
      // Update existing identity (handles retry KYC or duplicate ID number)
      await qr.query(
        `UPDATE identities 
         SET user_id = @0,
             title = @1,
             first_name = @2,
             middle_name = @3,
             last_name = @4,
             date_of_birth = @5,
             sex = @6,
             nationality = @7,
             place_of_birth = @8,
             country_of_birth = @9,
             residence_status = @10,
             marital_status = @11,
             married_in_community_of_property = @12,
             spouse_first_name = @13,
             spouse_last_name = @14,
             spouse_id_number = @15,
             spouse_date_of_birth = @16,
             id_type = @17,
             id_number = @18,
             passport_issue_date = @19,
             passport_expiry_date = @20,
             passport_issue_place = @21,
             passport_issue_country = @22,
             kyc_session_id = @23,
             verification_source = @24,
             verified_at = @25,
             verified_by_agent_id = @26,
             confidence_score = @27,
             extracted_data_json = @28,
             updated_at = @29
         WHERE id = @30`,
        [
          userId,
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
          kycSessionId,
          verification.verificationSource,
          verification.verifiedAt || now,
          verification.verifiedByAgentId || null,
          verification.confidenceScore || null,
          verification.extractedDataJson || null,
          now,
          existing[0].id
        ]
      );
    } else {
      // Insert new identity
      await qr.query(
        `INSERT INTO identities (
          user_id, kyc_session_id, title, first_name, middle_name, last_name,
          date_of_birth, sex, nationality, place_of_birth, country_of_birth, 
          residence_status, marital_status, married_in_community_of_property,
          spouse_first_name, spouse_last_name, spouse_id_number, spouse_date_of_birth,
          id_type, id_number,
          passport_issue_date, passport_expiry_date, passport_issue_place, passport_issue_country,
          verification_source, verified_at, verified_by_agent_id, confidence_score, 
          extracted_data_json, created_at, updated_at
        ) VALUES (
          @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16, @17, @18, @19, @20, @21, @22, @23, @24, @25, @26, @27, @28, @29, @30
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
          verification.verificationSource,
          verification.verifiedAt || now,
          verification.verifiedByAgentId || null,
          verification.confidenceScore || null,
          verification.extractedDataJson || null,
          now,
          now
        ]
      );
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

