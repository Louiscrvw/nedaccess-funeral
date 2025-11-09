import { Router, type Router as IRouter } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole, requireKycSessionOwner, requireRole, blockAgents } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';
import { getKycResult, runKyc } from '../services/kyc';
import { generateCertificate } from '../services/certificate';
import crypto from 'crypto';
import { encryptPath, decryptPath } from '../services/paths';
import fs from 'node:fs';
import { env } from '../config/env';

const router: IRouter = Router();

// GET /kyc/documents – list current user's KYC documents (encrypted paths) - User only
router.get('/kyc/documents', requireAuth, blockAgents, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query(
      'SELECT id, doc_key, mime_type, size_bytes, created_at, capture_meta FROM kyc_documents WHERE user_id=@0 ORDER BY created_at DESC',
      [req.user!.id]
    );
    
    // Parse capture_meta for each document
    const documents = rows.map((row: any) => ({
      id: row.id,
      docKey: row.doc_key,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
      capture: row.capture_meta ? JSON.parse(row.capture_meta) : null
    }));
    
    return res.json({ 
      items: documents,
      count: documents.length 
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'kyc_documents_list_failed' });
  }
});

// GET /applications/:id/documents – list documents for an application (encrypted paths)
router.get('/applications/:id/documents', requireAuth, async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = params.data.id;
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    
    // Check regular applications first
    let apps = await AppDataSource.query(
      'SELECT TOP 1 id, user_id FROM applications WHERE id=@0',
      [applicationId]
    );
    
    let isAuthorized = false;
    let isAgentApp = false;
    
    if (apps.length > 0) {
      // Regular application - check ownership
      isAuthorized = (apps[0].user_id === userId) || userRoles.includes('admin') || userRoles.includes('ops');
    } else {
      // Check agent_applications
      apps = await AppDataSource.query(
        'SELECT TOP 1 id, agent_user_id FROM agent_applications WHERE id=@0',
        [applicationId]
      );
      
      if (apps.length > 0) {
        isAgentApp = true;
        // Agent application - check if user is the agent or admin/ops
        isAuthorized = (apps[0].agent_user_id === userId) || userRoles.includes('admin') || userRoles.includes('ops');
      }
    }
    
    if (!apps.length) {
      console.log('[DOCUMENTS] Application not found:', applicationId);
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    if (!isAuthorized) {
      console.log('[DOCUMENTS] User not authorized:', { userId, applicationId, isAgentApp });
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // Fetch documents
    const rows = await AppDataSource.query(
      'SELECT id, doc_key, mime_type, size_bytes, created_at FROM application_documents WHERE application_id=@0 ORDER BY created_at DESC',
      [applicationId]
    );
    
    console.log('[DOCUMENTS] Found documents for application:', { applicationId, isAgentApp, count: rows.length });
    return res.json({ items: rows });
  } catch (err) {
    console.error('[DOCUMENTS] List documents failed:', err);
    return res.status(500).json({ error: 'application_documents_list_failed' });
  }
});

// GET /kyc/documents/:id/content – serve user KYC document content (from blob or legacy file path)
router.get('/kyc/documents/:id/content', requireAuth, async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 id, user_id, file_content, file_path, mime_type FROM kyc_documents WHERE id=@0 ORDER BY id', [params.data.id]);
    if (!rows.length) return res.status(404).json({ error: 'document_not_found' });
    if (String(rows[0].user_id) !== String(req.user!.id)) return res.status(403).json({ error: 'forbidden' });
    
    res.setHeader('Content-Type', rows[0].mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    
    // New approach: Serve from blob if file_content exists
    if (rows[0].file_content) {
      const fileBuffer = Buffer.from(rows[0].file_content);
      res.setHeader('Content-Length', fileBuffer.length.toString());
      return res.send(fileBuffer);
    }
    
    // Legacy approach: Serve from file path
    const fp = rows[0].file_path as string;
    if (!fp) return res.status(404).json({ error: 'file_content_missing' });
    
    // If S3 reference, not implemented for streaming here
    if (fp.startsWith('{')) return res.status(501).json({ error: 'stream_not_supported_for_s3' });
    
    const localPath = decryptPath(fp);
    const stream = fs.createReadStream(localPath);
    stream.on('error', () => res.status(404).json({ error: 'file_missing' }));
    stream.pipe(res);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'kyc_document_stream_failed' });
  }
});

