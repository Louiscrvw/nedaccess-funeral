import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { AgentKycService, KycDocument } from '../services/agentKycService';
import { audit } from '../services/audit';
import { AppDataSource } from '../config/typeorm.ops';
import { validateCountry } from '../services/dropdownValidation';
import { validateFileType } from '../utils/fileValidation';
import { sanitizeFilename } from '../utils/filenameSanitizer';
import { scanFileContent } from '../utils/contentScanner';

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

router.post('/agents/kyc/run', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = await runKycSchema.safeParseAsync(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, documentType, documents, identity, contact, address, employment } = parse.data;
  
  try {
    const agentId = req.user?.id;
    
    // Verify client belongs to agent
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientUserId, agentId]
    );
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    // Verify temp uploads exist and belong to client
    for (const doc of documents) {
      const tempDoc = await AppDataSource.query(
        'SELECT TOP 1 id FROM kyc_documents WHERE id=@0 AND user_id=@1 AND doc_key=@2',
        [doc.tempId, clientUserId, 'temp_upload']
      );
      if (!tempDoc.length) {
        return res.status(404).json({ error: 'temp_upload_not_found', tempId: doc.tempId });
      }
    }
    
    // Check if ID number already exists for a different user
    const existingIdentity = await AppDataSource.query(
      `SELECT i.id, i.user_id, u.email, u.first_name, u.last_name, u.kyc_status
       FROM identities i 
       JOIN users u ON i.user_id = u.id 
       WHERE i.id_number = @0 AND i.user_id != @1`,
      [identity.idNumber, clientUserId]
    );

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
router.get('/agents/kyc/status/:userId', requireAuth, requireAgentOrOwner(), async (req, res) => {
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

router.post('/agents/kyc/upload', requireAuth, requireAgentOrOwner(), async (req, res) => {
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
    
    // Verify client belongs to agent
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientUserId, agentId]
    );
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    // Use detected MIME type (trusted) instead of claimed
    const trustedMimeType = fileTypeValidation.detectedMime!;
    
    // Store file content directly in database as blob
    // Use temp_upload as doc_key - will be updated when KYC is run
    // Store role in capture_metadata for retrieval
    const result = await AppDataSource.query(`
      INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes, capture_metadata, created_at)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, @5, @6, GETUTCDATE())
    `, [clientUserId, 'temp_upload', '', fileBuffer, trustedMimeType, sizeBytes, JSON.stringify({ role })]);
    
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
router.get('/agents/kyc/documents/:clientUserId', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const { clientUserId } = req.params;
  
  try {
    const agentId = req.user?.id;
    
    // Verify client belongs to agent
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientUserId, agentId]
    );
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    // Get temp uploads that haven't been used in a KYC session yet
    // Only return recent uploads (last 24 hours)
    const documents = await AppDataSource.query(`
      SELECT 
        id as tempId,
        mime_type as mimeType,
        size_bytes as sizeBytes,
        capture_metadata as metadata,
        created_at as createdAt
      FROM kyc_documents
      WHERE user_id = @0 
        AND doc_key = 'temp_upload'
        AND created_at > DATEADD(hour, -24, GETUTCDATE())
      ORDER BY created_at DESC
    `, [clientUserId]);
    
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

export default router;
