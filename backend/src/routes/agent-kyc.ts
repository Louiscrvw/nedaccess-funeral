import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { AgentKycService, KycDocument } from '../services/agentKycService';
import { audit } from '../services/audit';
import { validateCountry } from '../services/dropdownValidation';
import { validateFileType } from '../utils/fileValidation';
import { sanitizeFilename } from '../utils/filenameSanitizer';
import { scanFileContent } from '../utils/contentScanner';
import { users as QUsers, agentKyc as QAgentKyc, identities as QIdentities } from '../queries';

const router = Router();

// Helper function to mask email addresses
function maskEmail(email: string): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return email;
  return `${local[0]}***@${domain}`;
}

// POST /agents/kyc/run - Run KYC for a client
// Agent KYC only requires ID_FRONT and ID_BACK (agent verifies in person)
const runKycSchema = z.object({
  clientUserId: z.string().min(1),
  documentType: z.enum(['ID_CARD', 'DRIVER_LICENCE', 'PASSPORT']),
  documents: z.array(z.object({
    role: z.enum(['ID_FRONT', 'ID_BACK']),
    tempId: z.coerce.number().int().positive(), // Accept string or number, coerce to number
    mimeType: z.string().min(1),
    sizeBytes: z.coerce.number().int().positive() // Accept string or number, coerce to number
  })).min(2), // Must have at least 2 documents (front and back)
  // Identity details captured by agent during physical verification
  identity: z.object({
    // Core identity
    title: z.string().optional(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    middleName: z.string().optional(),
    dateOfBirth: z.string(), // ISO date format YYYY-MM-DD
    sex: z.enum(['M', 'F', 'Other']),
    nationality: z.string().min(1).refine(
      async (val) => await validateCountry(val),
      { message: 'invalid_country_code_for_nationality' }
    ),
    idType: z.string().optional(),
    idNumber: z.string().min(1),
    // Extended identity fields
    maritalStatus: z.string().optional(),
    qualificationLevel: z.enum(['Graduate', 'Other', 'Postgraduate degree (Other)', 'Postgraduate degree in a specialised field']).optional(),
    placeOfBirth: z.string().optional(),
    countryOfBirth: z.string().optional().refine(
      async (val) => !val || await validateCountry(val),
      { message: 'invalid_country_code_for_country_of_birth' }
    ),
    residenceStatus: z.string().optional(),
    // Passport fields (conditional)
    passportIssueDate: z.string().optional(),
    passportExpiryDate: z.string().optional(),
    passportIssuePlace: z.string().optional(),
    passportIssueCountry: z.string().optional().refine(
      async (val) => !val || await validateCountry(val),
      { message: 'invalid_country_code_for_passport_issue_country' }
    ),
    // Address (backward compatibility - will be moved to addressData)
    address: z.string().optional(),
    addressLine2: z.string().optional(),
    suburb: z.string().optional(),
    city: z.string().optional(),
    region: z.string().optional(),
    country: z.string().optional().refine(
      async (val) => !val || await validateCountry(val),
      { message: 'invalid_country_code_for_country' }
    ),
    postalCode: z.string().optional(),
    // Compliance fields
    hasMultipleCitizenships: z.boolean().optional(),
    isUsCitizen: z.boolean().optional(),
    hasForeignTaxObligations: z.boolean().optional(),
    complianceDetails: z.string().optional()
  }),
  // Contact details (optional)
  contact: z.object({
    mobileCountryCode: z.string().optional(),
    mobileNumber: z.string().optional(),
    email: z.string().email().optional(),
    allowEmail: z.boolean().optional(),
    allowSms: z.boolean().optional(),
    allowPhone: z.boolean().optional(),
    allowDirectMail: z.boolean().optional()
  }).optional(),
  // Address details (optional - new structured format)
  address: z.object({
    addressType: z.enum(['RESIDENTIAL', 'POSTAL']),
    unitNumber: z.string().optional(),
    buildingName: z.string().optional(),
    streetNumber: z.string().optional(),
    streetName: z.string().optional(),
    addressLine1: z.string().optional(),
    addressLine2: z.string().optional(),
    suburb: z.string().optional(),
    city: z.string().min(1),
    region: z.string().min(1),
    postalCode: z.string().optional(),
    country: z.string().min(1).refine(
      async (val) => await validateCountry(val),
      { message: 'invalid_country_code_for_address_country' }
    ),
    isPrimary: z.boolean().optional()
  }).optional(),
  // Employment details (optional)
  employment: z.object({
    employmentStatus: z.string().optional(),
    occupation: z.string().optional(),
    employerName: z.string().optional(),
    incomeFrequency: z.string().optional(),
    totalMonthlyIncome: z.number().optional(),
    marriedInCommunityOfProperty: z.boolean().optional(),
    srcfundsSalary: z.boolean().optional(),
    srcfundsBusiness: z.boolean().optional(),
    srcfundsInvestment: z.boolean().optional(),
    srcfundsPension: z.boolean().optional(),
    srcfundsOther: z.boolean().optional(),
    srcfundsOtherDescription: z.string().optional()
  }).optional()
}).refine((data) => {
  // Validate passport fields are required when documentType is PASSPORT
  if (data.documentType === 'PASSPORT') {
    return !!(
      data.identity.passportIssueDate &&
      data.identity.passportExpiryDate &&
      data.identity.passportIssuePlace &&
      data.identity.passportIssueCountry
    );
  }
  return true;
}, {
  message: 'passport_fields_required_when_document_type_is_passport',
  path: ['identity']
});

router.post('/agents/kyc/run', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const parse = await runKycSchema.safeParseAsync(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, documentType, documents, identity, contact, address, employment } = parse.data;
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Verify client exists and is available for onboarding by this agent
    const clientCheckRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientCheckRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientCheckRows[0];
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    
    // If client already has a different agent, deny access
    if (clientHasAgent && !clientBelongsToThisAgent) {
      return res.status(403).json({ 
        error: 'client_belongs_to_another_agent',
        message: 'This client is already being onboarded by another agent'
      });
    }
    
    // Verify temp uploads exist and belong to client
    for (const doc of documents) {
      const tempDoc = await QAgentKyc.verifyTempUploadBelongsToClient(doc.tempId, clientUserId);
      if (!tempDoc.length) {
        return res.status(404).json({ error: 'temp_upload_not_found', tempId: doc.tempId });
      }
    }
    
    // Check if ID number already exists for a different user
    const existingIdentity = await QAgentKyc.checkIdNumberExistsForDifferentUser(identity.idNumber, clientUserId);

    if (existingIdentity.length > 0) {
      const existing = existingIdentity[0];
      return res.status(409).json({
        error: 'id_number_already_registered',
        message: 'This ID number is already registered to another user',
        existingUser: {
          userId: existing.user_id,
          email: maskEmail(existing.email),
          firstName: existing.first_name,
          lastName: existing.last_name,
          kycStatus: existing.kyc_status,
          canLink: true
        }
      });
    }
    
    const kycDocuments: KycDocument[] = documents.map(doc => ({
      role: doc.role,
      tempId: doc.tempId,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes
    }));
    
    const runParams: any = {
      agentId: String(agentId),
      clientUserId,
      documentType,
      kycDocuments,
      identityData: identity,
    };
    if (contact !== undefined && contact !== null) {
      runParams.contactData = contact;
    }
    if (address !== undefined && address !== null) {
      runParams.addressData = address;
    }
    if (employment !== undefined && employment !== null) {
      runParams.employmentData = employment;
    }
    const result = await AgentKycService.runForClient(runParams);
    
    await audit({
      actorId: String(agentId),
      action: 'agent.kyc.run',
      resourceType: 'kyc_session',
      resourceId: String(result.kycSessionId),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        clientUserId,
        documentType,
        status: result.status,
        documentCount: documents.length,
        hasContact: !!contact,
        hasAddress: !!address,
        hasEmployment: !!employment
      }
    });
    
    return res.json(result);
  } catch (error) {
    console.error('Error running agent KYC:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/status/:userId - Get KYC status for a client
router.get('/agents/kyc/status/:userId', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const userId = req.params.userId;
  
  if (!userId) {
    return res.status(400).json({ error: 'user_id_required' });
  }
  
  try {
    const status = await AgentKycService.getKycStatus(userId);
    const isValid = await AgentKycService.isKycValid(userId);
    
    return res.json({
      ...status,
      isValid,
      userId
    });
  } catch (error) {
    console.error('Error getting KYC status:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/upload - Upload document for KYC (blob storage)
// Agent KYC only needs ID_FRONT and ID_BACK
const uploadDocumentSchema = z.object({
  clientUserId: z.string().min(1),
  role: z.enum(['ID_FRONT', 'ID_BACK']),
  fileData: z.string(), // Base64 encoded file data
  fileName: z.string(),
  mimeType: z.string()
});

router.post('/agents/kyc/upload', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const parse = uploadDocumentSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, role, fileData, fileName, mimeType } = parse.data;
  
  // Validate mime type - allow only Textract-supported formats
  const allowedMimeTypes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'application/pdf'
  ];
  
  if (!allowedMimeTypes.includes(mimeType.toLowerCase())) {
    return res.status(400).json({ 
      error: 'invalid_file_type', 
      message: 'Only JPEG, PNG, and PDF files are supported. iPhone users: please convert HEIC images to JPEG before uploading.',
      allowedTypes: allowedMimeTypes
    });
  }
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    console.log('[AGENT_KYC_UPLOAD] Starting upload:', {
      agentId,
      clientUserId,
      fileName,
      mimeType,
      role,
    });
    
    // Decode base64 file data to buffer
    let fileBuffer: Buffer;
    try {
      fileBuffer = Buffer.from(fileData, 'base64');
    } catch (err) {
      return res.status(400).json({
        error: 'invalid_base64',
        message: 'File data is not valid base64',
      });
    }
    
    const sizeBytes = fileBuffer.length;
    
    // Validate file size (10MB max)
    const maxBytes = 10 * 1024 * 1024; // 10MB
    if (sizeBytes > maxBytes) {
      return res.status(400).json({
        error: 'file_too_large',
        message: 'File size exceeds 10MB limit',
        maxSizeMB: 10,
        actualSizeMB: (sizeBytes / (1024 * 1024)).toFixed(2)
      });
    }
    
    // Sanitize filename
    const sanitizedName = sanitizeFilename(fileName);
    console.log('[AGENT_KYC_UPLOAD] Filename sanitized:', { fileName, sanitizedName });
    
    // Validate file type using magic bytes (strict - only Textract-supported formats)
    const allowedKycMimes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    
    if (!allowedKycMimes.includes(mimeType.toLowerCase())) {
      console.warn('[AGENT_KYC_UPLOAD] Invalid MIME type:', { mimeType, allowedTypes: allowedKycMimes });
      
      return res.status(400).json({
        error: 'invalid_file_type',
        message: 'Agent KYC documents must be JPEG, PNG, or PDF. iPhone users: please convert HEIC images to JPEG.',
        allowedTypes: allowedKycMimes,
      });
    }
    
    const fileTypeValidation = await validateFileType(
      fileBuffer,
      mimeType,
      sanitizedName
    );
    
    if (!fileTypeValidation.isValid) {
      console.warn('[AGENT_KYC_UPLOAD] File type validation failed:', {
        fileName: sanitizedName,
        claimedMime: mimeType,
        detectedMime: fileTypeValidation.detectedMime,
        errors: fileTypeValidation.errors,
      });
      
      await audit({
        actorId: String(agentId),
        action: 'agent.kyc.upload.validation_failed',
        resourceType: 'kyc_document',
        resourceId: '',
        applicationId: null,
        ip: req.ip || null,
        meta: {
          clientUserId,
          fileName: sanitizedName,
          errors: fileTypeValidation.errors,
        },
      });
      
      return res.status(400).json({
        error: 'invalid_file_type',
        message: 'File type validation failed',
        details: fileTypeValidation.errors,
      });
    }
    
    // Validate format for Textract compatibility (OCR will be used for ID documents)
    const { validateFileFormatForTextract } = await import('../utils/fileFormatValidator');
    const textractValidation = validateFileFormatForTextract(fileBuffer, fileTypeValidation.detectedMime!);
    
    if (!textractValidation.isValid) {
      console.warn('[AGENT_KYC_UPLOAD] File format not supported by Textract:', {
        fileName: sanitizedName,
        claimedFormat: textractValidation.claimedFormat,
        detectedFormat: textractValidation.detectedFormat,
        error: textractValidation.error,
        suggestion: textractValidation.suggestion,
      });
      
      await audit({
        actorId: String(agentId),
        action: 'agent.kyc.upload.unsupported_format',
        resourceType: 'kyc_document',
        resourceId: '',
        applicationId: null,
        ip: req.ip || null,
        meta: {
          clientUserId,
          fileName: sanitizedName,
          error: textractValidation.error,
          detectedFormat: textractValidation.detectedFormat,
        },
      });
      
      return res.status(400).json({
        error: textractValidation.error || 'unsupported_format',
        message: textractValidation.suggestion || 'This file format is not supported for document processing.',
      });
    }
    
    // Scan file content for dangerous patterns
    const contentScan = scanFileContent(fileBuffer, fileTypeValidation.detectedMime!);
    
    if (contentScan.isDangerous) {
      console.warn('[AGENT_KYC_UPLOAD] Dangerous content detected:', {
        fileName: sanitizedName,
        threats: contentScan.threats,
      });
      
      await audit({
        actorId: String(agentId),
        action: 'agent.kyc.upload.dangerous_content',
        resourceType: 'kyc_document',
        resourceId: '',
        applicationId: null,
        ip: req.ip || null,
        meta: {
          clientUserId,
          fileName: sanitizedName,
          threats: contentScan.threats,
        },
      });
      
      return res.status(400).json({
        error: 'dangerous_content',
        message: 'File contains potentially dangerous content',
        details: contentScan.threats,
      });
    }
    
    console.log('[AGENT_KYC_UPLOAD] All validations passed');
    
    // Verify client exists and is available for onboarding by this agent
    // Allow if: client has no agent assigned, OR client is already assigned to this agent
    const clientCheckRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientCheckRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientCheckRows[0];
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    
    // If client already has a different agent, deny access
    if (clientHasAgent && !clientBelongsToThisAgent) {
      return res.status(403).json({ 
        error: 'client_belongs_to_another_agent',
        message: 'This client is already being onboarded by another agent'
      });
    }
    
    console.log('[AGENT_KYC_UPLOAD] Client verification passed:', {
      clientUserId,
      hasAgent: clientHasAgent,
      belongsToThisAgent: clientBelongsToThisAgent
    });
    
    // Use detected MIME type (trusted) instead of claimed
    const trustedMimeType = fileTypeValidation.detectedMime!;
    
    // Store file content directly in database as blob
    // Use temp_upload as doc_key - will be updated when KYC is run
    // Store role in capture_metadata for retrieval
    const result = await QAgentKyc.insertKycDocumentWithContent({
      userId: clientUserId,
      docKey: 'temp_upload',
      filePath: '',
      fileContent: fileBuffer,
      mimeType: trustedMimeType,
      sizeBytes,
      captureMetadata: JSON.stringify({ role })
    });
    
    const tempId = result[0]?.id;
    
    await audit({
      actorId: String(agentId),
      action: 'agent.kyc.upload',
      resourceType: 'kyc_document',
      resourceId: String(tempId),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        clientUserId,
        role,
        fileName: sanitizedName,
        originalFileName: fileName,
        mimeType: trustedMimeType,
        sizeBytes,
        tempId
      }
    });
    
    return res.json({
      tempId,
      fileName: sanitizedName,
      mimeType: trustedMimeType,
      sizeBytes,
      role,
      message: 'File uploaded successfully. Use tempId when running KYC.'
    });
  } catch (error) {
    console.error('Error uploading KYC document:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/documents/:clientUserId - Get existing temp uploads for a client
router.get('/agents/kyc/documents/:clientUserId', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const { clientUserId } = req.params;
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Verify client exists and is available for onboarding by this agent
    const clientCheckRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientCheckRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientCheckRows[0];
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    
    // If client already has a different agent, deny access
    if (clientHasAgent && !clientBelongsToThisAgent) {
      return res.status(403).json({ 
        error: 'client_belongs_to_another_agent',
        message: 'This client is already being onboarded by another agent'
      });
    }
    
    // Get temp uploads that haven't been used in a KYC session yet
    // Only return recent uploads (last 24 hours)
    const documents = await QAgentKyc.getTempUploadsByClientUserId(String(clientUserId));
    
    // Parse metadata and extract role
    const parsedDocs = documents.map((doc: any) => {
      let role = null;
      try {
        const meta = JSON.parse(doc.metadata || '{}');
        role = meta.role;
      } catch (e) {
        // Ignore parse errors
      }
      
      return {
        tempId: doc.tempId,
        role,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt
      };
    });
    
    return res.json({
      documents: parsedDocs,
      clientUserId
    });
  } catch (error) {
    console.error('Error fetching temp uploads:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/verify-status/:clientUserId - Get client verification details
router.get('/agents/kyc/verify-status/:clientUserId', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const { clientUserId } = req.params;
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Get client details
    const clientRows = await QAgentKyc.getClientVerificationDetails(Number(clientUserId));
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientRows[0];
    
    // Check if KYC is expired
    const now = new Date();
    const kycValidUntil = client.kycValidUntil ? new Date(client.kycValidUntil) : null;
    const isExpired = kycValidUntil ? kycValidUntil < now : true;
    const canVerify = client.kycStatus === 'PASSED' && !isExpired;
    
    // Get documents
    const documents = await QAgentKyc.getClientKycDocuments(Number(clientUserId));
    
    // Get addresses
    const addresses = await QAgentKyc.getClientAddresses(Number(clientUserId));
    
    // Parse addresses into residential and postal
    const residential = addresses.find((a: any) => a.addressType === 'RESIDENTIAL');
    const postal = addresses.find((a: any) => a.addressType === 'POSTAL');
    
    // Check if client has another agent
    const hasAnotherAgent = client.onboardedByAgentId && client.onboardedByAgentId !== agentId;
    
    return res.json({
      client: {
        id: client.userId,
        email: client.email,
        cellPhone: client.cellPhone,
        kycStatus: client.kycStatus,
        kycPassedAt: client.kycPassedAt,
        kycValidUntil: client.kycValidUntil,
        onboardedByAgentId: client.onboardedByAgentId,
        onboardedByAgentName: client.onboardedByAgentName
      },
      identity: {
        firstName: client.firstName,
        lastName: client.lastName,
        dateOfBirth: client.dateOfBirth,
        sex: client.sex,
        nationality: client.nationality,
        idNumber: client.idNumber,
        maritalStatus: client.maritalStatus,
        placeOfBirth: client.placeOfBirth,
        countryOfBirth: client.countryOfBirth,
        residenceStatus: client.residenceStatus,
        usCitizen: client.usCitizen,
        taxObligations: client.taxObligations,
        documentType: client.documentType,
        passportIssueDate: client.passportIssueDate,
        passportExpiryDate: client.passportExpiryDate,
        passportIssuePlace: client.passportIssuePlace,
        passportIssueCountry: client.passportIssueCountry
      },
      documents: documents.map((doc: any) => ({
        id: doc.id,
        docKey: doc.docKey,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        capturedAt: doc.createdAt
      })),
      addresses: {
        residential: residential ? {
          addressLine1: residential.addressLine1,
          addressLine2: residential.addressLine2,
          suburb: residential.suburb,
          city: residential.city,
          region: residential.region,
          postalCode: residential.postalCode,
          country: residential.country
        } : null,
        postal: postal ? {
          addressLine1: postal.addressLine1,
          addressLine2: postal.addressLine2,
          suburb: postal.suburb,
          city: postal.city,
          region: postal.region,
          postalCode: postal.postalCode,
          country: postal.country
        } : null
      },
      canVerify,
      isExpired,
      hasAnotherAgent,
      otherAgentName: hasAnotherAgent ? client.onboardedByAgentName : null
    });
  } catch (error) {
    console.error('Error fetching client verification status:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/verify-existing - Verify and link existing client
const verifyExistingSchema = z.object({
  clientUserId: z.number().int().positive(),
  confirmed: z.boolean(),
  notes: z.string().optional()
});

router.post('/agents/kyc/verify-existing', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const parse = verifyExistingSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, confirmed, notes } = parse.data;
  
  if (!confirmed) {
    return res.status(400).json({ error: 'confirmation_required', message: 'Client verification must be confirmed' });
  }
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Get client details
    const clientRows = await QUsers.getUserById(clientUserId);
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientRows[0];
    
    // Validate KYC status (case-insensitive)
    const kycStatus = String(client.kyc_status || '').toUpperCase();
    if (kycStatus !== 'PASSED') {
      console.log('[AGENT_KYC_VERIFY] KYC status check failed:', {
        clientUserId,
        kycStatus: client.kyc_status,
        kycStatusUpper: kycStatus
      });
      return res.status(400).json({ 
        error: 'kyc_not_passed', 
        message: 'Client KYC has not been completed or passed' 
      });
    }
    
    // Check if KYC is expired
    const now = new Date();
    const kycValidUntil = client.kyc_valid_until ? new Date(client.kyc_valid_until) : null;
    if (!kycValidUntil || kycValidUntil < now) {
      return res.status(400).json({ 
        error: 'kyc_expired', 
        message: 'Client KYC has expired. Please perform full KYC verification.' 
      });
    }
    
    // Store previous agent for audit
    const previousAgentId = client.onboarded_by_agent_id;
    const isAgentTakeover = !!previousAgentId && previousAgentId !== agentId;
    
    // Link client to agent
    await QAgentKyc.linkClientToAgent(clientUserId, agentId);
    
    // Audit the verification
    await audit({
      actorId: String(agentId),
      action: isAgentTakeover ? 'agent.client.takeover' : 'agent.client.verify_existing',
      resourceType: 'user',
      resourceId: String(clientUserId),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        previousAgentId,
        kycStatus: client.kyc_status,
        kycPassedAt: client.kyc_passed_at,
        kycValidUntil: client.kyc_valid_until,
        isAgentTakeover,
        notes: notes || null
      }
    });
    
    console.log('[AGENT_KYC_VERIFY] Client verified and linked:', {
      clientUserId,
      agentId,
      previousAgentId,
      isAgentTakeover
    });
    
    return res.json({
      success: true,
      clientUserId,
      message: isAgentTakeover 
        ? 'Client transferred to your account successfully' 
        : 'Client verified and linked to your account successfully'
    });
  } catch (error) {
    console.error('Error verifying existing client:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/temp-uploads/:tempId/view - View temp upload by tempId
router.get('/agents/kyc/temp-uploads/:tempId/view', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const { tempId } = req.params;
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Get temp upload
    const tempUploadRows = await QAgentKyc.getTempUploadById(Number(tempId));
    if (!tempUploadRows.length) {
      return res.status(404).json({ error: 'temp_upload_not_found' });
    }
    
    const tempUpload = tempUploadRows[0];
    
    // Verify temp upload belongs to a client this agent has access to
    const clientUserId = tempUpload.clientUserId;
    const clientCheckRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientCheckRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    const client = clientCheckRows[0];
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    
    // If client already has a different agent, deny access
    if (clientHasAgent && !clientBelongsToThisAgent) {
      return res.status(403).json({ 
        error: 'client_belongs_to_another_agent',
        message: 'This client is already being onboarded by another agent'
      });
    }
    
    // Audit document viewing
    await audit({
      actorId: String(agentId),
      action: 'agent.client.view_temp_upload',
      resourceType: 'kyc_temp_upload',
      resourceId: String(tempId),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        clientUserId,
        tempId
      }
    });
    
    // Return document as image
    const fileContent = tempUpload.fileContent;
    if (!fileContent) {
      return res.status(404).json({ error: 'file_content_not_found' });
    }
    
    res.setHeader('Content-Type', tempUpload.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="temp_${tempId}.jpg"`);
    res.setHeader('Cache-Control', 'private, max-age=3600'); // Cache for 1 hour
    return res.send(fileContent);
  } catch (error) {
    console.error('Error fetching temp upload for viewing:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/documents/:clientUserId/:docKey/view - View client document
router.get('/agents/kyc/documents/:clientUserId/:docKey/view', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const { clientUserId, docKey } = req.params;
  
  // Validate parameters exist
  if (!clientUserId || !docKey) {
    return res.status(400).json({ error: 'missing_parameters' });
  }
  
  // Validate docKey
  const allowedDocKeys = ['id_front', 'id_back'];
  if (!allowedDocKeys.includes(docKey)) {
    return res.status(400).json({ 
      error: 'invalid_doc_key', 
      message: 'Invalid document key. Allowed: id_front, id_back' 
    });
  }
  
  try {
    const agentId = req.user?.id;
    
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    
    // Get document
    const docRows = await QAgentKyc.getClientKycDocumentContent(Number(clientUserId), docKey);
    if (!docRows.length) {
      return res.status(404).json({ error: 'document_not_found' });
    }
    
    const doc = docRows[0];
    
    // Audit document viewing
    await audit({
      actorId: String(agentId),
      action: 'agent.client.view_document',
      resourceType: 'kyc_document',
      resourceId: String(doc.id),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        clientUserId,
        docKey
      }
    });
    
    // Return document as image
    const fileContent = doc.fileContent;
    if (!fileContent) {
      return res.status(404).json({ error: 'document_content_not_found' });
    }
    
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${docKey}.jpg"`);
    return res.send(fileContent);
  } catch (error) {
    console.error('Error fetching document for viewing:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