// GET /applications/:appId/documents/:docId/content – serve application document content (from blob or legacy file path)
router.get('/applications/:appId/documents/:docId/content', requireAuth, async (req, res) => {
  const params = z.object({ appId: z.coerce.number().int().positive(), docId: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const applicationId = params.data.appId;
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    
    // Check regular applications first
    let apps = await AppDataSource.query(
      'SELECT TOP 1 id, user_id FROM applications WHERE id=@0',
      [applicationId]
    );
    
    let isAuthorized = false;
    let isAgentApp = false;
    
    if (apps.length > 0) {
      // Regular application - check ownership
      isAuthorized = (apps[0].user_id === userId) || userRoles.includes('admin') || userRoles.includes('ops');
    } else {
      // Check agent_applications
      apps = await AppDataSource.query(
        'SELECT TOP 1 id, agent_user_id FROM agent_applications WHERE id=@0',
        [applicationId]
      );
      
      if (apps.length > 0) {
        isAgentApp = true;
        // Agent application - check if user is the agent or admin/ops
        isAuthorized = (apps[0].agent_user_id === userId) || userRoles.includes('admin') || userRoles.includes('ops');
      }
    }
    
    if (!apps.length) {
      console.log('[DOCUMENT_CONTENT] Application not found:', applicationId);
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    if (!isAuthorized) {
      console.log('[DOCUMENT_CONTENT] User not authorized:', { userId, applicationId, isAgentApp });
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // Fetch document
    const rows = await AppDataSource.query('SELECT id, application_id, file_content, file_path, mime_type FROM application_documents WHERE id=@0 ORDER BY id', [params.data.docId]);
    if (!rows.length) return res.status(404).json({ error: 'document_not_found' });
    if (Number(rows[0].application_id) !== Number(params.data.appId)) return res.status(400).json({ error: 'document_wrong_application' });
    
    res.setHeader('Content-Type', rows[0].mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    
    // New approach: Serve from blob if file_content exists
    if (rows[0].file_content) {
      const fileBuffer = Buffer.from(rows[0].file_content);
      res.setHeader('Content-Length', fileBuffer.length.toString());
      console.log('[DOCUMENT_CONTENT] Serving document from blob:', { applicationId, docId: params.data.docId, isAgentApp });
      return res.send(fileBuffer);
    }
    
    // Legacy approach: Serve from file path
    const fp = rows[0].file_path as string;
    if (!fp) return res.status(404).json({ error: 'file_content_missing' });
    
    if (fp.startsWith('{')) return res.status(501).json({ error: 'stream_not_supported_for_s3' });
    
    const localPath = decryptPath(fp);
    const stream = fs.createReadStream(localPath);
    stream.on('error', () => res.status(404).json({ error: 'file_missing' }));
    console.log('[DOCUMENT_CONTENT] Serving document from file path:', { applicationId, docId: params.data.docId, isAgentApp });
    stream.pipe(res);
  } catch (err) {
    console.error('[DOCUMENT_CONTENT] Serve document failed:', err);
    return res.status(500).json({ error: 'application_document_stream_failed' });
  }
});

// Allow authenticated users for KYC flows (10 requests per minute)
const runLimiter = rateLimit({ windowMs: 60_000, max: 10 });

const nowUtc = () => new Date();
const addMinutes = (d: Date, mins: number) => new Date(d.getTime() + mins * 60_000);
// POST /kyc/documents — user-scoped document registration
router.post('/kyc/documents', requireAuth, idempotency(), async (req, res) => {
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
      const tempDoc = await AppDataSource.query(
        'SELECT TOP 1 id, user_id, file_content, mime_type, size_bytes FROM temporary_uploads WHERE id=@0 AND user_id=@1',
        [tempId, req.user!.id]
      );
      
      if (!tempDoc.length || !tempDoc[0].file_content) {
        return res.status(404).json({ error: 'temp_upload_not_found' });
      }
      
      // Create a new kyc_documents record with the file content from temp upload
      const ins = await AppDataSource.query(
        `INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes, capture_meta)
         OUTPUT INSERTED.id VALUES (@0, @1, @2, @3, @4, @5, @6)`,
        [req.user!.id, docKey, '', tempDoc[0].file_content, tempDoc[0].mime_type, tempDoc[0].size_bytes, JSON.stringify(capture || null)]
      );
      
      kycDocumentId = Number(ins[0]?.id);
      
      // Delete the temporary upload record (cleanup)
      await AppDataSource.query('DELETE FROM temporary_uploads WHERE id=@0', [tempId]);
    } 
    // Legacy approach: filePath or S3 (no file_content, store path)
    else {
      const storedPath = filePath ? encryptPath(filePath) : JSON.stringify({ kind: 's3', bucket: s3.bucket, key: s3.key });
      const ins = await AppDataSource.query(
        `INSERT INTO kyc_documents (user_id, doc_key, file_path, mime_type, size_bytes, capture_meta)
         OUTPUT INSERTED.id VALUES (@0, @1, @2, @3, @4, @5)`,
        [req.user!.id, docKey, storedPath, mimeType || 'application/octet-stream', sizeBytes || 0, JSON.stringify(capture || null)]
      );
      kycDocumentId = Number(ins[0]?.id);
    }
    
    await audit({ actorId: req.user!.id, action: 'kyc.document.register', resourceType: 'user', resourceId: String(req.user!.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { docKey, mimeType, sizeBytes } });
    return res.status(201).json({ ok: true, kycDocumentId });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'kyc_document_register_failed' });
  }
});

router.post('/kyc/sessions', requireAuth, idempotency(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const sessionUserId: string = String(req.user!.id);

    // Check for existing incomplete KYC sessions and cancel them (force fresh start)
    const existingSessions = await AppDataSource.query(`
      SELECT id, session_id, status, created_at
      FROM kyc_sessions 
      WHERE user_id = @0 
        AND status IN ('CREATED', 'PENDING', 'PROCESSING')
      ORDER BY created_at DESC
    `, [sessionUserId]);

    if (existingSessions.length > 0) {
      console.log(`🧹 Cleaning up ${existingSessions.length} incomplete KYC session(s) for user ${sessionUserId}`);
      
      // First, cancel ALL old sessions
      for (const oldSession of existingSessions) {
        await AppDataSource.query(
          `UPDATE kyc_sessions SET status = 'CANCELLED', updated_at = GETUTCDATE() WHERE id = @0`,
          [oldSession.id]
        );
        console.log(`   ✅ Cancelled session ${oldSession.id}`);
      }
      
      // Then delete ALL kyc_documents for this user (clean slate)
      const deletedDocs = await AppDataSource.query(
        `DELETE FROM kyc_documents WHERE user_id = @0`,
        [sessionUserId]
      );
      console.log(`   🧹 Deleted ${deletedDocs.rowsAffected || 0} old KYC document(s) for clean restart`);
      
      await audit({ 
        actorId: req.user!.id, 
        action: 'kyc.cleanup_old_sessions', 
        resourceType: 'user', 
        resourceId: String(sessionUserId), 
        applicationId: null, 
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, 
        meta: { 
          cancelledSessions: existingSessions.length,
          sessionIds: existingSessions.map((s: any) => s.id)
        } 
      });
    }

    // No active session found, create a new one
    const sessionId = `kyc-${crypto.randomUUID()}`;
    const expiresAt = addMinutes(nowUtc(), 30);
    let resIns: any;
    try {
      resIns = await AppDataSource.query(
        `INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at, document_type) OUTPUT INSERTED.id VALUES (@0, @1, 'KYC', 'CREATED', @2, 'ID_CARD')`,
        [sessionUserId, sessionId, expiresAt]
      );
    } catch {
      resIns = await AppDataSource.query(
        `INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at, document_type) OUTPUT INSERTED.id VALUES (@0, @1, 'LIVENESS', 'CREATED', @2, 'ID_CARD')`,
        [sessionUserId, sessionId, expiresAt]
      );
    }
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
    console.error(err);
    res.status(500).json({ error: 'kyc_create_failed' });
  }
});

