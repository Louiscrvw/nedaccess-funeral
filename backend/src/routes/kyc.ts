import { Router, type Router as IRouter, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole, requireKycSessionOwner, requireRole, blockAgents } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { getKycResult, runKyc } from '../services/kyc';
import { generateCertificate } from '../services/certificate';
import crypto from 'crypto';
import { encryptPath, decryptPath } from '../services/paths';
import fs from 'node:fs';
import { env } from '../config/env';
import { documents as QDocuments, kycSessions as QKycSessions, kycDocuments as QKycDocuments, users as QUsers, identities as QIdentities, userConsents as QUserConsents, systemSettings as QSystemSettings } from '../queries';
import { validateFileType } from '../utils/fileValidation';
import { scanFileContent } from '../utils/contentScanner';
import { isKycAutomatedEnabled, getKycValidityDays } from '../services/featureFlags';

const router: IRouter = Router();

// GET /kyc/documents – list current user's KYC documents (encrypted paths) - User only
router.get('/kyc/documents', requireAuth, blockAgents, async (req: Request, res: Response) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rowsResult: unknown = await QKycDocuments.getUserKycDocuments(req.user!.id);
    const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
    
    // Parse capture_metadata for each document
    const documents = rows.map((row: any) => ({
      id: row.id,
      docKey: row.doc_key,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
      capture: row.capture_metadata ? JSON.parse(row.capture_metadata) : null
    }));
    
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.documents.list',
      resourceType: 'kyc_documents',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: documents.length },
    });
    return res.json({ 
      items: documents,
      count: documents.length 
    });
  } catch (err) {
    logger.error('KYC documents list failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'kyc_documents_list_failed' });
  }
});

// GET /applications/:id/documents – list documents for an application (encrypted paths)
router.get('/applications/:id/documents', requireAuth, async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = params.data.id;
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    
    // Check unified applications table
    const QApplications = (await import('../queries')).applications;
    const appResult = await QApplications.getApplicationOwnership(applicationId);
    
    if (!appResult || appResult.length === 0) {
      logger.warn('Documents: application not found', { applicationId });
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = appResult[0];
    
    // Check authorization: user owns it OR agent created it OR agent has client access OR admin/ops
    const isOwner = String(app.user_id) === String(userId);
    const isCreatingAgent = app.created_by_agent_id && String(app.created_by_agent_id) === String(userId);
    const isAdmin = userRoles.includes('admin') || userRoles.includes('ops');
    
    // For agents: also check if they have access to this client via agent_clients relationship
    let hasClientAccess = false;
    if (userRoles.includes('agent') && !isOwner && !isCreatingAgent && !isAdmin) {
      const { hasAgentClientAccess } = await import('../services/agentClientService');
      hasClientAccess = await hasAgentClientAccess(Number(userId), Number(app.user_id));
    }
    
    const isAuthorized = isOwner || isCreatingAgent || isAdmin || hasClientAccess;
    
    if (!isAuthorized) {
      logger.warn('Documents: user not authorized', { userId, applicationId });
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // Determine if agent application for document table selection
    const isAgentApp = app.application_type === 'AGENT';
    
    // Fetch documents
    const rowsResult: unknown = await QDocuments.getApplicationDocuments(applicationId, isAgentApp);
    const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
    
    logger.debug('Documents found for application', { applicationId, isAgentApp, count: rows.length });
    return res.json({ items: rows });
  } catch (err) {
    logger.error('List documents failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'application_documents_list_failed' });
  }
});

// GET /kyc/documents/:id/content – serve user KYC document content (from blob or legacy file path)
router.get('/kyc/documents/:id/content', requireAuth, async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rowsResult: unknown = await QKycDocuments.getKycDocumentContentById(params.data.id);
    const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
    if (!rows.length || !rows[0]) return res.status(404).json({ error: 'document_not_found' });
    const row = rows[0];
    if (String(row.user_id) !== String(req.user!.id)) return res.status(403).json({ error: 'forbidden' });
    
    // Audit log for compliance (GDPR/POPIA)
    const { audit } = await import('../services/audit');
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.document.view',
      resourceType: 'kyc_document',
      resourceId: String(params.data.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        docKey: row.doc_key,
        mimeType: row.mime_type,
        requestId: req.id,
      },
    });
    
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    
    // New approach: Serve from blob if file_content exists
    if (row.file_content) {
      const fileBuffer = Buffer.from(row.file_content);
      res.setHeader('Content-Length', String(fileBuffer.length));
      return res.send(fileBuffer);
    }
    
    // Legacy approach: Serve from file path
    const fp = row.file_path as string;
    if (!fp) return res.status(404).json({ error: 'file_content_missing' });
    
    // If S3 reference, not implemented for streaming here
    if (typeof fp === 'string' && fp.startsWith('{')) return res.status(501).json({ error: 'stream_not_supported_for_s3' });
    
    const localPath = decryptPath(fp);
    const stream = fs.createReadStream(localPath);
    stream.on('error', () => res.status(404).json({ error: 'file_missing' }));
    stream.pipe(res);
  } catch (err) {
    logger.error('KYC document stream failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'kyc_document_stream_failed' });
  }
});

