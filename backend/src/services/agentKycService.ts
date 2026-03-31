import { AppDataSource } from '../config/typeorm.ops';
import { agentKyc as QAgentKyc } from '../queries';
import { withTransaction } from '../queries/base';
import { audit } from './audit';
import { env } from '../config/env';
import { sendKycPassed as sendKycPassedNotification } from './notificationsService';
import { config } from '../config/config';
import { generateCertificate } from './certificate';
import { normalizeIdentityData } from './normalizeIdentity';

export interface KycDocument {
  role: 'SELFIE' | 'ID_FRONT' | 'ID_BACK' | 'ID_HOLD';
  tempId: number; // tempId from upload endpoint (blob storage)
  mimeType: string;
  sizeBytes: number;
}

export interface IdentityData {
  // Core identity
  title?: string | undefined;
  firstName: string;
  lastName: string;
  middleName?: string | undefined;
  dateOfBirth: string;
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  idType?: string | undefined; // 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS_LICENSE'
  idNumber: string;
  
  // Extended identity fields
  maritalStatus?: string | undefined; // 'SINGLE' | 'MARRIED' | 'DIVORCED' | 'WIDOWED' | 'SEPARATED'
  qualificationLevel?: 'Graduate' | 'Other' | 'Postgraduate degree (Other)' | 'Postgraduate degree in a specialised field';
  placeOfBirth?: string | undefined;
  countryOfBirth?: string | undefined;
  residenceStatus?: string | undefined;
  
  // Passport fields (if documentType = PASSPORT)
  passportIssueDate?: string | undefined;
  passportExpiryDate?: string | undefined;
  passportIssuePlace?: string | undefined;
  passportIssueCountry?: string | undefined;
  
  // Compliance fields
  hasMultipleCitizenships?: boolean;
  isUsCitizen?: boolean;
  hasForeignTaxObligations?: boolean;
  complianceDetails?: string;
  
  // Address (will be moved to AddressData in future, kept for backward compatibility)
  address?: string | undefined;
  addressLine2?: string | undefined;
  suburb?: string | undefined;
  city?: string | undefined;
  region?: string | undefined;
  country?: string | undefined;
  postalCode?: string | undefined;
}