async function ensureSessionActive(sessionId: number) {
  const sess = await AppDataSource.query('SELECT TOP 1 id, expires_at, status FROM kyc_sessions WHERE id=@0 ORDER BY id', [sessionId]);
  if (!sess.length) return { ok: false, code: 'session_not_found' as const };
  const s = sess[0];
  if (s.status === 'FAILED') return { ok: false, code: 'expired' as const };
  if (s.expires_at && new Date(s.expires_at).getTime() < Date.now()) {
    await AppDataSource.query(`UPDATE kyc_sessions SET status='FAILED' WHERE id=@0`, [sessionId]);
    return { ok: false, code: 'expired' as const };
  }
  return { ok: true } as const;
}

// Clean up expired sessions
async function cleanupExpiredSessions() {
  try {
    const result = await AppDataSource.query(`
      UPDATE kyc_sessions 
      SET status = 'FAILED' 
      WHERE status IN ('CREATED', 'PENDING', 'PROCESSING') 
        AND expires_at IS NOT NULL 
        AND expires_at <= GETUTCDATE()
    `);
    console.log(`🧹 Cleaned up expired KYC sessions`);
  } catch (error) {
    console.error('Error cleaning up expired sessions:', error);
  }
}

// GET /kyc/sessions/current - Get current active session for user
router.get('/kyc/sessions/current', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Clean up expired sessions first
    await cleanupExpiredSessions();
    
    const sessionUserId: string = String(req.user!.id);
    
    const activeSession = await AppDataSource.query(`
      SELECT TOP 1 id, session_id, status, expires_at, document_type, created_at, updated_at,
             selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id
      FROM kyc_sessions 
      WHERE user_id = @0 
        AND status IN ('CREATED', 'PENDING', 'PROCESSING')
        AND (expires_at IS NULL OR expires_at > GETUTCDATE())
      ORDER BY created_at DESC
    `, [sessionUserId]);

    if (activeSession.length === 0) {
      return res.status(404).json({ error: 'no_active_session' });
    }

    const session = activeSession[0];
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
    console.error(err);
    res.status(500).json({ error: 'get_current_session_failed' });
  }
});