// GET /applications/:appId/documents/:docId/content – serve application document content (from blob or legacy file path)
router.get('/applications/:appId/documents/:docId/content', requireAuth, async (req: Request, res: Response) => {
  const params = z.object({ appId: z.coerce.number().int().positive(), docId: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const applicationId = params.data.appId;
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    
    // Check authorization
    // Admin/ops can access any application
    if (userRoles.includes('admin') || userRoles.includes('ops')) {
      // Application exists, fetch document below
    } else {
      // Check unified applications table for ownership or agent access
      const appsResult: unknown = await AppDataSource.query(
        'SELECT id, user_id, created_by_agent_id FROM applications WHERE id = @0',
        [applicationId]
      );
      const apps: any[] = Array.isArray(appsResult) ? appsResult : [];
      
      if (!apps.length) {
        logger.warn('Document content: application not found', { applicationId });
        return res.status(404).json({ error: 'application_not_found' });
      }
      
      const app = apps[0];
      const isOwner = String(app.user_id) === String(userId);
      const isCreatingAgent = app.created_by_agent_id && String(app.created_by_agent_id) === String(userId);
      
      // Check if user is owner OR the agent who created the application
      const isAuthorized = isOwner || isCreatingAgent;
      
      if (!isAuthorized) {
        logger.warn('Document content: user not authorized', { userId, applicationId });
        return res.status(403).json({ error: 'forbidden' });
      }
    }
    
    // Fetch document from unified application_documents table
    const rowsResult: unknown = await QDocuments.getApplicationDocumentContentById(params.data.docId, false);
    const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
    if (!rows.length || !rows[0]) return res.status(404).json({ error: 'document_not_found' });
    const row = rows[0];
    if (Number(row.application_id) !== Number(params.data.appId)) return res.status(400).json({ error: 'document_wrong_application' });
    
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    
    // New approach: Serve from blob if file_content exists
    if (row.file_content) {
      const fileBuffer = Buffer.from(row.file_content);
      res.setHeader('Content-Length', String(fileBuffer.length));
      logger.debug('Serving document from blob', { applicationId, docId: params.data.docId });
      return res.send(fileBuffer);
    }
    
    // Legacy approach: Serve from file path
    const fp = row.file_path as string;
    if (!fp) return res.status(404).json({ error: 'file_content_missing' });
    
    if (typeof fp === 'string' && fp.startsWith('{')) return res.status(501).json({ error: 'stream_not_supported_for_s3' });
    
    const localPath = decryptPath(fp);
    const stream = fs.createReadStream(localPath);
    stream.on('error', () => res.status(404).json({ error: 'file_missing' }));
    logger.debug('Serving document from file path', { applicationId, docId: params.data.docId });
    stream.pipe(res);
  } catch (err) {
    logger.error('Serve document failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'application_document_stream_failed' });
  }
});

// Allow authenticated users for KYC flows (10 requests per minute)
const runLimiter = rateLimit({ windowMs: 60_000, max: 10 });

const nowUtc = () => new Date();
const addMinutes = (d: Date, mins: number) => new Date(d.getTime() + mins * 60_000);
// POST /kyc/documents — user-scoped document registration
router.post('/kyc/documents', requireAuth, idempotency(), async (req: Request, res: Response) => {
  const schema = z.object({
    docKey: z.enum(['kyc_selfie','kyc_id_front','kyc_id_back','kyc_id_hold','kyc_passport']),
    tempId: z.number().int().positive().optional(), // ID from POST /uploads
    filePath: z.string().min(1).optional(), // Legacy: for backwards compatibility
    s3: z.object({ bucket: z.string(), key: z.string() }).optional(), // Legacy: for backwards compatibility
    mimeType: z.string().min(1).optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
    capture: z.object({ live: z.boolean(), cameraFacing: z.enum(['user','environment']).optional(), device: z.string().optional() }).optional(),
  }).refine((v) => !!(v.tempId || v.filePath || v.s3), { message: 'tempId_filePath_or_s3_required' });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const { docKey, tempId, filePath, mimeType, sizeBytes, s3, capture } = parsed.data as any;
    
    if (!env.ALLOW_ID_UPLOADS) {
      if ((docKey === 'kyc_id_front' || docKey === 'kyc_id_back' || docKey === 'kyc_passport') && (!capture || capture.live !== true)) {
        return res.status(400).json({ error: 'live_capture_required' });
      }
    }
    
    let kycDocumentId: number;
    
    // New approach: Use tempId from POST /uploads (file already in DB)
    if (tempId) {
      // Verify temp upload exists in temporary_uploads table and belongs to user
      const tempDocResult: unknown = await QKycDocuments.getTemporaryUpload(tempId, req.user!.id);
      const tempDoc: any[] = Array.isArray(tempDocResult) ? tempDocResult : [];
      
      if (!tempDoc.length || !tempDoc[0] || !tempDoc[0].file_content) {
        return res.status(404).json({ error: 'temp_upload_not_found' });
      }
      const tempDocRow = tempDoc[0];
      
      // Re-validate file content for KYC documents (strict - images only)
      logger.debug('KYC document: re-validating file content from temp upload');
      
      const fileBuffer = Buffer.from(tempDocRow.file_content);
      const fileName = tempDocRow.original_name || 'kyc_document';
      const claimedMimeType = tempDocRow.mime_type;
      
      // KYC documents should only be images (not PDFs)
      const allowedKycMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
      
      if (!allowedKycMimes.includes(claimedMimeType)) {
        logger.warn('KYC document: invalid MIME type', {
          docKey,
          claimedMimeType,
          allowedTypes: allowedKycMimes,
        });
        
        return res.status(400).json({
          error: 'invalid_kyc_document_type',
          message: 'KYC documents must be images (JPEG, PNG, WEBP, HEIC)',
          allowedTypes: allowedKycMimes,
        });
      }
      
      // Validate file type using magic bytes
      const fileTypeValidation = await validateFileType(
        fileBuffer,
        claimedMimeType,
        fileName
      );
      
      if (!fileTypeValidation.isValid) {
        logger.warn('KYC document: file type validation failed', {
          tempId,
          docKey,
          fileName,
          errors: fileTypeValidation.errors,
        });
        
        await audit({
          actorId: req.user!.id,
          action: 'kyc.document.validation_failed',
          resourceType: 'user',
          resourceId: String(req.user!.id),
          applicationId: null,
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: {
            tempId,
            docKey,
            errors: fileTypeValidation.errors,
          },
        });
        
        return res.status(400).json({
          error: 'invalid_file_type',
          message: 'File type validation failed',
          details: fileTypeValidation.errors,
        });
      }
      
      // Scan file content for dangerous patterns
      const contentScan = scanFileContent(fileBuffer, fileTypeValidation.detectedMime!);
      
      if (contentScan.isDangerous) {
        logger.warn('KYC document: dangerous content detected', {
          tempId,
          docKey,
          fileName,
          threats: contentScan.threats,
        });
        
        await audit({
          actorId: req.user!.id,
          action: 'kyc.document.dangerous_content',
          resourceType: 'user',
          resourceId: String(req.user!.id),
          applicationId: null,
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: {
            tempId,
            docKey,
            threats: contentScan.threats,
          },
        });
        
        return res.status(400).json({
          error: 'dangerous_content',
          message: 'File contains potentially dangerous content',
          details: contentScan.threats,
        });
      }
      
      logger.debug('KYC document: file content validation passed');
      
      // Check for existing replaceable document (not attached to active/passed sessions)
      const replaceableResult = await QKycDocuments.getReplaceableKycDocument(
        req.user!.id,
        docKey
      );
      const replaceable = Array.isArray(replaceableResult) ? replaceableResult : [];
      
      if (replaceable.length > 0 && replaceable[0]) {
        const oldDocId = replaceable[0].id;
        logger.info('KYC document: replacing existing document', {
          userId: req.user!.id,
          docKey,
          oldDocumentId: oldDocId,
          tempId
        });

        // NULL out FK references in kyc_sessions before deleting to avoid constraint violations
        for (const col of ['id_front_doc_id', 'id_back_doc_id', 'selfie_doc_id', 'id_hold_doc_id'] as const) {
          await QKycSessions.clearKycSessionDocumentReference(0, col, oldDocId);
        }
        // Delete the old document
        await QKycDocuments.deleteKycDocumentsByIds([oldDocId]);
        
        await audit({
          actorId: req.user!.id,
          action: 'kyc.document.replaced',
          resourceType: 'user',
          resourceId: String(req.user!.id),
          applicationId: null,
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: { docKey, oldDocumentId: oldDocId, newTempId: tempId }
        });
      }
      
      // Create a new kyc_documents record with the file content from temp upload
      const insResult: unknown = await QKycDocuments.insertKycDocumentWithContent({
        userId: req.user!.id,
        docKey,
        filePath: '',
        fileContent: tempDocRow.file_content,
        mimeType: tempDocRow.mime_type,
        sizeBytes: tempDocRow.size_bytes,
        captureMetadata: JSON.stringify(capture || null),
      });
      const ins: any[] = Array.isArray(insResult) ? insResult : [];
      
      kycDocumentId = Number(ins[0]?.id);
      
      // Delete the temporary upload record (cleanup)
      await QKycDocuments.deleteTemporaryUpload(tempId);
    } 
    // Legacy approach: filePath or S3 (no file_content, store path)
    else {
      // Check for existing replaceable document (legacy path)
      const replaceableResult = await QKycDocuments.getReplaceableKycDocument(
        req.user!.id,
        docKey
      );
      const replaceable = Array.isArray(replaceableResult) ? replaceableResult : [];
      
      if (replaceable.length > 0 && replaceable[0]) {
        const oldDocId = replaceable[0].id;
        logger.info('KYC document: replacing existing document (legacy)', {
          userId: req.user!.id,
          docKey,
          oldDocumentId: oldDocId
        });

        // NULL out FK references in kyc_sessions before deleting to avoid constraint violations
        for (const col of ['id_front_doc_id', 'id_back_doc_id', 'selfie_doc_id', 'id_hold_doc_id'] as const) {
          await QKycSessions.clearKycSessionDocumentReference(0, col, oldDocId);
        }
        // Delete the old document
        await QKycDocuments.deleteKycDocumentsByIds([oldDocId]);
        
        await audit({
          actorId: req.user!.id,
          action: 'kyc.document.replaced',
          resourceType: 'user',
          resourceId: String(req.user!.id),
          applicationId: null,
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: { docKey, oldDocumentId: oldDocId, legacy: true }
        });
      }
      
      const storedPath = filePath ? encryptPath(filePath) : JSON.stringify({ kind: 's3', bucket: s3!.bucket, key: s3!.key });
      const insResult: unknown = await QKycDocuments.insertKycDocumentLegacy({
        userId: req.user!.id,
        docKey,
        filePath: storedPath,
        mimeType: mimeType || 'application/octet-stream',
        sizeBytes: sizeBytes || 0,
        captureMetadata: JSON.stringify(capture || null),
      });
      const ins: any[] = Array.isArray(insResult) ? insResult : [];
      kycDocumentId = Number(ins[0]?.id);
    }
    
    await audit({ actorId: req.user!.id, action: 'kyc.document.register', resourceType: 'user', resourceId: String(req.user!.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { docKey, mimeType, sizeBytes } });
    return res.status(201).json({ ok: true, kycDocumentId });
  } catch (err) {
    logger.error('KYC document register failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'kyc_document_register_failed' });
  }
});

router.post('/kyc/sessions', requireAuth, idempotency(), async (req: Request, res: Response) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const sessionUserId: string = String(req.user!.id);

    // Enforce daily attempt limit — read from system_settings so it can be adjusted
    // via the admin panel without a redeployment. Fall back to env var then to 4.
    const limitSetting = await QSystemSettings.getSystemSetting('kyc_daily_attempt_limit');
    const maxAttemptsPerDay: number = limitSetting
      ? Math.max(1, parseInt(String(limitSetting.setting_value), 10) || 4)
      : (env.KYC_MAX_ATTEMPTS_PER_DAY ?? 4);

    const attemptRows = await QKycSessions.countSubmittedKycSessionsLast24Hours(sessionUserId);
    const attemptCount: number = Number(attemptRows?.[0]?.cnt ?? 0);
    if (attemptCount >= maxAttemptsPerDay) {
      return res.status(429).json({
        error: 'kyc_daily_limit_exceeded',
        message: `You have reached the daily verification limit (${maxAttemptsPerDay} attempts). Please try again in 24 hours.`,
        attemptsUsed: attemptCount,
        limit: maxAttemptsPerDay,
      });
    }

    // Expire any still-in-progress sessions and delete documents from failed attempts.
    // We always run this cleanup so that repeated failures don't leave stale docs behind.
    // Documents from PASSED/PENDING_REVIEW sessions are preserved (they are the "winning" docs).

    // 1. Expire any incomplete sessions (CREATED / PENDING / PROCESSING)
    const existingSessionsResult: unknown = await QKycSessions.getIncompleteKycSessions(sessionUserId);
    const existingSessions: any[] = Array.isArray(existingSessionsResult) ? existingSessionsResult : [];
    for (const oldSession of existingSessions) {
      if (oldSession?.id) {
        await QKycSessions.expireKycSession(oldSession.id);
        logger.debug(`Expired incomplete KYC session ${oldSession.id}`);
      }
    }

    // 2. NULL FK refs from FAILED/EXPIRED sessions so their docs can be deleted safely
    await QKycSessions.nullifyNonPassedSessionDocRefs(sessionUserId);

    // 3. Delete all docs that are not referenced by a PASSED/PENDING_REVIEW session
    await QKycDocuments.deleteFailedKycDocumentsForUser(sessionUserId);
    logger.debug('Cleaned up failed KYC documents for user', { userId: sessionUserId });

    if (existingSessions.length > 0) {
      await audit({
        actorId: req.user!.id,
        action: 'kyc.cleanup_old_sessions',
        resourceType: 'user',
        resourceId: String(sessionUserId),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: {
          cancelledSessions: existingSessions.length,
          sessionIds: existingSessions.map((s: any) => s?.id).filter((id: any) => id !== undefined),
        },
      });
    }

    // No active session found, create a new one
    const sessionId = `kyc-${crypto.randomUUID()}`;
    const expiresAt = addMinutes(nowUtc(), 30);
    let resInsResult: unknown;
    try {
      resInsResult = await QKycSessions.insertKycSession({
        userId: sessionUserId,
        sessionId,
        kind: 'KYC',
        status: 'CREATED',
        expiresAt,
        documentType: 'ID_CARD',
      });
    } catch {
      resInsResult = await QKycSessions.insertKycSession({
        userId: sessionUserId,
        sessionId,
        kind: 'LIVENESS',
        status: 'CREATED',
        expiresAt,
        documentType: 'ID_CARD',
      });
    }
    const resIns: any[] = Array.isArray(resInsResult) ? resInsResult : [];
    const newId = Number(resIns[0]?.id);
    
    await audit({ 
      actorId: req.user!.id, 
      action: 'kyc.create', 
      resourceType: 'user', 
      resourceId: String(sessionUserId), 
      applicationId: null, 
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
      meta: { 
        kycSessionId: newId,
        sessionId: sessionId,
        newSession: true
      } 
    });
    
    res.status(201).json({ 
      id: newId, 
      status: 'CREATED', 
      userId: sessionUserId, 
      expiresAt: expiresAt.toISOString(),
      sessionId: sessionId,
      documentType: 'ID_CARD',
      reused: false
    });
  } catch (err) {
    logger.error('KYC session create failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'kyc_create_failed' });
  }
});

async function ensureSessionActive(sessionId: number): Promise<{ ok: boolean; code?: 'session_not_found' | 'expired' }> {
  const sessResult: unknown = await QKycSessions.getKycSessionById(sessionId);
  const sess: any[] = Array.isArray(sessResult) ? sessResult : [];
  if (!sess.length || !sess[0]) return { ok: false, code: 'session_not_found' };
  const s = sess[0];
  if (s.status === 'FAILED') return { ok: false, code: 'expired' };
  if (s.expires_at && new Date(s.expires_at).getTime() < Date.now()) {
    await QKycSessions.updateKycSessionStatusToFailed(sessionId);
    return { ok: false, code: 'expired' };
  }
  return { ok: true };
}

// Clean up expired sessions
async function cleanupExpiredSessions() {
  try {
    const result = await QKycSessions.updateExpiredKycSessions();
    logger.info('Cleaned up expired KYC sessions');
  } catch (error) {
    logger.error('Error cleaning up expired sessions', { err: error });
  }
}

// GET /kyc/sessions/current - Get current active session for user
router.get('/kyc/sessions/current', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Clean up expired sessions first
    await cleanupExpiredSessions();
    
    const sessionUserId: string = String(req.user!.id);
    
    const activeSessionResult: unknown = await QKycSessions.getActiveKycSession(sessionUserId);
    const activeSession: any[] = Array.isArray(activeSessionResult) ? activeSessionResult : [];

    if (activeSession.length === 0 || !activeSession[0]) {
      return res.status(404).json({ error: 'no_active_session' });
    }

    const session = activeSession[0];
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.session.view',
      resourceType: 'kyc_session',
      resourceId: String(session.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    res.json({
      id: session.id,
      sessionId: session.session_id,
      status: session.status,
      documentType: session.document_type,
      expiresAt: session.expires_at ? new Date(session.expires_at).toISOString() : null,
      createdAt: session.created_at,
      updatedAt: session.updated_at,
      documents: {
        selfie: session.selfie_doc_id,
        idFront: session.id_front_doc_id,
        idBack: session.id_back_doc_id,
        idHold: session.id_hold_doc_id
      }
    });
  } catch (err) {
    logger.error('Get current session failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'get_current_session_failed' });
  }
});

// POST /kyc/sessions/cleanup - Clean up expired sessions (admin only)
router.post('/kyc/sessions/cleanup', requireAuth, requireRole('admin', 'ops'), async (req: Request, res: Response) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    await cleanupExpiredSessions();
    
    // Get count of failed sessions
    const failedCountResult: unknown = await QKycSessions.countFailedKycSessions();
    const failedCount: any[] = Array.isArray(failedCountResult) ? failedCountResult : [];
    
    res.json({ 
      ok: true, 
      failedSessionsCount: failedCount[0]?.count || 0,
      message: 'Expired sessions cleaned up successfully'
    });
  } catch (err) {
    logger.error('Cleanup failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'cleanup_failed' });
  }
});

router.post('/kyc/sessions/:id/attach', requireAuth, requireKycSessionOwner(), idempotency(), async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const bodyParsed = z.object({ role: z.enum(['selfie', 'id_front', 'id_back', 'id_hold', 'passport', 'drivers_front']), kycDocumentId: z.coerce.number().int().positive() }).safeParse(req.body);
  if (!params.success || !bodyParsed.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    const sess = await QKycSessions.getKycSessionWithUserId(params.data.id) as any[];
    if (!sess.length) return res.status(404).json({ error: 'session_not_found' });
    
    // Whitelist allowed column names to prevent SQL injection
    const allowedColumns: Record<string, string> = {
      'selfie': 'selfie_doc_id',
      'id_front': 'id_front_doc_id',
      'id_back': 'id_back_doc_id',
      'id_hold': 'id_hold_doc_id',
      'passport': 'id_front_doc_id', // Passport uses id_front column
    };
    
    const role = bodyParsed.data.role;
    const col = allowedColumns[role];
    
    if (!col) {
      return res.status(400).json({ error: 'invalid_role', message: `Invalid role: ${role}. Allowed: ${Object.keys(allowedColumns).join(', ')}` });
    }
    
    const kycDocId = bodyParsed.data.kycDocumentId;
    const docResult: unknown = await QKycDocuments.getKycDocumentById(kycDocId);
    const doc: any[] = Array.isArray(docResult) ? docResult : [];
    if (!doc.length || !doc[0] || !sess[0]) return res.status(404).json({ error: 'document_not_found' });
    if (String(doc[0].user_id) !== String(sess[0].user_id)) return res.status(400).json({ error: 'document_wrong_user' });
    
    // Use whitelisted column name - safe from SQL injection
    await QKycSessions.updateKycSessionAttachDocument(params.data.id, col, kycDocId);
    await audit({ actorId: req.user!.id, action: 'kyc.attach', resourceType: 'user', resourceId: String(sess[0].user_id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { role: bodyParsed.data.role } });
    res.json({ ok: true, role: bodyParsed.data.role });
  } catch (err) {
    logger.error('KYC attach failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'kyc_attach_failed' });
  }
});

router.post('/kyc/sessions/:id/run', requireAuth, requireKycSessionOwner(), runLimiter, async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  // Check biometric consent before processing
  const userId = String(req.user!.id);
  const hasBiometricConsent = await QUserConsents.hasConsent(userId, 'biometric');
  
  if (!hasBiometricConsent) {
    return res.status(403).json({
      error: 'biometric_consent_required',
      message: 'Biometric processing consent is required to complete KYC verification. Please provide consent before proceeding.',
    });
  }
  
  // Optional manual identity data from frontend
  const bodySchema = z.object({
    manualIdentityData: z.object({
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      middleName: z.string().optional(),
      dateOfBirth: z.string().optional(),
      sex: z.string().optional(),
      nationality: z.string().optional(),
      idNumber: z.string().optional(),
      maritalStatus: z.string().optional(),
      placeOfBirth: z.string().optional(),
      countryOfBirth: z.string().optional(),
      residenceStatus: z.string().optional(),
      title: z.string().optional(),
      passportIssueDate: z.string().optional(),
      passportExpiryDate: z.string().optional(),
      passportIssuePlace: z.string().optional(),
      passportIssueCountry: z.string().optional(),
      // Compliance fields
      qualificationLevel: z.string().optional(),
      hasMultipleCitizenships: z.boolean().optional(),
      isUsCitizen: z.boolean().optional(),
      hasForeignTaxObligations: z.boolean().optional(),
      complianceDetails: z.string().optional()
    }).optional(),
    addressData: z.object({
      addressType: z.literal('RESIDENTIAL'),
      unitNumber: z.string().optional(),
      buildingName: z.string().optional(),
      streetNumber: z.string().optional(),
      streetName: z.string().optional(),
      addressLine1: z.string().optional(),
      addressLine2: z.string().optional(),
      suburb: z.string().optional(),
      city: z.string().optional(),
      region: z.string().optional(),
      country: z.string().optional(),
      postalCode: z.string().optional()
    }).optional(),
    postalAddressData: z.object({
      addressType: z.literal('POSTAL'),
      postalType: z.string().optional(),
      postalIdentifier: z.string().optional(),
      addressLine1: z.string().optional(),
      addressLine2: z.string().optional(),
      city: z.string().optional(),
      region: z.string().optional(),
      country: z.string().optional(),
      postalCode: z.string().optional()
    }).optional(),
    contactData: z.object({
      mobileCountryCode: z.string().optional(),
      mobileNumber: z.string().optional(),
      email: z.string().email().optional(),
      allowEmail: z.boolean().optional(),
      allowSms: z.boolean().optional(),
      allowPhone: z.boolean().optional(),
      allowDirectMail: z.boolean().optional()
    }).optional(),
    employmentData: z.object({
      employmentStatus: z.string().optional(),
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
      srcfundsOtherDescription: z.string().optional(),
      industry: z.string().optional(),
      yearsEmployed: z.number().optional(),
      monthsEmployed: z.number().optional(),
      grossIncome: z.number().optional(),
      netIncome: z.number().optional(),
      otherIncome: z.number().optional(),
      otherIncomeSource: z.string().optional(),
      startDate: z.string().optional(),
      jobTitle: z.string().optional(),
      payFrequency: z.string().optional()
    }).optional()
  }).optional();
  
  const bodyResult = bodySchema.safeParse(req.body);
  
  // Log validation failures for debugging
  if (!bodyResult.success) {
    logger.warn('KYC API body validation failed', { issues: bodyResult.error.issues, bodyKeys: Object.keys(req.body || {}) });
  }
  
  const manualIdentityData = bodyResult.success ? bodyResult.data?.manualIdentityData : undefined;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active: { ok: boolean; code?: string } = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    
    // Determine required documents based on intended document_type (front/back/passport + selfies)
    const sessRowResult: unknown = await QKycSessions.getKycSessionWithDocuments(params.data.id);
    const sessRow: any[] = Array.isArray(sessRowResult) ? sessRowResult : [];
    if (!sessRow.length || !sessRow[0]) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    const sessRowData = sessRow[0];
    // Only National ID cards are accepted
    const missing: string[] = [];
    if (!sessRowData.selfie_doc_id) missing.push('selfie');
    if (!sessRowData.id_front_doc_id) missing.push('id_front');
    if (!sessRowData.id_back_doc_id) missing.push('id_back');
    if (!sessRowData.id_hold_doc_id) missing.push('id_hold');
    if (missing.length) return res.status(400).json({ error: 'required_documents_missing', missing });
    
    // Attempt limits (per user per 24h)
    const attemptsResult: unknown = await QKycSessions.countKycSessionAttemptsLast24Hours(req.user!.id);
    const attempts: any[] = Array.isArray(attemptsResult) ? attemptsResult : [];
    const cnt = Number(attempts[0]?.cnt || 0);
    if (cnt >= env.KYC_MAX_ATTEMPTS_PER_DAY) return res.status(429).json({ error: 'attempt_limit_reached', limit: env.KYC_MAX_ATTEMPTS_PER_DAY });

    // Get user email for notifications
    const userInfoResult: unknown = await QUsers.getUserEmailById(req.user!.id);
    const userInfo: any[] = Array.isArray(userInfoResult) ? userInfoResult : [];
    
    if (!userInfo.length || !userInfo[0]) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    const userInfoRow = userInfo[0];
    
    // Save profile data BEFORE KYC processing to prevent data loss if KYC fails
    // Try to save each piece independently, even if overall validation failed
    const rawBody = req.body || {};
    const addressData = bodyResult.success ? bodyResult.data?.addressData : rawBody.addressData;
    const postalAddressData = bodyResult.success ? bodyResult.data?.postalAddressData : rawBody.postalAddressData;
    const contactData = bodyResult.success ? bodyResult.data?.contactData : rawBody.contactData;
    const employmentData = bodyResult.success ? bodyResult.data?.employmentData : rawBody.employmentData;
    
    // Save residential address
    if (addressData && typeof addressData === 'object') {
      try {
        const { upsertAddress } = await import('../services/addressService');
        await upsertAddress(req.user!.id, { ...addressData, addressType: 'RESIDENTIAL' });
        logger.debug('KYC API: saved residential address', { userId: req.user?.id });
      } catch (addrErr: any) {
        logger.error('KYC API: failed to save residential address', { err: addrErr, userId: req.user?.id });
      }
    }
    
    // Save postal address
    if (postalAddressData && typeof postalAddressData === 'object') {
      try {
        const { upsertAddress } = await import('../services/addressService');
        await upsertAddress(req.user!.id, { ...postalAddressData, addressType: 'POSTAL' });
        logger.debug('KYC API: saved postal address', { userId: req.user?.id });
      } catch (postalErr: any) {
        logger.error('KYC API: failed to save postal address', { err: postalErr, userId: req.user?.id });
      }
    }
    
    // Save contact details
    if (contactData && typeof contactData === 'object') {
      try {
        const { upsertContactDetails } = await import('../services/contactService');
        await upsertContactDetails(req.user!.id, contactData);
        logger.debug('KYC API: saved contact details', { userId: req.user?.id });
      } catch (contactErr: any) {
        logger.error('KYC API: failed to save contact details', { err: contactErr, userId: req.user?.id });
      }
    }
    
    // Save employment details
    if (employmentData && typeof employmentData === 'object') {
      try {
        const { upsertEmployment } = await import('../services/employmentService');
        await upsertEmployment(req.user!.id, employmentData);
        logger.debug('KYC API: saved employment details', { userId: req.user?.id });
      } catch (empErr: any) {
        logger.error('KYC API: failed to save employment details', { err: empErr, userId: req.user?.id });
      }
    }

    // When automated KYC is disabled, route to manual review only
    // Check database flag with env fallback
    const kycAutomatedEnabled = await isKycAutomatedEnabled();
    if (!kycAutomatedEnabled) {
      await QKycSessions.updateKycSessionStatusSimple(params.data.id, 'PENDING_REVIEW');
      const { createKycReview, ReviewType: KycReviewType } = await import('../services/reviewsAndRisk');
      await createKycReview({
        kycSessionId: params.data.id,
        reviewType: KycReviewType.MANUAL_ESCALATION,
        notes: 'Automated KYC disabled - manual review required',
      });
      await audit({
        actorId: req.user!.id,
        action: 'kyc.submitted_manual_review',
        resourceType: 'user',
        resourceId: String(req.user!.id),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { kycSessionId: params.data.id },
      });
      return res.json({
        message: 'Your verification has been submitted for manual review by our team.',
        kycSessionId: params.data.id,
        status: 'PENDING_REVIEW',
      });
    }
    
    // Try to queue job, fallback to synchronous processing if Redis unavailable
    const { getKycQueue, isKycQueueAvailable } = await import('../config/queue');
    const kycQueue = getKycQueue();
    
    if (kycQueue && isKycQueueAvailable()) {
      // Async processing with queue
      const job = await kycQueue.add({
        kycSessionId: params.data.id,
        userId: req.user!.id,
        email: userInfoRow.email,
        manualIdentityData
      }, {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000 // 5s, 15s, 45s
        },
        timeout: env.KYC_JOB_TIMEOUT
      });
      
      logger.info('KYC API: queued job for session', { jobId: job.id, sessionId: params.data.id });
      
      // Return 202 Accepted with job info
      res.status(202).json({
        message: 'KYC verification queued for processing',
        kycSessionId: params.data.id,
        jobId: job.id,
        status: 'PROCESSING'
      });
    } else {
      // Fallback to synchronous processing
      logger.warn('KYC API: Redis unavailable, processing session synchronously', { sessionId: params.data.id });
      
      await QKycSessions.updateKycSessionStatus(params.data.id, 'PROCESSING', new Date());
      
      try {
        // Filter out undefined properties for exactOptionalPropertyTypes compliance
        const filteredManualData = manualIdentityData ? Object.fromEntries(
          Object.entries(manualIdentityData).filter(([_, v]) => v !== undefined)
        ) as any : undefined;
        await runKyc(params.data.id, filteredManualData);
        
        const statusResultData: unknown = await QKycSessions.getKycSessionStatus(params.data.id);
        const statusResult: any[] = Array.isArray(statusResultData) ? statusResultData : [];
        
        const finalStatus = statusResult[0]?.status || 'UNKNOWN';
        
        // Send completion email
        try {
          const { shouldSendClientEmail } = await import('../services/featureFlags');
          if (await shouldSendClientEmail(userInfoRow.email)) {
            const { sendKycCompletionEmail } = await import('../services/email');
            await sendKycCompletionEmail({
              email: userInfoRow.email,
              kycSessionId: params.data.id,
              status: finalStatus,
              passed: finalStatus === 'PASSED'
            });
          } else {
            logger.info('KYC API: client email suppressed (default address or toggle off)', { kycSessionId: params.data.id });
          }
        } catch (emailError) {
          logger.error('KYC API: failed to send email', { err: emailError });
        }
        
        // Return completed result
        res.json({
          message: 'KYC verification completed',
          kycSessionId: params.data.id,
          status: finalStatus
        });
      } catch (err: any) {
        logger.error('KYC API: synchronous processing failed', { err, userId: req.user?.id });
        await QKycSessions.updateKycSessionStatusWithNotes(params.data.id, 'FAILED', err.message);
        return res.status(500).json({ error: 'kyc_processing_failed', message: err.message });
      }
    }
    
  } catch (err: any) {
    logger.error('KYC API: error queueing job', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'kyc_queue_failed' });
  }
});

