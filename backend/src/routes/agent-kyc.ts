import { Router } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/auth';
import { documentViewSecurityHeaders } from '../middleware/documentSecurityHeaders';
import { AgentKycService, KycDocument } from '../services/agentKycService';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { validateCountry } from '../services/dropdownValidation';
import { validateFileType } from '../utils/fileValidation';
import { sanitizeFilename } from '../utils/filenameSanitizer';
import { scanFileContent } from '../utils/contentScanner';
import { users as QUsers, agentKyc as QAgentKyc, identities as QIdentities, kycDocuments as QKycDocuments, kycSessions as QKycSessions, employmentDetails as QEmploymentDetails, contactDetails as QContactDetails, systemSettings as QSystemSettings, clientLifeHealthScreening as QLifeHealth } from '../queries';

const router = Router();

const kycUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Helper function to mask email addresses
function maskEmail(email: string): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return email;
  return `${local[0]}***@${domain}`;
}

// POST /agents/kyc/generate-alias-email - Generate an alias email for an existing client
// Used when a client does not have an email address; returns base+{clientUserId}@domain
router.post('/agents/kyc/generate-alias-email', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const schema = z.object({ clientUserId: z.coerce.number().int().positive() });
  const parse = schema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });

  const { clientUserId } = parse.data;

  try {
    const setting = await QSystemSettings.getSystemSetting('kyc_default_email_base');
    const baseEmail: string = setting?.setting_value || 'info@nedbank.com.na';
    const atIdx = baseEmail.lastIndexOf('@');
    const localPart = baseEmail.substring(0, atIdx);
    const domain = baseEmail.substring(atIdx + 1);
    const aliasEmail = `${localPart}.${clientUserId}@${domain}`.toLowerCase();

    // Make sure the alias is not already taken by a different user
    const conflict = await QUsers.checkEmailExistsExcludingUser(aliasEmail, clientUserId);
    if (conflict.length) {
      return res.status(409).json({ error: 'alias_email_conflict', message: 'Alias email is already in use by another user' });
    }

    return res.status(200).json({ email: aliasEmail });
  } catch (error: any) {
    logger.error('Error generating alias email', { error, clientUserId });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/run - Run KYC for a client
// Agent KYC only requires ID_FRONT and ID_BACK (agent verifies in person)
const runKycSchema = z.object({
  clientUserId: z.string().min(1),
  // Only National ID cards are accepted
  documentType: z.enum(['ID_CARD']),
  documents: z.array(z.object({
    role: z.enum(['ID_FRONT', 'ID_BACK']),
    tempId: z.coerce.number().int().positive(), // Accept string or number, coerce to number
    mimeType: z.string().min(1),
    sizeBytes: z.coerce.number().int().positive() // Accept string or number, coerce to number
  })).min(2), // Must have at least 2 documents (front and back - National ID)
  // Identity details captured by agent during physical verification
  identity: z.object({
    // Core identity
    title: z.string().min(1),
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
    // Extended identity fields (REQUIRED)
    maritalStatus: z.enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED']),
    qualificationLevel: z.enum(['Graduate', 'Other', 'Postgraduate degree (Other)', 'Postgraduate degree in a specialised field']),
    residenceStatus: z.enum(['C', 'PR', 'TR', 'NR', 'WP']),
    placeOfBirth: z.string().optional(),
    countryOfBirth: z.string().optional().refine(
      async (val) => !val || await validateCountry(val),
      { message: 'invalid_country_code_for_country_of_birth' }
    ),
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
    // Compliance fields (REQUIRED)
    hasMultipleCitizenships: z.boolean(),
    isUsCitizen: z.boolean(),
    hasForeignTaxObligations: z.boolean(),
    complianceDetails: z.string().optional()
  }).refine(
    (data) => {
      // If any compliance flag is true, complianceDetails is required
      if (data.hasMultipleCitizenships || data.isUsCitizen || data.hasForeignTaxObligations) {
        return !!data.complianceDetails && data.complianceDetails.trim().length > 0;
      }
      return true;
    },
    {
      message: 'Compliance details are required when you answer yes to any compliance question',
      path: ['complianceDetails']
    }
  ),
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
  // Employment details (REQUIRED)
  employment: z.object({
    incomeSources: z.array(z.string()).optional(),
    employmentStatus: z.enum(['EMPLOYED', 'SELF_EMPLOYED', 'UNEMPLOYED', 'RETIRED', 'STUDENT']).optional(),
    occupation: z.string().optional(),
    designation: z.string().max(200).optional(),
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
  }),
  // MyCover Life health / waiting-period screening (KYC Step 7)
  lifeHealthScreening: z.object({
    cancelledPreviousFuneralPolicy: z.enum(['yes', 'no']),
    bpCholesterolDiabetes: z.enum(['yes', 'no']),
    tbOrHiv: z.enum(['yes', 'no']),
    declinedLifeMedical: z.enum(['yes', 'no']),
    lungsLiverKidneysEpilepsy: z.enum(['yes', 'no']),
    heartStrokeCancerParalysis: z.enum(['yes', 'no']),
  })
});
// Passport validation removed - only National ID cards are accepted

router.post('/agents/kyc/run', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const parse = await runKycSchema.safeParseAsync(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, documentType, documents, identity, contact, address, employment, lifeHealthScreening } = parse.data;
  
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

    // Persist Life health screening after successful KYC (does not fail KYC if restricted)
    if (result.status === 'PASSED' && lifeHealthScreening) {
      await QLifeHealth.upsertScreening(clientUserId, lifeHealthScreening, agentId);
    }
    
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
        hasEmployment: !!employment,
        hasLifeHealthScreening: !!lifeHealthScreening
      }
    });

    if (result.status === 'ERROR') {
      return res.status(400).json(result);
    }
    
    return res.json(result);
  } catch (error) {
    logger.error('Error running agent KYC', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/status/:userId - Get KYC status for a client
router.get('/agents/kyc/status/:userId', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const userId = req.params.userId;
  
  if (!userId) {
    return res.status(400).json({ error: 'user_id_required' });
  }
  
  try {
    const status = await AgentKycService.getKycStatus(userId);
    const isValid = await AgentKycService.isKycValid(userId);
    await audit({
      actorId: String(req.user!.id),
      action: 'agent.kyc.status.view',
      resourceType: 'kyc_status',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, agentId: req.user!.id, clientUserId: userId },
    });
    return res.json({
      ...status,
      isValid,
      userId
    });
  } catch (error) {
    logger.error('Error getting KYC status', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/upload - Upload document for KYC (multipart/form-data)
// Agent KYC only needs ID_FRONT and ID_BACK
const uploadFieldsSchema = z.object({
  clientUserId: z.string().min(1),
  role: z.enum(['ID_FRONT', 'ID_BACK']),
  fileName: z.string().min(1),
});

router.post('/agents/kyc/upload', requireAuth, requireRole('agent', 'admin'), kycUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file_required', message: 'No file was included in the upload.' });

  const parse = uploadFieldsSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });

  const { clientUserId, role, fileName } = parse.data;
  const fileBuffer: Buffer = req.file.buffer;
  const mimeType = req.file.mimetype;
  const sizeBytes = fileBuffer.length;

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

    logger.debug('AGENT_KYC_UPLOAD: starting upload', { agentId, clientUserId, mimeType, role });

    // Validate file size (enforced by multer limits above, but double-check)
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
    logger.debug('AGENT_KYC_UPLOAD: filename sanitized', { sanitizedName });
    
    // Validate file type using magic bytes (strict - only Textract-supported formats)
    const allowedKycMimes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
    
    if (!allowedKycMimes.includes(mimeType.toLowerCase())) {
      logger.warn('AGENT_KYC_UPLOAD: invalid MIME type', { mimeType });
      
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
      logger.warn('AGENT_KYC_UPLOAD: file type validation failed', {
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
      logger.warn('AGENT_KYC_UPLOAD: file format not supported by Textract', {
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
      logger.warn('AGENT_KYC_UPLOAD: dangerous content detected', {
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
    
    logger.debug('AGENT_KYC_UPLOAD: all validations passed');
    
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
    
    logger.debug('AGENT_KYC_UPLOAD: client verification passed', { clientUserId });
    
    // Use detected MIME type (trusted) instead of claimed
    const trustedMimeType = fileTypeValidation.detectedMime!;
    
    // Check for existing replaceable document with same role
    // Note: role from capture_metadata maps to doc_key later
    const docKeyFromRole = role === 'ID_FRONT' ? 'kyc_id_front' : 'kyc_id_back';
    
    const replaceableResult = await QKycDocuments.getReplaceableKycDocument(
      clientUserId,
      docKeyFromRole
    );
    const replaceable = Array.isArray(replaceableResult) ? replaceableResult : [];
    
    if (replaceable.length > 0 && replaceable[0]) {
      const oldDocId = replaceable[0].id;
      logger.info('AGENT_KYC_UPLOAD: replacing existing document', {
        agentId,
        clientUserId,
        role,
        docKey: docKeyFromRole,
        oldDocumentId: oldDocId
      });

      // NULL out FK references in kyc_sessions before deleting to avoid constraint violations
      for (const col of ['id_front_doc_id', 'id_back_doc_id', 'selfie_doc_id', 'id_hold_doc_id'] as const) {
        await QKycSessions.clearKycSessionDocumentReference(0, col, oldDocId);
      }
      await QKycDocuments.deleteKycDocumentsByIds([oldDocId]);
      
      await audit({
        actorId: String(agentId),
        action: 'agent.kyc.document.replaced',
        resourceType: 'kyc_document',
        resourceId: String(oldDocId),
        applicationId: null,
        ip: req.ip || null,
        meta: {
          clientUserId,
          role,
          docKey: docKeyFromRole,
          oldDocumentId: oldDocId
        }
      });
    }
    
    // Remove any prior temp uploads for this user+role so the replacement is the only one
    await QAgentKyc.deleteTempUploadsByUserAndRole(clientUserId, role);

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
    logger.error('Error uploading KYC document', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/documents/:clientUserId - Get existing temp uploads for a client
router.get('/agents/kyc/documents/:clientUserId', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
    
    await audit({
      actorId: String(req.user!.id),
      action: 'agent.kyc.documents.list',
      resourceType: 'kyc_documents',
      resourceId: String(clientUserId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, agentId: req.user!.id, clientUserId, count: parsedDocs.length },
    });
    return res.json({
      documents: parsedDocs,
      clientUserId
    });
  } catch (error) {
    logger.error('Error fetching temp uploads', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/verify-status/:clientUserId - Get client verification details
router.get('/agents/kyc/verify-status/:clientUserId', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
    
    // Get employment details
    const employment = await QEmploymentDetails.getEmploymentDetailsByUserId(Number(clientUserId));
    
    // Get contact details
    const contactRows = await QContactDetails.getContactDetailsByUserId(Number(clientUserId));
    const contact = contactRows[0] || null;

    const lifeHealthScreening = await QLifeHealth.getLifeCoverEligibility(Number(clientUserId));
    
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
        title: client.title,
        firstName: client.firstName,
        lastName: client.lastName,
        middleName: client.middleName,
        dateOfBirth: client.dateOfBirth,
        sex: client.sex,
        nationality: client.nationality,
        idType: client.idType,
        idNumber: client.idNumber,
        documentType: client.documentType,
        maritalStatus: client.maritalStatus,
        marriedInCommunityOfProperty: client.marriedInCommunityOfProperty,
        spouseFirstName: client.spouseFirstName,
        spouseLastName: client.spouseLastName,
        spouseIdNumber: client.spouseIdNumber,
        spouseDateOfBirth: client.spouseDateOfBirth,
        placeOfBirth: client.placeOfBirth,
        countryOfBirth: client.countryOfBirth,
        residenceStatus: client.residenceStatus,
        qualificationLevel: client.qualificationLevel,
        passportIssueDate: client.passportIssueDate,
        passportExpiryDate: client.passportExpiryDate,
        passportIssuePlace: client.passportIssuePlace,
        passportIssueCountry: client.passportIssueCountry
      },
      compliance: {
        hasMultipleCitizenships: client.hasMultipleCitizenships,
        isUsCitizen: client.isUsCitizen,
        hasForeignTaxObligations: client.hasForeignTaxObligations,
        complianceDetails: client.complianceDetails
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
          unitNumber: residential.unitNumber,
          buildingName: residential.buildingName,
          streetNumber: residential.streetNumber,
          streetName: residential.streetName,
          addressLine1: residential.addressLine1,
          addressLine2: residential.addressLine2,
          suburb: residential.suburb,
          city: residential.city,
          region: residential.region,
          postalCode: residential.postalCode,
          country: residential.country
        } : null,
        postal: postal ? {
          unitNumber: postal.unitNumber,
          buildingName: postal.buildingName,
          streetNumber: postal.streetNumber,
          streetName: postal.streetName,
          addressLine1: postal.addressLine1,
          addressLine2: postal.addressLine2,
          suburb: postal.suburb,
          city: postal.city,
          region: postal.region,
          postalCode: postal.postalCode,
          country: postal.country
        } : null
      },
      employment: employment ? {
        employmentStatus: employment.employment_status,
        incomeSources: employment.income_sources,
        occupation: employment.occupation,
        designation: employment.designation,
        employerName: employment.employer_name,
        incomeFrequency: employment.income_frequency,
        totalMonthlyIncome: employment.total_monthly_income,
        srcfundsOtherDescription: employment.srcfunds_other_description
      } : null,
      contact: contact ? {
        mobileCountryCode: contact.mobile_country_code,
        mobileNumber: contact.mobile_number,
        email: contact.email,
        allowEmail: contact.allow_email,
        allowSms: contact.allow_sms,
        allowPhone: contact.allow_phone,
        allowDirectMail: contact.allow_direct_mail
      } : null,
      lifeHealthScreening,
      canVerify,
      isExpired,
      hasAnotherAgent,
      otherAgentName: hasAnotherAgent ? client.onboardedByAgentName : null
    });
    await audit({
      actorId: String(agentId),
      action: 'agent.kyc.verify_status.view',
      resourceType: 'kyc_verification',
      resourceId: String(clientUserId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, agentId, clientUserId },
    });
  } catch (error) {
    logger.error('Error fetching client verification status', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

const lifeHealthScreeningBodySchema = z.object({
  cancelledPreviousFuneralPolicy: z.enum(['yes', 'no']),
  bpCholesterolDiabetes: z.enum(['yes', 'no']),
  tbOrHiv: z.enum(['yes', 'no']),
  declinedLifeMedical: z.enum(['yes', 'no']),
  lungsLiverKidneysEpilepsy: z.enum(['yes', 'no']),
  heartStrokeCancerParalysis: z.enum(['yes', 'no']),
});

// GET /agents/clients/:clientUserId/life-health-screening
router.get('/agents/clients/:clientUserId/life-health-screening', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const clientUserId = Number(req.params.clientUserId);
  if (!Number.isFinite(clientUserId) || clientUserId <= 0) {
    return res.status(400).json({ error: 'invalid_client_user_id' });
  }
  try {
    const agentId = req.user?.id;
    if (!agentId) return res.status(401).json({ error: 'unauthorized' });

    const clientRows = await QUsers.getUserById(clientUserId);
    if (!clientRows.length) return res.status(404).json({ error: 'client_not_found' });

    const eligibility = await QLifeHealth.getLifeCoverEligibility(clientUserId);
    return res.json(eligibility);
  } catch (error) {
    logger.error('Error fetching life health screening', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /agents/clients/:clientUserId/life-health-screening
router.put('/agents/clients/:clientUserId/life-health-screening', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const clientUserId = Number(req.params.clientUserId);
  if (!Number.isFinite(clientUserId) || clientUserId <= 0) {
    return res.status(400).json({ error: 'invalid_client_user_id' });
  }
  const parsed = lifeHealthScreeningBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  }
  try {
    const agentId = req.user?.id;
    if (!agentId) return res.status(401).json({ error: 'unauthorized' });

    const clientRows = await QUsers.getUserById(clientUserId);
    if (!clientRows.length) return res.status(404).json({ error: 'client_not_found' });

    const client = clientRows[0];
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    const isAdmin = (req.user?.roles || []).includes('admin') || (req.user?.roles || []).includes('super_admin');
    if (clientHasAgent && !clientBelongsToThisAgent && !isAdmin) {
      return res.status(403).json({ error: 'client_belongs_to_another_agent' });
    }

    await QLifeHealth.upsertScreening(clientUserId, parsed.data, agentId);
    const eligibility = await QLifeHealth.getLifeCoverEligibility(clientUserId);

    await audit({
      actorId: String(agentId),
      action: 'agent.client.life_health_screening.upsert',
      resourceType: 'client_life_health_screening',
      resourceId: String(clientUserId),
      applicationId: null,
      ip: req.ip || null,
      meta: {
        clientUserId,
        lifeCoverRestricted: eligibility.lifeCoverRestricted,
      },
    });

    return res.json(eligibility);
  } catch (error) {
    logger.error('Error saving life health screening', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/verify-existing - Verify and link existing client
const verifyExistingSchema = z.object({
  clientUserId: z.number().int().positive(),
  confirmed: z.boolean(),
  notes: z.string().optional()
});

router.post('/agents/kyc/verify-existing', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
      logger.warn('AGENT_KYC_VERIFY: KYC status check failed', { clientUserId, kycStatus });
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
    
    logger.info('AGENT_KYC_VERIFY: client verified and linked', { clientUserId, isAgentTakeover });
    
    return res.json({
      success: true,
      clientUserId,
      message: isAgentTakeover 
        ? 'Client transferred to your account successfully' 
        : 'Client verified and linked to your account successfully'
    });
  } catch (error) {
    logger.error('Error verifying existing client', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/temp-uploads/verify?tempIds=123,456 - Verify temp uploads still exist
// Must be registered BEFORE /:tempId/view so Express doesn't match "verify" as a tempId param
router.get('/agents/kyc/temp-uploads/verify', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const raw = String(req.query.tempIds || '');
  const tempIds = raw.split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);

  if (tempIds.length === 0) {
    return res.status(400).json({ error: 'tempIds_required', message: 'Provide at least one tempId as a comma-separated query param.' });
  }

  try {
    const found = await QAgentKyc.verifyTempUploadsByIds(tempIds);
    const foundIds = new Set(found.map((r: any) => Number(r.id)));
    const missing = tempIds.filter(id => !foundIds.has(id));
    return res.json({ valid: missing.length === 0, missing });
  } catch (err) {
    logger.error('AGENT_KYC: error verifying temp uploads', { err });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/temp-uploads/:tempId/view - View temp upload by tempId
router.get('/agents/kyc/temp-uploads/:tempId/view', requireAuth, requireRole('agent', 'admin'), documentViewSecurityHeaders, async (req, res) => {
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
    
    const ext = tempUpload.mimeType === 'application/pdf' ? 'pdf'
      : tempUpload.mimeType === 'image/png' ? 'png'
      : 'jpg';
    res.setHeader('Content-Type', tempUpload.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="temp_${tempId}.${ext}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.send(fileContent);
  } catch (error) {
    logger.error('Error fetching temp upload for viewing', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/update-details/:clientUserId - Update client contact & address details
router.post('/agents/kyc/update-details/:clientUserId', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const { clientUserId } = req.params;

  const updateDetailsSchema = z.object({
    cellPhone: z.string().min(1).max(30).optional(),
    residentialAddress: z.object({
      unitNumber: z.string().max(50).optional(),
      buildingName: z.string().max(100).optional(),
      streetNumber: z.string().max(50).optional(),
      streetName: z.string().max(200).optional(),
      addressLine1: z.string().min(1).max(500),
      addressLine2: z.string().max(500).optional(),
      suburb: z.string().max(200).optional(),
      city: z.string().min(1).max(200),
      region: z.string().min(1).max(200),
      postalCode: z.string().max(20).optional(),
      country: z.string().min(1).max(100),
    }).optional(),
    postalAddress: z.object({
      unitNumber: z.string().max(50).optional(),
      buildingName: z.string().max(100).optional(),
      streetNumber: z.string().max(50).optional(),
      streetName: z.string().max(200).optional(),
      addressLine1: z.string().min(1).max(500),
      addressLine2: z.string().max(500).optional(),
      suburb: z.string().max(200).optional(),
      city: z.string().min(1).max(200),
      region: z.string().min(1).max(200),
      postalCode: z.string().max(20).optional(),
      country: z.string().min(1).max(100),
    }).optional(),
    contact: z.object({
      mobileCountryCode: z.string().max(10).optional(),
      mobileNumber: z.string().max(20).optional(),
      email: z.string().email().optional(),
      allowEmail: z.boolean().optional(),
      allowSms: z.boolean().optional(),
      allowPhone: z.boolean().optional(),
      allowDirectMail: z.boolean().optional(),
    }).optional(),
    employment: z.object({
      incomeSources: z.array(z.string()).optional(),
      occupation: z.string().max(200).optional(),
      designation: z.string().max(200).optional(),
      employerName: z.string().max(200).optional(),
      incomeFrequency: z.string().max(50).optional(),
      totalMonthlyIncome: z.number().optional(),
      srcfundsOtherDescription: z.string().max(500).optional(),
    }).optional(),
  });

  const parsed = updateDetailsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'validation_failed', details: parsed.error.flatten() });
  }

  try {
    const agentId = req.user?.id;
    if (!agentId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    // Verify client exists
    const clientRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }

    const client = clientRows[0];

    // Verify agent has access to this client
    const clientHasAgent = client.onboarded_by_agent_id !== null;
    const clientBelongsToThisAgent = client.onboarded_by_agent_id === agentId;
    if (clientHasAgent && !clientBelongsToThisAgent) {
      return res.status(403).json({ error: 'client_belongs_to_another_agent' });
    }

    const { cellPhone, residentialAddress, postalAddress, contact, employment } = parsed.data;

    // Update cell phone
    if (cellPhone !== undefined) {
      await QAgentKyc.updateClientCellPhone(Number(clientUserId), cellPhone);
    }

    // Update addresses via addressService
    if (residentialAddress) {
      const { upsertAddress } = await import('../services/addressService');
      await upsertAddress(String(clientUserId), {
        addressType: 'RESIDENTIAL',
        ...(residentialAddress.unitNumber !== undefined && { unitNumber: residentialAddress.unitNumber }),
        ...(residentialAddress.buildingName !== undefined && { buildingName: residentialAddress.buildingName }),
        ...(residentialAddress.streetNumber !== undefined && { streetNumber: residentialAddress.streetNumber }),
        ...(residentialAddress.streetName !== undefined && { streetName: residentialAddress.streetName }),
        addressLine1: residentialAddress.addressLine1,
        ...(residentialAddress.addressLine2 !== undefined && { addressLine2: residentialAddress.addressLine2 }),
        ...(residentialAddress.suburb !== undefined && { suburb: residentialAddress.suburb }),
        city: residentialAddress.city,
        region: residentialAddress.region,
        ...(residentialAddress.postalCode !== undefined && { postalCode: residentialAddress.postalCode }),
        country: residentialAddress.country,
        isPrimary: true,
      });
    }

    if (postalAddress) {
      const { upsertAddress } = await import('../services/addressService');
      await upsertAddress(String(clientUserId), {
        addressType: 'POSTAL',
        ...(postalAddress.unitNumber !== undefined && { unitNumber: postalAddress.unitNumber }),
        ...(postalAddress.buildingName !== undefined && { buildingName: postalAddress.buildingName }),
        ...(postalAddress.streetNumber !== undefined && { streetNumber: postalAddress.streetNumber }),
        ...(postalAddress.streetName !== undefined && { streetName: postalAddress.streetName }),
        addressLine1: postalAddress.addressLine1,
        ...(postalAddress.addressLine2 !== undefined && { addressLine2: postalAddress.addressLine2 }),
        ...(postalAddress.suburb !== undefined && { suburb: postalAddress.suburb }),
        city: postalAddress.city,
        region: postalAddress.region,
        ...(postalAddress.postalCode !== undefined && { postalCode: postalAddress.postalCode }),
        country: postalAddress.country,
        isPrimary: false,
      });
    }

    // Update contact details
    if (contact) {
      const { upsertContactDetails } = await import('../services/contactService');
      await upsertContactDetails(String(clientUserId), {
        ...(contact.mobileCountryCode !== undefined && { mobileCountryCode: contact.mobileCountryCode }),
        ...(contact.mobileNumber !== undefined && { mobileNumber: contact.mobileNumber }),
        ...(contact.email !== undefined && { email: contact.email }),
        ...(contact.allowEmail !== undefined && { allowEmail: contact.allowEmail }),
        ...(contact.allowSms !== undefined && { allowSms: contact.allowSms }),
        ...(contact.allowPhone !== undefined && { allowPhone: contact.allowPhone }),
        ...(contact.allowDirectMail !== undefined && { allowDirectMail: contact.allowDirectMail }),
      });
    }

    // Update employment details
    if (employment) {
      const { upsertEmployment } = await import('../services/employmentService');
      await upsertEmployment(String(clientUserId), {
        ...(employment.incomeSources !== undefined && { incomeSources: employment.incomeSources }),
        ...(employment.occupation !== undefined && { occupation: employment.occupation }),
        ...(employment.designation !== undefined && { designation: employment.designation }),
        ...(employment.employerName !== undefined && { employerName: employment.employerName }),
        ...(employment.incomeFrequency !== undefined && { incomeFrequency: employment.incomeFrequency }),
        ...(employment.totalMonthlyIncome !== undefined && { totalMonthlyIncome: employment.totalMonthlyIncome }),
        ...(employment.srcfundsOtherDescription !== undefined && {
          srcfundsOtherDescription: employment.srcfundsOtherDescription,
        }),
      });
    }

    await audit({
      actorId: String(agentId),
      action: 'agent.client.update_details',
      resourceType: 'user',
      resourceId: String(clientUserId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {
        cellPhoneUpdated: !!cellPhone,
        residentialUpdated: !!residentialAddress,
        postalUpdated: !!postalAddress,
        contactUpdated: !!contact,
        employmentUpdated: !!employment,
      },
    });

    logger.info('Agent updated client details', { agentId, clientUserId });

    return res.json({ success: true, message: 'Client details updated successfully' });
  } catch (error) {
    logger.error('Error updating client details', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agents/kyc/documents/:clientUserId/:docKey/view - View client document
router.get('/agents/kyc/documents/:clientUserId/:docKey/view', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
      action: 'agent.kyc.document.view',
      resourceType: 'kyc_document',
      resourceId: String(doc.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, clientUserId, docKey },
    });
    
    // Return document as image
    const fileContent = doc.fileContent;
    if (!fileContent) {
      return res.status(404).json({ error: 'document_content_not_found' });
    }
    
    const ext = doc.mimeType === 'application/pdf' ? 'pdf'
      : doc.mimeType === 'image/png' ? 'png'
      : 'jpg';
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${docKey}.${ext}"`);
    return res.send(fileContent);
  } catch (error) {
    logger.error('Error fetching document for viewing', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agents/kyc/replace-document - Replace a finalized id_front or id_back document on a PASSED/PENDING_REVIEW KYC
// Unlike /agents/kyc/upload (which stores a temp blob for the wizard flow), this endpoint directly
// replaces the persisted document attached to an existing KYC session without changing KYC status.
const replaceDocumentFieldsSchema = z.object({
  clientUserId: z.string().min(1),
  role: z.enum(['ID_FRONT', 'ID_BACK']),
  fileName: z.string().min(1),
});

router.post('/agents/kyc/replace-document', requireAuth, requireRole('agent', 'admin'), kycUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file_required', message: 'No file was included in the upload.' });

  const parse = replaceDocumentFieldsSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });

  const { clientUserId, role, fileName } = parse.data;
  const fileBuffer: Buffer = req.file.buffer;
  const mimeType = req.file.mimetype;
  const sizeBytes = fileBuffer.length;

  const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  if (!allowedMimeTypes.includes(mimeType.toLowerCase())) {
    return res.status(400).json({ error: 'invalid_file_type', message: 'Only JPEG, PNG, and PDF files are supported.' });
  }

  try {
    const agentId = req.user?.id;
    if (!agentId) return res.status(401).json({ error: 'unauthorized' });

    const maxBytes = 10 * 1024 * 1024;
    if (sizeBytes > maxBytes) {
      return res.status(400).json({ error: 'file_too_large', message: 'File size exceeds 10MB limit' });
    }

    const sanitizedName = sanitizeFilename(fileName);

    const fileTypeValidation = await validateFileType(fileBuffer, mimeType, sanitizedName);
    if (!fileTypeValidation.isValid) {
      return res.status(400).json({ error: 'invalid_file_type', message: 'File type validation failed', details: fileTypeValidation.errors });
    }

    const { validateFileFormatForTextract } = await import('../utils/fileFormatValidator');
    const textractValidation = validateFileFormatForTextract(fileBuffer, fileTypeValidation.detectedMime!);
    if (!textractValidation.isValid) {
      return res.status(400).json({ error: textractValidation.error || 'unsupported_format', message: textractValidation.suggestion || 'This file format is not supported.' });
    }

    const contentScan = scanFileContent(fileBuffer, fileTypeValidation.detectedMime!);
    if (contentScan.isDangerous) {
      return res.status(400).json({ error: 'dangerous_content', message: 'File contains potentially dangerous content.' });
    }

    // Verify client belongs to this agent
    const clientCheckRows = await QUsers.getUserById(Number(clientUserId));
    if (!clientCheckRows.length) return res.status(404).json({ error: 'client_not_found' });

    const clientRow = clientCheckRows[0];
    if (clientRow.onboarded_by_agent_id !== null && String(clientRow.onboarded_by_agent_id) !== String(agentId)) {
      return res.status(403).json({ error: 'client_belongs_to_another_agent' });
    }

    // Require an existing PASSED KYC session (with document FK columns)
    const passedSessionRows = await QKycSessions.getLatestPassedKycSession(clientUserId);
    if (!passedSessionRows || !passedSessionRows.length) {
      return res.status(409).json({ error: 'no_passed_kyc_session', message: 'Client does not have a passed KYC session. Use the KYC wizard to run KYC first.' });
    }
    const passedSessionId = passedSessionRows[0].id;
    const sessionWithDocsRows = await QKycSessions.getKycSessionWithDocuments(passedSessionId);
    if (!sessionWithDocsRows || !sessionWithDocsRows.length) {
      return res.status(500).json({ error: 'internal_error' });
    }
    const session = sessionWithDocsRows[0];
    const docKeyFromRole = role === 'ID_FRONT' ? 'id_front' : 'id_back';
    const sessionFkColumn = role === 'ID_FRONT' ? 'id_front_doc_id' : 'id_back_doc_id';

    const trustedMimeType = fileTypeValidation.detectedMime!;

    // NULL out the session FK and delete the existing document for this slot
    const existingDocId = session[sessionFkColumn] ? Number(session[sessionFkColumn]) : null;
    if (existingDocId) {
      await QKycSessions.clearKycSessionDocumentReference(passedSessionId, sessionFkColumn as any, existingDocId);
      await QKycDocuments.deleteKycDocumentsByIds([existingDocId]);
    }

    // Insert the replacement document with the correct finalized doc_key
    const insertResult = await QKycDocuments.insertKycDocumentWithContent({
      userId: clientUserId,
      docKey: docKeyFromRole,
      filePath: '',
      fileContent: fileBuffer,
      mimeType: trustedMimeType,
      sizeBytes,
      captureMetadata: JSON.stringify({ role, replacedAt: new Date().toISOString() }),
    });
    const newDocId = insertResult[0]?.id;

    // Update the session FK to point to the new document
    await QKycSessions.updateKycSessionAttachDocument(session.id, sessionFkColumn, newDocId);

    await audit({
      actorId: String(agentId),
      action: 'agent.kyc.document.replaced',
      resourceType: 'kyc_document',
      resourceId: String(newDocId),
      applicationId: null,
      ip: req.ip || null,
      meta: { clientUserId, role, docKey: docKeyFromRole, newDocumentId: newDocId, sessionId: session.id },
    });

    logger.debug('AGENT_KYC_REPLACE_DOCUMENT: document replaced', { agentId, clientUserId, role, newDocId });

    return res.json({ success: true, documentId: newDocId });
  } catch (error) {
    logger.error('Error replacing KYC document', { err: error, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