// POST /kyc/sessions/cleanup - Clean up expired sessions (admin only)
router.post('/kyc/sessions/cleanup', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    await cleanupExpiredSessions();
    
    // Get count of failed sessions
    const failedCount = await AppDataSource.query(`
      SELECT COUNT(*) as count FROM kyc_sessions WHERE status = 'FAILED'
    `);
    
    res.json({ 
      ok: true, 
      failedSessionsCount: failedCount[0]?.count || 0,
      message: 'Expired sessions cleaned up successfully'
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'cleanup_failed' });
  }
});

router.post('/kyc/sessions/:id/attach', requireAuth, requireKycSessionOwner(), idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const bodyParsed = z.object({ role: z.enum(['selfie', 'id_front', 'id_back', 'id_hold', 'passport', 'drivers_front']), kycDocumentId: z.coerce.number().int().positive() }).safeParse(req.body);
  if (!params.success || !bodyParsed.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    const sess = await AppDataSource.query('SELECT TOP 1 id, user_id FROM kyc_sessions WHERE id=@0 ORDER BY id', [params.data.id]);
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
    const doc = await AppDataSource.query('SELECT TOP 1 id, user_id FROM kyc_documents WHERE id=@0 ORDER BY id', [kycDocId]);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    if (String(doc[0].user_id) !== String(sess[0].user_id)) return res.status(400).json({ error: 'document_wrong_user' });
    
    // Use whitelisted column name - safe from SQL injection
    await AppDataSource.query(`UPDATE kyc_sessions SET ${col}=@0 WHERE id=@1`, [kycDocId, params.data.id]);
    await audit({ actorId: req.user!.id, action: 'kyc.attach', resourceType: 'user', resourceId: String(sess[0].user_id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { role: bodyParsed.data.role } });
    res.json({ ok: true, role: bodyParsed.data.role });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'kyc_attach_failed' });
  }
});