export interface ContactData {
  mobileCountryCode?: string;
  mobileNumber?: string;
  email?: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

export interface AddressData {
  addressType: 'RESIDENTIAL' | 'POSTAL';
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1?: string;
  addressLine2?: string;
  suburb?: string;
  city: string;
  region: string;
  postalCode?: string;
  country: string;
  isPrimary?: boolean;
}

export interface EmploymentData {
  incomeSources?: string[];  // array of income source keys; drives employmentStatus + srcfunds derivation
  employmentStatus?: string; // 'EMPLOYED' | 'SELF_EMPLOYED' | 'UNEMPLOYED' | 'RETIRED' | 'STUDENT'
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string; // 'MONTHLY' | 'WEEKLY' | 'ANNUALLY'
  totalMonthlyIncome?: number;
  marriedInCommunityOfProperty?: boolean;
  srcfundsSalary?: boolean;
  srcfundsBusiness?: boolean;
  srcfundsInvestment?: boolean;
  srcfundsPension?: boolean;
  srcfundsOther?: boolean;
  srcfundsOtherDescription?: string;
}

export interface AgentKycResult {
  userId: string;
  kycSessionId: number;
  status: 'PASSED' | 'FAILED' | 'ERROR';
  result?: any;
  errors?: any;
}

export class AgentKycService {
  /**
   * Run KYC for a client on behalf of an agent
   * This bypasses AWS biometric verification and automatically marks as verified
   */
  static async runForClient({
    agentId,
    clientUserId,
    documentType,
    kycDocuments,
    identityData,
    contactData,
    addressData,
    employmentData
  }: {
    agentId: string;
    clientUserId: string;
    documentType: 'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT';
    kycDocuments: KycDocument[];
    identityData: IdentityData;
    contactData?: ContactData;
    addressData?: AddressData;
    employmentData?: EmploymentData;
  }): Promise<AgentKycResult> {
    try {
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();

      // Ensure client exists and belongs to agent
      const client = await QAgentKyc.ensureClientBelongsToAgent(clientUserId, agentId);

      if (!client.length) {
        throw new Error('Client user not found');
      }

      // Step 1: Update temp uploads to actual document keys
      const documentIds: number[] = [];
      for (const doc of kycDocuments) {
        // Update the temp upload with actual doc_key and capture metadata
        await AppDataSource.query(
          'UPDATE kyc_documents SET doc_key=@0, capture_metadata=@1 WHERE id=@2 AND user_id=@3',
          [
            doc.role.toLowerCase(), // e.g., 'id_front', 'id_back'
            JSON.stringify({
              uploaded_by_agent: agentId,
              agent_verified: true,
              verification_method: 'agent_manual',
            }),
            doc.tempId,
            clientUserId
          ]
        );
        documentIds.push(doc.tempId);
      }

      // Step 2: Create KYC session for the client
      const sessionResult = await QAgentKyc.createKycSession(clientUserId, documentType);

      const sessionId = sessionResult[0]?.id;

      // Step 3: Attach documents to session
      for (let i = 0; i < kycDocuments.length; i++) {
        const doc = kycDocuments[i];
        const docId = documentIds[i];
        
        if (doc && docId) {
          await QAgentKyc.attachDocumentToSession(sessionId, doc.role, docId);
        }
      }

      // Step 4: Create/Update Identity record with agent-verified data
      await this.upsertIdentity(clientUserId, identityData, documentType, sessionId, agentId, contactData, addressData, employmentData);

      // Step 5: Mark session as PASSED and update user KYC status atomically.
      // Both writes happen together so they cannot diverge if one fails.
      const validityDays = env.KYC_VALIDITY_DAYS || 90;
      const validUntil = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);

      await withTransaction(async (qr) => {
        await QAgentKyc.markSessionAgentVerified(sessionId, documentType, agentId, qr);
        await QAgentKyc.updateUserKycPassed(clientUserId, validUntil, sessionId, qr);
      });

      // Upsert KYC profile (no-op, kept for backwards compatibility)
      await QAgentKyc.upsertKycProfile(clientUserId, validUntil, agentId);

      // Step 8: Send KYC completion email to client
      try {
        const { shouldSendClientEmail } = await import('./featureFlags');
        const clientInfo = await QAgentKyc.getUserEmail(clientUserId);
        if (clientInfo.length) {
          const clientEmail = clientInfo[0].email;
          if (await shouldSendClientEmail(clientEmail)) {
            const agentInfo = await QAgentKyc.getUserEmail(agentId);
            const agentName = agentInfo.length ? agentInfo[0].email : 'Nedbank Agent';

            await sendKycPassedNotification({
              email: clientEmail,
              kycSessionId: sessionId,
              agentVerified: true,
              agentName,
              agentId,
            });
          } else {
            console.log(`[AGENT_KYC] Client email suppressed (default address or toggle off) for session ${sessionId}`);
          }
        }
      } catch (emailError) {
        console.error('Error sending KYC completion email:', emailError);
        // Don't fail the KYC process if email fails
      }

      // Step 9: Audit the agent verification
      await audit({
        actorId: agentId,
        action: 'kyc.session.agent_verified',
        resourceType: 'kyc_session',
        resourceId: String(sessionId),
        applicationId: null,
        ip: null,
        meta: {
          userId: clientUserId,
          sessionId,
          documentType,
          verificationMethod: 'agent_manual',
          validUntil,
          documentCount: kycDocuments.length,
          agentVerified: true,
          emailSent: true,
          identityCreated: true,
          identityData: {
            firstName: identityData.firstName,
            lastName: identityData.lastName,
            idNumber: identityData.idNumber,
            dateOfBirth: identityData.dateOfBirth,
            nationality: identityData.nationality
          }
        }
      });

      // Step 10: Generate KYC certificate
      let certificateGenerated = false;
      try {
        console.log(`[AGENT_KYC] Generating certificate for session ${sessionId}`);
        
        const certificatePayload = {
          kycSessionId: sessionId,
          documentType: documentType as any,
          selfiePath: undefined,
          idFrontPath: undefined,
          idBackPath: undefined,
          passportPath: undefined,
          details: {
            firstName: identityData.firstName,
            lastName: identityData.lastName,
            middleName: identityData.middleName || undefined,
            dateOfBirth: identityData.dateOfBirth,
            sex: identityData.sex,
            nationality: identityData.nationality,
            idNumber: identityData.idNumber,
            documentType,
            verificationMethod: 'agent_manual',
            verifiedByAgent: true,
            agentId,
            verifiedAt: new Date().toISOString()
          }
        };
        
        await generateCertificate(certificatePayload as any);
        certificateGenerated = true;
        console.log(`[AGENT_KYC] Certificate generated successfully for session ${sessionId}`);
      } catch (certError) {
        console.error('[AGENT_KYC] Error generating certificate:', certError);
        // Don't fail the KYC process if certificate generation fails
        // The certificate can be regenerated later via admin endpoint
      }

      return {
        userId: clientUserId,
        kycSessionId: sessionId,
        status: 'PASSED',
        result: {
          sessionId,
          status: 'PASSED',
          documentType,
          verificationMethod: 'agent_manual',
          agentVerified: true,
          processedAt: new Date(),
          validUntil,
          message: 'KYC verified by agent - no biometric verification required',
          emailSent: true,
          certificateGenerated
        }
      };

    } catch (error) {
      console.error('Error in AgentKycService.runForClient:', error);
      return {
        userId: clientUserId,
        kycSessionId: 0,
        status: 'ERROR',
        errors: {
          message: error instanceof Error ? error.message : 'Unknown error'
        }
      };
    }
  }

