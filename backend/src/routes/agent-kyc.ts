import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { AgentKycService, KycDocument } from '../services/agentKycService';
import { audit } from '../services/audit';
import { AppDataSource } from '../config/typeorm.ops';

const router = Router();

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
    title: z.string().optional(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    middleName: z.string().optional(),
    dateOfBirth: z.string(), // ISO date format YYYY-MM-DD
    sex: z.enum(['M', 'F', 'Other']),
    nationality: z.string(),
    idNumber: z.string().min(1),
    // Optional fields
    address: z.string().optional(),
    addressLine2: z.string().optional(),
    suburb: z.string().optional(),
    city: z.string().optional(),
    region: z.string().optional(),
    country: z.string().optional(),
    postalCode: z.string().optional()
  })
});

router.post('/agents/kyc/run', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = runKycSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientUserId, documentType, documents, identity } = parse.data;
  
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
    
    const kycDocuments: KycDocument[] = documents.map(doc => ({
      role: doc.role,
      tempId: doc.tempId,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes
    }));
    
    const result = await AgentKycService.runForClient({
      agentId: String(agentId),
      clientUserId,
      documentType,
      kycDocuments,
      identityData: identity
    });
    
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
        documentCount: documents.length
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
  
  try {
    const agentId = req.user?.id;
    
    // Decode base64 file data to buffer
    const fileBuffer = Buffer.from(fileData, 'base64');
    const sizeBytes = fileBuffer.length;
    
    // Verify client belongs to agent
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientUserId, agentId]
    );
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    // Store file content directly in database as blob
    // Use temp_upload as doc_key - will be updated when KYC is run
    const result = await AppDataSource.query(`
      INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes, created_at)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4, @5, GETUTCDATE())
    `, [clientUserId, 'temp_upload', '', fileBuffer, mimeType, sizeBytes]);
    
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
        fileName,
        mimeType,
        sizeBytes,
        tempId
      }
    });
    
    return res.json({
      tempId,
      fileName,
      mimeType,
      sizeBytes,
      role,
      message: 'File uploaded successfully. Use tempId when running KYC.'
    });
  } catch (error) {
    console.error('Error uploading KYC document:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