router.post('/kyc/sessions/:id/run', requireAuth, requireKycSessionOwner(), runLimiter, async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    
    // Determine required documents based on intended document_type (front/back/passport + selfies)
    const sessRow = await AppDataSource.query('SELECT TOP 1 document_type, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id, user_id FROM kyc_sessions WHERE id=@0 ORDER BY id', [params.data.id]);
    const docType = (sessRow[0]?.document_type || 'ID_CARD') as 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT';
    const missing: string[] = [];
    if (!sessRow[0]?.selfie_doc_id) missing.push('selfie');
    if (docType === 'ID_CARD') {
      if (!sessRow[0]?.id_front_doc_id) missing.push('id_front');
      if (!sessRow[0]?.id_back_doc_id) missing.push('id_back');
      if (!sessRow[0]?.id_hold_doc_id) missing.push('id_hold');
    } else if (docType === 'DRIVER_LICENCE') {
      if (!sessRow[0]?.id_front_doc_id) missing.push('drivers_front');
      if (!sessRow[0]?.id_hold_doc_id) missing.push('id_hold');
    } else if (docType === 'PASSPORT') {
      if (!sessRow[0]?.id_front_doc_id) missing.push('passport');
      if (!sessRow[0]?.id_hold_doc_id) missing.push('id_hold');
    }
    if (missing.length) return res.status(400).json({ error: 'required_documents_missing', missing });
    
    // Attempt limits (per user per 24h)
    const attempts = await AppDataSource.query(
      `SELECT COUNT(1) AS cnt FROM kyc_sessions WHERE user_id=@0 AND created_at >= DATEADD(DAY, -1, GETUTCDATE())`,
      [req.user!.id]
    );
    const cnt = Number(attempts?.[0]?.cnt || 0);
    if (cnt >= env.KYC_MAX_ATTEMPTS_PER_DAY) return res.status(429).json({ error: 'attempt_limit_reached', limit: env.KYC_MAX_ATTEMPTS_PER_DAY });

    // Get user email for notifications
    const userInfo = await AppDataSource.query(
      'SELECT TOP 1 email FROM users WHERE id=@0',
      [req.user!.id]
    );
    
    if (!userInfo.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    
    // Try to queue job, fallback to synchronous processing if Redis unavailable
    const { getKycQueue, isKycQueueAvailable } = await import('../config/queue');
    const kycQueue = getKycQueue();
    
    if (kycQueue && isKycQueueAvailable()) {
      // Async processing with queue
      const job = await kycQueue.add({
        kycSessionId: params.data.id,
        userId: req.user!.id,
        email: userInfo[0].email
      }, {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000 // 5s, 15s, 45s
        },
        timeout: env.KYC_JOB_TIMEOUT
      });
      
      console.log(`[KYC API] Queued job ${job.id} for session ${params.data.id}`);
      
      // Return 202 Accepted with job info
      res.status(202).json({
        message: 'KYC verification queued for processing',
        kycSessionId: params.data.id,
        jobId: job.id,
        status: 'PROCESSING'
      });
    } else {
      // Fallback to synchronous processing
      console.warn(`[KYC API] Redis unavailable, processing session ${params.data.id} synchronously`);
      
      await AppDataSource.query(
        'UPDATE kyc_sessions SET status=@0, processed_at=@1 WHERE id=@2',
        ['PROCESSING', new Date(), params.data.id]
      );
      
      try {
        await runKyc(params.data.id);
        
        const statusResult = await AppDataSource.query(
          'SELECT TOP 1 status FROM kyc_sessions WHERE id=@0',
          [params.data.id]
        );
        
        const finalStatus = statusResult[0]?.status || 'UNKNOWN';
        
        // Send completion email
        try {
          const { sendKycCompletionEmail } = await import('../services/email');
          await sendKycCompletionEmail({
            email: userInfo[0].email,
            kycSessionId: params.data.id,
            status: finalStatus,
            passed: finalStatus === 'PASSED'
          });
        } catch (emailError) {
          console.error(`[KYC API] Failed to send email:`, emailError);
        }
        
        // Return completed result
        res.json({
          message: 'KYC verification completed',
          kycSessionId: params.data.id,
          status: finalStatus
        });
      } catch (err: any) {
        console.error(`[KYC API] Synchronous processing failed:`, err);
        await AppDataSource.query(
          'UPDATE kyc_sessions SET status=@0, notes=@1 WHERE id=@2',
          ['FAILED', err.message, params.data.id]
        );
        return res.status(500).json({ error: 'kyc_processing_failed', message: err.message });
      }
    }
    
  } catch (err: any) {
    console.error('[KYC API] Error queueing job:', err);
    res.status(500).json({ error: 'kyc_queue_failed' });
  }
});