// GET /kyc/sessions/:id/status — polling endpoint for async KYC processing
router.get('/kyc/sessions/:id/status', requireAuth, requireKycSessionOwner(), async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const sessionResult: unknown = await QKycSessions.getKycSessionStatusWithMetadata(params.data.id);
    const session: any[] = Array.isArray(sessionResult) ? sessionResult : [];
    
    if (!session.length || !session[0]) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    
    const result = session[0];
    
    // If completed, include full result
    if (result.status && ['PASSED', 'FAILED', 'PENDING_REVIEW'].includes(result.status)) {
      const fullResult = await getKycResult(params.data.id);
      await audit({
        actorId: String(req.user!.id),
        action: 'kyc.session.status',
        resourceType: 'kyc_session',
        resourceId: String(params.data.id),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, status: result.status },
      });
      return res.json({
        status: result.status,
        processedAt: result.processed_at,
        completed: true,
        result: fullResult
      });
    }
    
    // Still processing
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.session.status',
      resourceType: 'kyc_session',
      resourceId: String(params.data.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, status: result.status },
    });
    return res.json({
      status: result.status,
      completed: false,
      message: result.status === 'PROCESSING' 
        ? 'Verification in progress' 
        : 'Waiting to start'
    });
    
  } catch (err) {
    logger.error('KYC API: error checking status', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'status_check_failed' });
  }
});

