import { QueryRunner } from 'typeorm';
import { identities as QIdentities } from '../queries';

/**
 * Normalize sex/gender value to match database constraint: 'M', 'F', 'Other', or null
 * Handles various inputs from AWS Textract and manual entry
 */
export function normalizeSex(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') {
    return null;
  }
  
  const upper = value.trim().toUpperCase();
  
  if (upper === 'MALE' || upper === 'MAN' || upper === 'M') {
    return 'M';
  }
  if (upper === 'FEMALE' || upper === 'WOMAN' || upper === 'F') {
    return 'F';
  }
  
  if (upper.startsWith('M')) {
    return 'M';
  }
  if (upper.startsWith('F')) {
    return 'F';
  }
  
  if (upper === 'OTHER' || upper === 'O' || upper === 'X' || upper === 'NON-BINARY' || upper === 'NONBINARY') {
    return 'Other';
  }
  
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
  console.log('[IDENTITY_SERVICE] createOrUpdateIdentity called for user', userId, 'with kycSessionId', kycSessionId);

  const now = new Date();

  console.log('[IDENTITY_SERVICE] Checking for existing identity with userId:', userId);
  const existing = await QIdentities.checkIdentityExistsByUserId(userId, queryRunner);
  console.log('[IDENTITY_SERVICE] Existing identity check result:', existing?.length ? 'Found' : 'Not found');

  if (identityData.idNumber) {
    const duplicateIdCheck = await QIdentities.checkIdNumberBelongsToOtherUser(identityData.idNumber, userId, queryRunner);
    
    if (duplicateIdCheck.length > 0) {
      console.error('[IDENTITY_SERVICE] ID number', identityData.idNumber, 'already belongs to user', duplicateIdCheck[0].user_id);
      throw new Error('ID_NUMBER_BELONGS_TO_ANOTHER_USER');
    }
  }

  const normalizedSex = normalizeSex(identityData.sex);

  if (existing && existing.length > 0) {
    const updates: string[] = ['user_id = @0', 'updated_at = @1'];
    const params: any[] = [userId, now];
    let paramIndex = 2;
    
    if (kycSessionId !== null) {
      updates.push(`kyc_session_id = @${paramIndex}`);
      params.push(kycSessionId);
      paramIndex++;
    }
    
    updates.push(`verification_source = @${paramIndex}`);
    params.push(verification.verificationSource);
    paramIndex++;
    
    updates.push(`verified_at = @${paramIndex}`);
    params.push(verification.verifiedAt || now);
    paramIndex++;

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

    const whereIdx = paramIndex;
    params.push(existing[0].id);
    const setClause = updates.join(', ');
    
    await QIdentities.updateIdentityWithFields(setClause, whereIdx, params, queryRunner);
  } else {
    console.log('[IDENTITY_SERVICE] Inserting new identity for user', userId, 'with:', {
      firstName: identityData.firstName,
      lastName: identityData.lastName,
      idNumber: identityData.idNumber,
      sex: normalizedSex,
      verificationSource: verification.verificationSource,
    });
    try {
      await QIdentities.insertIdentity(
        userId,
        kycSessionId,
        {
          title: identityData.title || null,
          firstName: identityData.firstName || null,
          middleName: identityData.middleName || null,
          lastName: identityData.lastName || null,
          dateOfBirth: identityData.dateOfBirth || null,
          sex: normalizedSex,
          nationality: identityData.nationality || null,
          placeOfBirth: identityData.placeOfBirth || null,
          countryOfBirth: identityData.countryOfBirth || null,
          residenceStatus: identityData.residenceStatus || null,
          maritalStatus: identityData.maritalStatus || null,
          qualificationLevel: identityData.qualificationLevel || null,
          marriedInCommunityOfProperty: identityData.marriedInCommunityOfProperty ?? null,
          spouseFirstName: identityData.spouseFirstName || null,
          spouseLastName: identityData.spouseLastName || null,
          spouseIdNumber: identityData.spouseIdNumber || null,
          spouseDateOfBirth: identityData.spouseDateOfBirth || null,
          idType: identityData.idType || null,
          idNumber: identityData.idNumber || null,
          passportIssueDate: identityData.passportIssueDate || null,
          passportExpiryDate: identityData.passportExpiryDate || null,
          passportIssuePlace: identityData.passportIssuePlace || null,
          passportIssueCountry: identityData.passportIssueCountry || null,
          hasMultipleCitizenships: identityData.hasMultipleCitizenships ?? null,
          isUsCitizen: identityData.isUsCitizen ?? null,
          hasForeignTaxObligations: identityData.hasForeignTaxObligations ?? null,
          complianceDetails: identityData.complianceDetails || null,
        },
        {
          verificationSource: verification.verificationSource,
          verifiedAt: verification.verifiedAt || now,
          verifiedByAgentId: verification.verifiedByAgentId || null,
          confidenceScore: verification.confidenceScore || null,
          extractedDataJson: verification.extractedDataJson || null,
        },
        queryRunner
      );
      console.log('[IDENTITY_SERVICE] Identity INSERT successful for user', userId);
    } catch (insertError) {
      console.error('[IDENTITY_SERVICE] Identity INSERT failed for user', userId, ':', insertError);
      throw insertError;
    }
  }
}

/**
 * Get identity by user ID
 */
export async function getIdentityByUserId(userId: string): Promise<any | null> {
  const result = await QIdentities.getIdentityByUserId(userId);
  return result && (result as any[]).length > 0 ? (result as any[])[0] : null;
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
  const result = await QIdentities.checkIdNumberExists(idNumber, excludeUserId);
  return result && result.length > 0;
}