// GET /kyc/sessions/:id/status — polling endpoint for async KYC processing
router.get('/kyc/sessions/:id/status', requireAuth, requireKycSessionOwner(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const session = await AppDataSource.query(
      `SELECT status, processed_at, notes, created_at 
       FROM kyc_sessions WHERE id=@0`,
      [params.data.id]
    );
    
    if (!session.length) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    
    const result = session[0];
    
    // If completed, include full result
    if (['PASSED', 'FAILED', 'PENDING_REVIEW'].includes(result.status)) {
      const fullResult = await getKycResult(params.data.id);
      return res.json({
        status: result.status,
        processedAt: result.processed_at,
        completed: true,
        result: fullResult
      });
    }
    
    // Still processing
    return res.json({
      status: result.status,
      completed: false,
      message: result.status === 'PROCESSING' 
        ? 'Verification in progress' 
        : 'Waiting to start'
    });
    
  } catch (err) {
    console.error('[KYC API] Error checking status:', err);
    res.status(500).json({ error: 'status_check_failed' });
  }
});

router.get('/kyc/sessions/:id/result', requireAuth, requireKycSessionOwner(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const active = await ensureSessionActive(params.data.id);
    if (!active.ok) return res.status(409).json({ error: active.code });
    const out = await getKycResult(params.data.id);
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'kyc_result_failed' });
  }
});

// POST /kyc/sessions/:id/type — set intended document type for this session
router.post('/kyc/sessions/:id/type', requireAuth, requireKycSessionOwner(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ documentType: z.enum(['ID_CARD','DRIVER_LICENCE','PASSPORT']) }).safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const r = await AppDataSource.query('UPDATE kyc_sessions SET document_type=@0 OUTPUT INSERTED.id WHERE id=@1', [body.data.documentType, params.data.id]);
    // In SQL Server, check if any rows were affected by looking at the result array length
    if (!r || !Array.isArray(r) || r.length === 0) {
      return res.status(404).json({ error: 'session_not_found' });
    }
    await audit({ actorId: req.user!.id, action: 'kyc.set_document_type', resourceType: 'kyc_session', resourceId: String(params.data.id), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { documentType: body.data.documentType } });
    res.json({ ok: true, documentType: body.data.documentType });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'set_document_type_failed' });
  }
});

export default router;