router.get('/kyc/sessions/:id/result', requireAuth, requireKycSessionOwner(), async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    const out = await getKycResult(params.data.id);
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.session.result',
      resourceType: 'kyc_session',
      resourceId: String(params.data.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    res.json(out);
  } catch (err) {
    logger.error('KYC result failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'kyc_result_failed' });
  }
});

// POST /kyc/sessions/:id/type — set intended document type for this session
router.post('/kyc/sessions/:id/type', requireAuth, requireKycSessionOwner(), async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  // Only National ID cards are accepted
  const body = z.object({ documentType: z.enum(['ID_CARD']) }).safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request', message: 'Only National ID cards are accepted' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rResult: unknown = await QKycSessions.updateKycSessionDocumentType(params.data.id, 'ID_CARD');
    const r: any[] = Array.isArray(rResult) ? rResult : [];
    // In SQL Server, check if any rows were affected by looking at the result array length
    if (!r || r.length === 0) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    await audit({ actorId: req.user!.id, action: 'kyc.set_document_type', resourceType: 'kyc_session', resourceId: String(params.data.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { documentType: 'ID_CARD' } });
    res.json({ ok: true, documentType: 'ID_CARD' });
  } catch (err) {
    logger.error('Set document type failed', { err, userId: req.user?.id, path: req.path });
    res.status(500).json({ error: 'set_document_type_failed' });
  }
});