  /**
   * Create or update identity record for agent-verified KYC
   * Also creates contact, address, and employment records if provided
   */
  private static async upsertIdentity(
    userId: string,
    identityData: IdentityData,
    documentType: string,
    kycSessionId: number,
    agentId: string,
    contactData?: ContactData,
    addressData?: AddressData,
    employmentData?: EmploymentData
  ): Promise<void> {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const identityJson = JSON.stringify({
      title: identityData.title,
      firstName: identityData.firstName,
      lastName: identityData.lastName,
      middleName: identityData.middleName,
      dateOfBirth: identityData.dateOfBirth,
      sex: identityData.sex,
      nationality: identityData.nationality,
      idType: identityData.idType || documentType,
      idNumber: identityData.idNumber,
      maritalStatus: identityData.maritalStatus,
      qualificationLevel: identityData.qualificationLevel,
      placeOfBirth: identityData.placeOfBirth,
      countryOfBirth: identityData.countryOfBirth,
      residenceStatus: identityData.residenceStatus,
      passportIssueDate: identityData.passportIssueDate,
      passportExpiryDate: identityData.passportExpiryDate,
      passportIssuePlace: identityData.passportIssuePlace,
      passportIssueCountry: identityData.passportIssueCountry,
      hasMultipleCitizenships: identityData.hasMultipleCitizenships,
      isUsCitizen: identityData.isUsCitizen,
      hasForeignTaxObligations: identityData.hasForeignTaxObligations,
      complianceDetails: identityData.complianceDetails,
      address: identityData.address,
      addressLine2: identityData.addressLine2,
      suburb: identityData.suburb,
      city: identityData.city,
      region: identityData.region,
      country: identityData.country,
      postalCode: identityData.postalCode,
      documentType,
      verificationMethod: 'agent_manual',
      verifiedByAgent: true
    });

    // Use unified identityService
    const { createOrUpdateIdentity } = await import('./identityService');
    
    // Apply normalization to ensure consistent data format
    const normalizedIdentityData = normalizeIdentityData({
      ...(identityData.title && { title: identityData.title }),
      firstName: identityData.firstName,
      lastName: identityData.lastName,
      ...(identityData.middleName && { middleName: identityData.middleName }),
      dateOfBirth: identityData.dateOfBirth,
      sex: identityData.sex,
      nationality: identityData.nationality,
      idType: identityData.idType || documentType,
      idNumber: identityData.idNumber,
      ...(identityData.maritalStatus && { maritalStatus: identityData.maritalStatus }),
      ...(identityData.qualificationLevel && { qualificationLevel: identityData.qualificationLevel }),
      ...(identityData.placeOfBirth && { placeOfBirth: identityData.placeOfBirth }),
      ...(identityData.countryOfBirth && { countryOfBirth: identityData.countryOfBirth }),
      ...(identityData.residenceStatus && { residenceStatus: identityData.residenceStatus }),
      ...(identityData.passportIssueDate && { passportIssueDate: identityData.passportIssueDate }),
      ...(identityData.passportExpiryDate && { passportExpiryDate: identityData.passportExpiryDate }),
      ...(identityData.passportIssuePlace && { passportIssuePlace: identityData.passportIssuePlace }),
      ...(identityData.passportIssueCountry && { passportIssueCountry: identityData.passportIssueCountry }),
      ...(identityData.hasMultipleCitizenships !== undefined && { hasMultipleCitizenships: identityData.hasMultipleCitizenships }),
      ...(identityData.isUsCitizen !== undefined && { isUsCitizen: identityData.isUsCitizen }),
      ...(identityData.hasForeignTaxObligations !== undefined && { hasForeignTaxObligations: identityData.hasForeignTaxObligations }),
      ...(identityData.complianceDetails && { complianceDetails: identityData.complianceDetails }),
    });
    
    console.log('[AGENT_KYC] Creating identity record for user', userId, 'with data:', JSON.stringify({
      firstName: normalizedIdentityData.firstName,
      lastName: normalizedIdentityData.lastName,
      idNumber: normalizedIdentityData.idNumber,
      dateOfBirth: normalizedIdentityData.dateOfBirth,
      sex: normalizedIdentityData.sex,
      nationality: normalizedIdentityData.nationality,
    }));
    
    try {
    await createOrUpdateIdentity(
      userId,
      normalizedIdentityData,
      String(kycSessionId),
      {
        verificationSource: 'AGENT',
        verifiedAt: new Date(),
        verifiedByAgentId: agentId,
        extractedDataJson: identityJson,
      }
    );
      console.log('[AGENT_KYC] Identity record created/updated successfully for user', userId);
    } catch (identityError) {
      console.error('[AGENT_KYC] Failed to create identity record for user', userId, ':', identityError);
      throw identityError; // Re-throw to fail the KYC
    }

    // Create address records
    if (addressData) {
      // Use the structured addressData (from the new address schema)
      const { upsertAddress } = await import('./addressService');
      await upsertAddress(userId, addressData);
    } else if (identityData.address || identityData.city || identityData.country) {
      // Fallback: Create ONLY residential address from legacy identity fields
      // Postal address should be sent separately or not at all
      const { upsertAddress } = await import('./addressService');
      await upsertAddress(userId, {
        addressType: 'RESIDENTIAL',
        addressLine1: identityData.address || '',
        ...(identityData.addressLine2 && { addressLine2: identityData.addressLine2 }),
        ...(identityData.suburb && { suburb: identityData.suburb }),
        city: identityData.city || 'Unknown',
        region: identityData.region || 'Unknown',
        ...(identityData.postalCode && { postalCode: identityData.postalCode }),
        country: identityData.country || 'Namibia',
        isPrimary: true,
      });
    }
    
    // Create/update contact_details — prefer agent-provided contactData, fall back to users.cell_phone
    const [clientUser] = await AppDataSource.query(
      'SELECT email, cell_phone FROM users WHERE id=@0',
      [userId]
    );

    {
      const { upsertContactDetails } = await import('./contactService');

      let countryCode = '+264';
      let mobileNumber = '';

      if (contactData?.mobileNumber) {
        // Agent explicitly captured mobile number during KYC wizard — use it
        countryCode = contactData.mobileCountryCode || '+264';
        mobileNumber = contactData.mobileNumber;
      } else if (clientUser?.cell_phone) {
        // Fall back to the phone number stored on the user record
        mobileNumber = clientUser.cell_phone;
        if (mobileNumber.startsWith('+')) {
          const match = mobileNumber.match(/^(\+\d{1,3})(.+)$/);
          if (match && match[1] && match[2]) {
            countryCode = match[1];
            mobileNumber = match[2].replace(/\s+/g, '');
          }
        }
      }

      const emailToUse = contactData?.email || clientUser?.email;

      if (mobileNumber || emailToUse) {
        await upsertContactDetails(userId, {
          ...(countryCode && { mobileCountryCode: countryCode }),
          ...(mobileNumber && { mobileNumber }),
          ...(emailToUse && { email: emailToUse }),
          allowEmail: contactData?.allowEmail ?? true,
          allowSms: contactData?.allowSms ?? true,
          allowPhone: contactData?.allowPhone ?? true,
          allowDirectMail: contactData?.allowDirectMail ?? false
        });
      }
    }
    
    // Create/Update employment details if provided
    if (employmentData) {
      const { upsertEmployment } = await import('./employmentService');
      
      const empData: any = {
        marriedInCommunityOfProperty: employmentData.marriedInCommunityOfProperty ?? false,
        srcfundsSalary: employmentData.srcfundsSalary ?? false,
        srcfundsBusiness: employmentData.srcfundsBusiness ?? false,
        srcfundsInvestment: employmentData.srcfundsInvestment ?? false,
        srcfundsPension: employmentData.srcfundsPension ?? false,
        srcfundsOther: employmentData.srcfundsOther ?? false,
      };
      if (employmentData.incomeSources !== undefined) empData.incomeSources = employmentData.incomeSources;
      if (employmentData.employmentStatus !== undefined) empData.employmentStatus = employmentData.employmentStatus;
      if (employmentData.occupation !== undefined) empData.occupation = employmentData.occupation;
      if (employmentData.designation !== undefined) empData.designation = employmentData.designation;
      if (employmentData.employerName !== undefined) empData.employerName = employmentData.employerName;
      if (employmentData.incomeFrequency !== undefined) empData.incomeFrequency = employmentData.incomeFrequency;
      if (employmentData.totalMonthlyIncome !== undefined) empData.totalMonthlyIncome = employmentData.totalMonthlyIncome;
      if (employmentData.srcfundsOtherDescription !== undefined) empData.srcfundsOtherDescription = employmentData.srcfundsOtherDescription;
      await upsertEmployment(userId, empData);
    }
  }