// POST /kyc/sessions/:id/certificate
router.post('/kyc/sessions/:id/certificate', requireAuth, requireKycSessionOwner(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const sess = await AppDataSource.query('SELECT TOP 1 id, user_id, status, selfie_doc_id, id_front_doc_id, id_back_doc_id FROM kyc_sessions WHERE id=@0 ORDER BY id', [params.data.id]);
    if (!sess.length) return res.status(404).json({ error: 'session_not_found' });
    if (sess[0].status !== 'PASSED') return res.status(409).json({ error: 'kyc_not_passed' });

    const docIds: Array<{ role: string; id: number | null }> = [
      { role: 'selfie', id: sess[0].selfie_doc_id },
      { role: 'id_front', id: sess[0].id_front_doc_id },
      { role: 'id_back', id: sess[0].id_back_doc_id },
      { role: 'id_hold', id: sess[0].id_hold_doc_id },
    ];
    const files: Record<string, string | undefined> = {};
    for (const d of docIds) {
      if (!d.id) continue;
      const rows = await AppDataSource.query('SELECT TOP 1 file_path FROM kyc_documents WHERE id=@0 ORDER BY id', [d.id]);
      if (rows.length) files[d.role] = rows[0].file_path as string;
    }

    const ident = await AppDataSource.query('SELECT * FROM identities WHERE kyc_session_id=@0 ORDER BY id DESC', [params.data.id]);
    const details = ident.length ? ident[0] : {};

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
    console.error(err);
    return res.status(500).json({ error: 'certificate_failed' });
  }
});

// GET /kyc/status?days=90 → checks latest PASSED session in last N days for the current user
router.get('/kyc/status', requireAuth, async (req, res) => {
  const days = Number.isFinite(Number(req.query.days)) ? Number(req.query.days) : 90;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query(
      `SELECT TOP 1 ks.updated_at
       FROM kyc_sessions ks
       WHERE ks.user_id = @0 AND ks.status='PASSED'
       ORDER BY ks.updated_at DESC`,
      [req.user!.id]
    );
    if (!rows.length) return res.json({ verified: false, lastPassedAt: null, maxAgeDays: days });
    const updatedAtIso = new Date(rows[0].updated_at).toISOString();
    const ageMs = Date.now() - Date.parse(rows[0].updated_at);
    const within = ageMs <= days * 24 * 60 * 60 * 1000;
    return res.json({ verified: within, lastPassedAt: updatedAtIso, maxAgeDays: days });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_status_failed' });
  }
});


// GET /kyc/profile → returns Not Verified or the user's KYC details from users table
router.get('/kyc/profile', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    // KYC status is now stored in users table directly
    const prof = await AppDataSource.query(
      `SELECT kyc_status, kyc_passed_at as verified_at, kyc_valid_until as expires_at, updated_at FROM users WHERE id=@0`,
      [req.user!.id]
    );
    if (!prof.length || !prof[0].verified_at || prof[0].kyc_status === 'NONE') {
      return res.json({ verified: false, status: prof[0]?.kyc_status || 'NONE', profile: null });
    }
    // Find latest identity for the user's latest session
    const sess = await AppDataSource.query(
      `SELECT TOP 1 id FROM kyc_sessions WHERE user_id=@0 AND status='PASSED' ORDER BY updated_at DESC`,
      [req.user!.id]
    );
    if (!sess.length) return res.json({ verified: false, status: 'NONE', profile: null });
    const ident = await AppDataSource.query(
      `SELECT TOP 1 last_name AS surname, first_name AS first_names, id_type, id_number, date_of_birth AS dob, nationality AS country, sex AS gender FROM identities WHERE kyc_session_id=@0`,
      [sess[0].id]
    );
    const p = ident[0] || {};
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
        verified_at: prof[0].verified_at,
        latest_kyc_session_id: sess[0].id,
        updated_at: prof[0].updated_at,
      },
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_profile_failed' });
  }
});