export default router;

// POST /kyc/sessions/:id/certificate
router.post('/kyc/sessions/:id/certificate', requireAuth, requireKycSessionOwner(), async (req: Request, res: Response) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const sessResult: unknown = await QKycSessions.getKycSessionForCertificate(params.data.id);
    const sess: any[] = Array.isArray(sessResult) ? sessResult : [];
    if (!sess.length || !sess[0]) return res.status(404).json({ error: 'session_not_found' });
    const sessData = sess[0];
    if (sessData.status !== 'PASSED') return res.status(409).json({ error: 'kyc_not_passed' });

    const docIds: Array<{ role: string; id: number | null }> = [
      { role: 'selfie', id: sessData.selfie_doc_id },
      { role: 'id_front', id: sessData.id_front_doc_id },
      { role: 'id_back', id: sessData.id_back_doc_id },
      { role: 'id_hold', id: sessData.id_hold_doc_id },
    ];
    const files: Record<string, string | undefined> = {};
    for (const d of docIds) {
      if (!d.id) continue;
      const rowsResult: unknown = await QKycDocuments.getKycDocumentFilePath(d.id);
      const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
      if (rows.length && rows[0]) files[d.role] = rows[0].file_path as string;
    }

    const identResult: unknown = await QIdentities.getIdentityBySessionId(params.data.id);
    const ident: any[] = Array.isArray(identResult) ? identResult : [];
    const details = ident.length && ident[0] ? ident[0] : {};

    let documentType: 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS' = 'NATIONAL_ID';
    if (files['passport']) documentType = 'PASSPORT';
    else if (files['id_front'] && !files['id_back']) documentType = 'DRIVERS';

    const out = await generateCertificate({
      kycSessionId: params.data.id,
      documentType,
      selfiePath: files['selfie'] || undefined,
      idFrontPath: files['id_front'] || undefined,
      idBackPath: files['id_back'] || undefined,
      passportPath: files['passport'] || undefined,
      details,
    });

    await audit({ actorId: req.user!.id, action: 'kyc.certificate.generate', resourceType: 'kyc_session', resourceId: String(params.data.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { filePath: out.filePath } });

    return res.status(201).json(out);
  } catch (err) {
    logger.error('Certificate generation failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'certificate_failed' });
  }
});