  /**
   * Mark a user's KYC as passed and set validity period
   */
  static async markKycPassed(userId: string, sessionId: number): Promise<void> {
    const validityDays = env.KYC_VALIDITY_DAYS || 90;
    const validUntil = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);

    await withTransaction(async (qr) => {
      await QAgentKyc.updateUserKycPassed(userId, validUntil, sessionId, qr);
      await QAgentKyc.setSessionPassed(sessionId, qr);
    });
  }

  /**
   * Check if a user's KYC is valid
   */
  static async isKycValid(userId: string): Promise<boolean> {
    // Use kyc_profiles table for validity since users.* KYC columns are not present in DB
    const result = await QAgentKyc.getKycProfile(userId);

    if (!result.length) return false;

    const p = result[0];
    return !!p.verified_at && (!!p.expires_at ? new Date(p.expires_at) > new Date() : true);
  }

  /**
   * Get KYC status for a user (agent can check any user, but should be used for their clients)
   */
  static async getKycStatus(userId: string): Promise<{
    status: string;
    passedAt: Date | null;
    validUntil: Date | null;
    sessionId: string | null;
  }> {
    const p = await QAgentKyc.getKycProfile(userId);

    const s = await QAgentKyc.getLatestPassedSession(userId);

    return {
      status: p.length && p[0].verified_at ? 'PASSED' : 'NONE',
      passedAt: p.length ? p[0].verified_at || null : null,
      validUntil: p.length ? p[0].expires_at || null : null,
      sessionId: s.length ? String(s[0].id) : null,
    };
  }
}