// GET /kyc/status → checks latest PASSED session within the configured validity window for the current user
router.get('/kyc/status', requireAuth, async (req: Request, res: Response) => {
  const validityDays = await getKycValidityDays();
  const days = Number.isFinite(Number(req.query.days)) ? Number(req.query.days) : validityDays;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get user KYC status from users table
    const uRowsResult: unknown = await QUsers.getUserKycStatus(req.user!.id);
    const uRows: any[] = Array.isArray(uRowsResult) ? uRowsResult : [];
    const u = uRows[0];
    
    if (!u) return res.status(404).json({ error: 'user_not_found' });
    
    const kycStatus = u.kyc_status || 'NONE';
    const kycPassedAt = u.kyc_passed_at;
    const kycValidUntil = u.kyc_valid_until;
    
    // Check if identity exists
    const identityRowsResult: unknown = await QIdentities.getIdentityByUserId(req.user!.id);
    const identityRows: any[] = Array.isArray(identityRowsResult) ? identityRowsResult : [];
    const identity = identityRows[0];
    
    const hasIdentity = !!identity;
    const isExpired = !kycValidUntil || new Date(kycValidUntil) < new Date();
    
    // User is ACTUALLY verified only if:
    // 1. Status is PASSED
    // 2. Identity record exists
    // 3. KYC not expired
    const isActuallyVerified = kycStatus === 'PASSED' && hasIdentity && !isExpired;
    
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.status.view',
      resourceType: 'kyc_status',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, kycStatus, verified: isActuallyVerified },
    });
    return res.json({
      ok: true,
      verified: isActuallyVerified,
      withinWindow: isActuallyVerified,
      passedAt: kycPassedAt,
      validUntil: kycValidUntil,
      hasIdentity: hasIdentity,
      kycStatus: kycStatus,
      maxAgeDays: days
    });
  } catch (err) {
    logger.error('KYC status failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'kyc_status_failed' });
  }
});


// GET /kyc/profile → returns Not Verified or the user's KYC details from users table
router.get('/kyc/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    // KYC status is now stored in users table directly
    const profResult: unknown = await QUsers.getUserKycProfile(req.user!.id);
    const prof: any[] = Array.isArray(profResult) ? profResult : [];
    if (!prof.length || !prof[0] || !prof[0].verified_at || prof[0].kyc_status === 'NONE') {
      return res.json({ verified: false, status: prof[0]?.kyc_status || 'NONE', profile: null });
    }
    const profData = prof[0];
    // Find latest identity for the user's latest session
    const sessResult: unknown = await QKycSessions.getLatestPassedKycSession(req.user!.id);
    const sess: any[] = Array.isArray(sessResult) ? sessResult : [];
    if (!sess.length || !sess[0]) return res.json({ verified: false, status: 'NONE', profile: null });
    const sessData = sess[0];
    const identResult: unknown = await QIdentities.getIdentityFormattedBySessionId(sessData.id);
    const ident: any[] = Array.isArray(identResult) ? identResult : [];
    const p = ident[0] || {};
    await audit({
      actorId: String(req.user!.id),
      action: 'kyc.profile.view',
      resourceType: 'kyc_profile',
      resourceId: String(req.user!.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, sessionId: sessData.id },
    });
    return res.json({
      verified: true,
      status: 'PASSED',
      profile: {
        surname: p.surname || null,
        first_names: p.first_names || null,
        id_type: p.id_type || null,
        id_number: p.id_number || null,
        dob: p.dob || null,
        country: p.country || null,
        gender: p.gender || null,
        verified_at: profData.verified_at,
        latest_kyc_session_id: sessData.id,
        updated_at: profData.updated_at,
      },
    });
  } catch (err) {
    logger.error('KYC profile failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'kyc_profile_failed' });
  }
});


