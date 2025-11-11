import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { config } from '../config/config';
import { sealSecret, openSecret } from '../services/secrets';
import { z } from 'zod';
import crypto from 'node:crypto';
import { updateReviewDecision, getPendingReviews, getUnresolvedHighRiskEvents } from '../services/reviewsAndRisk';
import { sendKycPassed } from '../services/email';
import { unlockAccount } from '../services/accountSecurity';
import { cleanupUnverifiedUsers, getUnverifiedUserStats } from '../services/unverifiedUserCleanup';
import { fetchAllApplicationsForExport, applicationsToCSV, getExtensionFromMimeType } from '../services/csvExport';
import { audit } from '../services/audit';
import apiKeysRouter from './admin.apiKeys';

const router = Router();

// Mount API Keys management routes
router.use('/', apiKeysRouter);
// POST /admin/kyc/reviews/:sessionId { action, reason?, notes? }
router.post('/kyc/reviews/:sessionId', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const sessionId = Number(req.params.sessionId);
  const body = z.object({ action: z.enum(['APPROVE','REJECT']), reason: z.string().optional(), notes: z.string().optional() }).safeParse(req.body);
  if (!Number.isFinite(sessionId) || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get session and user info
    const sessRows = await AppDataSource.query(
      'SELECT TOP 1 id, user_id FROM kyc_sessions WHERE id=@0',
      [sessionId]
    );
    if (!sessRows.length) return res.status(404).json({ error: 'session_not_found' });
    const session = sessRows[0];
    const userId = session.user_id;
    
    // Update review decision
    const reviewParams: any = {
      kycSessionId: sessionId,
      status: body.data.action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
      reviewerId: String((req as any).user?.id || '')
    };
    if (body.data.reason) reviewParams.reason = body.data.reason;
    if (body.data.notes) reviewParams.notes = body.data.notes;
    await updateReviewDecision(reviewParams);
    
    // Update KYC session status based on review decision
    const newStatus = body.data.action === 'APPROVE' ? 'PASSED' : 'FAILED';
    await AppDataSource.query(
      `UPDATE kyc_sessions SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
      [sessionId, newStatus]
    );
    
    // Update user KYC status
    if (body.data.action === 'APPROVE' && userId) {
      const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
      await AppDataSource.query(
        `UPDATE users 
         SET kyc_status='PASSED', kyc_passed_at=GETUTCDATE(), kyc_valid_until=@1, last_kyc_session_id=@2 
         WHERE id=@0`,
        [userId, validUntil, sessionId]
      );
      
      // Update users table with KYC verification dates (use existing columns)
      await AppDataSource.query(
        `UPDATE users SET kyc_passed_at=GETUTCDATE(), kyc_valid_until=@1 WHERE id=@0`,
        [userId, validUntil]
      );
    } else if (body.data.action === 'REJECT' && userId) {
      await AppDataSource.query(
        `UPDATE users SET kyc_status='FAILED', last_kyc_session_id=@1 WHERE id=@0`,
        [userId, sessionId]
      );
    }
    
    // Send email notification (async, don't wait)
    if (userId && body.data.action === 'APPROVE') {
      // Get user email
      const userRows = await AppDataSource.query('SELECT TOP 1 email FROM users WHERE id=@0', [userId]);
      if (userRows.length) {
        const emailParams: any = {
          email: userRows[0].email,
          kycSessionId: sessionId
        };
        if (env.FRONTEND_ORIGIN) emailParams.frontendUrl = env.FRONTEND_ORIGIN;
        sendKycPassed(emailParams).catch(err => {
          console.error('Failed to send KYC passed email:', err);
        });
      }
    }
    
    return res.status(200).json({ ok: true, status: newStatus });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'review_update_failed' });
  }
});

// GET /admin/kyc/reviews?status=PENDING
router.get('/kyc/reviews', requireAuth, requireRole('admin'), async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING';
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query(
      `SELECT kr.*, ks.user_id
       FROM kyc_reviews kr
       LEFT JOIN kyc_sessions ks ON ks.id = kr.kyc_session_id
       WHERE kr.status = @0
       ORDER BY kr.updated_at DESC
       OFFSET 0 ROWS FETCH NEXT 200 ROWS ONLY`,
      [status]
    );
    return res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'reviews_list_failed' });
  }
});

// POST /admin/risk/events { kycSessionId, eventType, riskLevel, riskScore?, description, source, metadata? }
router.post('/risk/events', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const body = z.object({ 
    kycSessionId: z.coerce.number().int().positive(), 
    eventType: z.string().min(1), 
    riskLevel: z.enum(['LOW','MEDIUM','HIGH','CRITICAL']).default('LOW'), 
    riskScore: z.number().min(0).max(100).optional(),
    description: z.string().min(1),
    source: z.string().min(1).default('admin'),
    metadata: z.record(z.string(), z.unknown()).optional() 
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const result = await AppDataSource.query(
      `INSERT INTO risk_events (kyc_session_id, event_type, risk_level, risk_score, description, source, metadata)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5, @6)`,
      [
        body.data.kycSessionId, 
        body.data.eventType, 
        body.data.riskLevel, 
        body.data.riskScore || null,
        body.data.description,
        body.data.source,
        body.data.metadata ? JSON.stringify(body.data.metadata) : null
      ]
    );
    return res.status(201).json({ ok: true, riskEventId: Number(result[0].id) });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'risk_event_failed' });
  }
});


// POST /admin/forms/:product/activate { version }
router.post('/forms/:product/activate', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const productKey = String(req.params.product || '').trim();
  const version = Number((req.body?.version ?? '').toString());
  if (!productKey || !Number.isFinite(version)) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const productId = Number(prod[0].id);
    const form = await AppDataSource.query('SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1', [productId, version]);
    if (!form.length) return res.status(404).json({ error: 'form_version_not_found' });
    await AppDataSource.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0', [productId]);
    await AppDataSource.query('UPDATE form_definitions SET is_active=1 WHERE id=@0', [form[0].id]);
    return res.status(204).send();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'activate_failed' });
  }
});

// POST /admin/lookups/:category { value,label,sortOrder?,isActive? }
router.post('/lookups/:category', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const category = String(req.params.category || '').trim();
  const { value, label } = req.body || {};
  const sortOrder = Number.isFinite(Number(req.body?.sortOrder)) ? Number(req.body.sortOrder) : 0;
  const isActive = req.body?.isActive === undefined ? 1 : (req.body.isActive ? 1 : 0);
  if (!category || !value || !label) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const exists = await AppDataSource.query('SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1', [category, value]);
    if (exists.length) {
      await AppDataSource.query('UPDATE dropdown_values SET label=@1, sort_order=@2, is_active=@3 WHERE id=@0', [exists[0].id, label, sortOrder, isActive]);
    } else {
      await AppDataSource.query('INSERT INTO dropdown_values (category, value, label, sort_order, is_active) VALUES (@0, @1, @2, @3, @4)', [category, value, label, sortOrder, isActive]);
    }
    return res.status(204).send();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'lookup_upsert_failed' });
  }
});

// GET /admin/config → selected runtime flags
router.get('/config', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({
    FACE_MATCH_THRESHOLD: env.FACE_MATCH_THRESHOLD,
    KYC_MAX_SYNC_PAGES: env.KYC_MAX_SYNC_PAGES,
    LIVENESS_MODE: env.LIVENESS_MODE,
    STORAGE_KIND: 'local',
  });
});

// POST /admin/users/:email/unlock - Manually unlock a locked user account
router.post('/users/:email/unlock', requireAuth, requireRole('admin', 'ops'), idempotency(), async (req, res) => {
  try {
    const email = req.params.email;
    const adminUserId = String(req.user!.id);
    
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'invalid_email' });
    }
    
    const success = await unlockAccount(email, adminUserId);
    
    if (!success) {
      return res.status(500).json({ error: 'unlock_failed' });
    }
    
    return res.json({ 
      ok: true, 
      message: `Account for ${email} has been unlocked`,
      unlockedBy: adminUserId 
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'unlock_account_failed' });
  }
});

// PUT /admin/users/:userId/agent-number - Assign or update agent number
router.put('/users/:userId/agent-number', requireAuth, requireRole('admin', 'ops'), idempotency(), async (req, res) => {
  try {
    const userId = req.params.userId;
    const body = z.object({
      agentNumber: z.string().min(1).max(50).regex(/^[a-zA-Z0-9]+$/, 'Agent number must be alphanumeric')
    }).safeParse(req.body);

    if (!body.success) {
      return res.status(400).json({ 
        error: 'invalid_request', 
        details: body.error.format() 
      });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if user exists
    const userRows = await AppDataSource.query(
      'SELECT TOP 1 id, email, roles, agent_number FROM users WHERE id=@0',
      [userId]
    );

    if (!userRows.length) {
      return res.status(404).json({ error: 'user_not_found' });
    }

    const user = userRows[0];
    const { agentNumber } = body.data;

    // Check if agent number is already assigned to another user
    const duplicateCheck = await AppDataSource.query(
      'SELECT TOP 1 id, email FROM users WHERE agent_number=@0 AND id<>@1',
      [agentNumber, userId]
    );

    if (duplicateCheck.length) {
      return res.status(409).json({ 
        error: 'agent_number_already_exists',
        message: `Agent number ${agentNumber} is already assigned to user ${duplicateCheck[0].email}`,
        existingUserId: duplicateCheck[0].id,
        existingUserEmail: duplicateCheck[0].email
      });
    }

    // Update agent number
    await AppDataSource.query(
      'UPDATE users SET agent_number=@1, updated_at=GETUTCDATE() WHERE id=@0',
      [userId, agentNumber]
    );

    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'user.agent_number_assigned',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        agentNumber, 
        previousAgentNumber: user.agent_number || null,
        userEmail: user.email 
      }
    });

    return res.json({
      success: true,
      userId,
      agentNumber,
      previousAgentNumber: user.agent_number || null,
      message: `Agent number ${agentNumber} assigned successfully`
    });
  } catch (err) {
    console.error('[ADMIN] Assign agent number failed:', err);
    return res.status(500).json({ error: 'assign_agent_number_failed' });
  }
});

// POST /admin/applications/:id/cancel { reason, notes? }
router.post('/applications/:id/cancel', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ 
    reason: z.string().min(5).max(500),
    notes: z.string().max(1000).optional()
  }).safeParse(req.body);
  
  if (!params.success || !body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error?.flatten() });
  }
  
  const applicationId = params.data.id;
  const { reason, notes } = body.data;
  
  try {
    const { lookupApplication, getApplicationTableName } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, status, user_id');
    
    if (!result) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = result.app;
    const tableName = result.isAgentApplication ? 'agent_applications' : 'applications';
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Prevent cancelling already completed/approved applications
    if (['APPROVED', 'COMPLETED', 'ACCEPTED'].includes(app.status)) {
      return res.status(409).json({ 
        error: 'cannot_cancel_approved_application',
        message: 'Cannot cancel an application that has been approved or completed',
        currentStatus: app.status
      });
    }
    
    // Update status to CANCELLED
    await AppDataSource.query(
      `UPDATE ${tableName} SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
      [applicationId, 'CANCELLED']
    );
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    const exists = await AppDataSource.query(
      'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
      [applicationId, 'app.status']
    );
    
    if (exists && exists.length) {
      await AppDataSource.query(
        'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
        [applicationId, 'app.status', statusValue]
      );
    } else {
      await AppDataSource.query(
        'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
        [applicationId, 'app.status', statusValue]
      );
    }
    
    // Store cancellation reason
    const reasonValue = JSON.stringify({ 
      reason, 
      notes, 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: req.user!.id,
      cancelled_by_role: 'admin',
      old_status: app.status
    });
    const reasonExists = await AppDataSource.query(
      'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
      [applicationId, 'app.cancellation']
    );
    
    if (reasonExists && reasonExists.length) {
      await AppDataSource.query(
        'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
        [applicationId, 'app.cancellation', reasonValue]
      );
    } else {
      await AppDataSource.query(
        'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
        [applicationId, 'app.cancellation', reasonValue]
      );
    }
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'application.cancel',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { reason, notes, oldStatus: app.status }
    });
    
    return res.json({ 
      success: true, 
      applicationId, 
      status: 'CANCELLED',
      reason,
      oldStatus: app.status,
      message: 'Application cancelled successfully'
    });
  } catch (err) {
    console.error('[ADMIN] Cancel application failed:', err);
    return res.status(500).json({ error: 'cancel_failed' });
  }
});

// ============================================================================
// Signature Template Management
// ============================================================================

// GET /admin/signature-templates/:productKey - List templates for product
router.get('/signature-templates/:productKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { productKey } = req.params;
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const templates = await AppDataSource.query(
      'SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active, created_at, updated_at FROM signature_templates WHERE product_key=@0 ORDER BY created_at DESC',
      [productKey]
    );
    
    res.json({ templates });
  } catch (err) {
    console.error('[ADMIN] List signature templates failed:', err);
    res.status(500).json({ error: 'list_templates_failed' });
  }
});

// GET /admin/signature-templates/:productKey/:templateKey - Get single template
router.get('/signature-templates/:productKey/:templateKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { productKey, templateKey } = req.params;
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const templates = await AppDataSource.query(
      'SELECT TOP 1 id, product_key, template_key, doc_key, template_html, required_fields, is_active, created_at, updated_at FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      [productKey, templateKey]
    );
    
    if (templates.length === 0) {
      return res.status(404).json({ error: 'template_not_found' });
    }
    
    res.json({ template: templates[0] });
  } catch (err) {
    console.error('[ADMIN] Get signature template failed:', err);
    res.status(500).json({ error: 'get_template_failed' });
  }
});

// POST /admin/signature-templates - Create/Update template (upsert)
router.post('/signature-templates', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { productKey, templateKey, docKey, templateHtml, requiredFields, isActive } = req.body;
    
    // Validate required fields
    if (!productKey || !templateKey || !docKey || !templateHtml) {
      return res.status(400).json({ error: 'missing_required_fields' });
    }
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Check if template exists
    const existing = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      [productKey, templateKey]
    );
    
    const requiredFieldsJson = requiredFields ? JSON.stringify(requiredFields) : null;
    const activeFlag = isActive !== undefined ? isActive : true;
    
    if (existing.length > 0) {
      // Update
      await AppDataSource.query(
        'UPDATE signature_templates SET doc_key=@0, template_html=@1, required_fields=@2, is_active=@3, updated_at=GETUTCDATE() WHERE product_key=@4 AND template_key=@5',
        [docKey, templateHtml, requiredFieldsJson, activeFlag, productKey, templateKey]
      );
      
      res.json({ message: 'template_updated', productKey, templateKey });
    } else {
      // Insert
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [productKey, templateKey, docKey, templateHtml, requiredFieldsJson, activeFlag]
      );
      
      res.json({ message: 'template_created', productKey, templateKey });
    }
  } catch (err) {
    console.error('[ADMIN] Upsert signature template failed:', err);
    res.status(500).json({ error: 'upsert_template_failed' });
  }
});

// DELETE /admin/signature-templates/:productKey/:templateKey - Delete template
router.delete('/signature-templates/:productKey/:templateKey', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { productKey, templateKey } = req.params;
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const result = await AppDataSource.query(
      'DELETE FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      [productKey, templateKey]
    );
    
    res.json({ message: 'template_deleted', productKey, templateKey });
  } catch (err) {
    console.error('[ADMIN] Delete signature template failed:', err);
    res.status(500).json({ error: 'delete_template_failed' });
  }
});

// POST /admin/signature-templates/preview - Test template rendering
router.post('/signature-templates/preview', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const { templateHtml, testData } = req.body;
    
    if (!templateHtml) {
      return res.status(400).json({ error: 'missing_template_html' });
    }
    
    const Mustache = require('mustache');
    const data = testData || {
      application: { id: 123, productName: 'Test Product', submittedAt: '2025-01-15 12:00', status: 'SUBMITTED' },
      applicant: { main_insured_first_name: 'John', main_insured_surname: 'Doe', main_insured_id_passport: '12345678' },
      signatures: { declaration_signature: '<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" style="max-width: 400px;" />' },
      termsAndConditions: '<p>Terms and conditions text here...</p>',
      generatedAt: '2025-01-15 12:00',
      certificateId: 'SIG-123-test-1234567890'
    };
    
    const html = Mustache.render(templateHtml, data);
    
    res.json({ html, message: 'preview_generated' });
  } catch (err) {
    console.error('[ADMIN] Preview signature template failed:', err);
    res.status(500).json({ error: 'preview_failed', details: err instanceof Error ? err.message : 'Unknown error' });
  }
});

export default router;



// POST /admin/applications/:id/status { status }
router.post('/applications/:id/status', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ status: z.enum(['UNDER_REVIEW','APPROVED','REJECTED','OFFERED','CANCELLED']) }).safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(params.data.id, 'id, product_id');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const appRows = [result.app];
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Try workflow transition first
    try {
      const prod = await AppDataSource.query('SELECT TOP 1 key_slug FROM products WHERE id=@0', [appRows[0].product_id]);
      if (prod.length) {
        const { transitionWorkflow } = await import('../services/workflow');
        await transitionWorkflow({
          productKey: String(prod[0].key_slug),
          applicationId: params.data.id,
          actorId: req.user!.id,
          actorRoles: req.user!.roles || [],
          to: body.data.status,
        });
        // Mirror status into answers for visibility
        const exists = await AppDataSource.query('SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1', [params.data.id, 'app.status']);
        const val = JSON.stringify(body.data.status);
        if (exists && exists.length) {
          await AppDataSource.query('UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1', [params.data.id, 'app.status', val]);
        } else {
          await AppDataSource.query('INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)', [params.data.id, 'app.status', val]);
        }
        return res.json({ ok: true, status: body.data.status, via: 'workflow' });
      }
    } catch (wfErr: any) {
      if (String(wfErr?.message || '').includes('invalid_transition')) {
        // Fall through to direct update
      } else {
        console.warn('[WORKFLOW] Admin status via workflow failed:', wfErr);
      }
    }

    // Fallback: direct status update
    await AppDataSource.query('UPDATE applications SET status=@1, updated_at=GETUTCDATE() WHERE id=@0', [params.data.id, body.data.status]);
    const exists = await AppDataSource.query('SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1', [params.data.id, 'app.status']);
    const val = JSON.stringify(body.data.status);
    if (exists && exists.length) {
      await AppDataSource.query('UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1', [params.data.id, 'app.status', val]);
    } else {
      await AppDataSource.query('INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)', [params.data.id, 'app.status', val]);
    }
    return res.json({ ok: true, status: body.data.status, via: 'direct' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'set_status_failed' });
  }
});

// GET /admin/applications/submitted?page=&size=&q=
router.get('/applications/submitted', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const q = typeof req.query.q === 'string' ? `%${req.query.q}%` : null;

    // Build parameterized WHERE with MS SQL style indices
    const params: any[] = [];
    const statusIdx = params.length; params.push('SUBMITTED');
    let whereSql = `WHERE a.status = @${statusIdx}`;
    if (q) {
      const emailIdx = params.length; params.push(q);
      const nameIdx = params.length; params.push(q);
      const keyIdx = params.length; params.push(q);
      whereSql += ` AND (u.email LIKE @${emailIdx} OR p.name LIKE @${nameIdx} OR p.key_slug LIKE @${keyIdx})`;
    }

    const offsetIdx = params.length; params.push(offset);
    const sizeIdx = params.length; params.push(size);

    // Query both user applications and agent applications
    const userAppsQuery = `
      SELECT a.id, a.user_id, a.product_id, a.status, a.created_at, a.updated_at,
             u.email AS user_email,
             p.key_slug AS product_key, p.name AS product_name,
             'user' as source
      FROM applications a
      JOIN users u ON u.id = a.user_id
      JOIN products p ON p.id = a.product_id
      ${whereSql}
    `;
    
    const agentAppsQuery = `
      SELECT aa.id, aa.client_id as user_id, aa.product_id, aa.status, aa.created_at, aa.updated_at,
             u.email AS user_email,
             p.key_slug AS product_key, p.name AS product_name,
             'agent' as source
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      ${whereSql.replace(/a\.status/g, 'aa.status')}
    `;
    
    const combinedQuery = `
      SELECT * FROM (
        ${userAppsQuery}
        UNION ALL
        ${agentAppsQuery}
      ) combined
      ORDER BY updated_at DESC
      OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY
    `;
    
    const countQuery = `
      SELECT COUNT(*) AS cnt FROM (
        SELECT a.id FROM applications a
        JOIN users u ON u.id = a.user_id
        JOIN products p ON p.id = a.product_id
        ${whereSql}
        UNION ALL
        SELECT aa.id FROM agent_applications aa
        JOIN users u ON u.id = aa.client_id
        JOIN products p ON p.id = aa.product_id
        ${whereSql.replace(/a\.status/g, 'aa.status')}
      ) combined
    `;

    const [items, totalRows] = await Promise.all([
      AppDataSource.query(combinedQuery, params),
      AppDataSource.query(countQuery, params.slice(0, q ? 4 : 1)),
    ]);
    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;
    res.json({ items, page, size, total, hasNext });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'admin_list_submitted_failed' });
  }
});

// GET /admin/applications/:id/full — answers, sections, documents (admin view)
router.get('/applications/:id/full', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(id, 'id, user_id, product_id, status, created_at');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const appRows = [result.app];
    const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const [answers, sections, documents] = await Promise.all([
      AppDataSource.query(`SELECT field_key, field_value FROM ${answersTable} WHERE application_id=@0`, [id]),
      AppDataSource.query('SELECT section_key, section_data FROM application_section_answers WHERE application_id=@0', [id]),
      AppDataSource.query('SELECT id, doc_key, file_path, mime_type, size_bytes, created_at FROM application_documents WHERE application_id=@0', [id]),
    ]);
    res.json({ application: appRows[0], answers, sections, documents });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'admin_application_full_failed' });
  }
});

// POST /admin/forms/:product/upsert { jsonSchema, version?, activate? }
router.post('/forms/:product/upsert', requireAuth, requireRole('admin'), idempotency(), async (req, res) => {
  const productKey = String(req.params.product || '').trim();
  const schema = z.object({ jsonSchema: z.record(z.string(), z.unknown()), version: z.number().int().positive().optional(), activate: z.boolean().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !productKey) return res.status(400).json({ error: 'invalid_request', details: parsed.error?.format?.() });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const prod = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
    if (!prod.length) return res.status(404).json({ error: 'product_not_found' });
    const productId = Number(prod[0].id);
    let version = parsed.data.version;
    if (!version) {
      const v = await AppDataSource.query('SELECT COALESCE(MAX(version),0)+1 AS next FROM form_definitions WHERE product_id=@0', [productId]);
      version = Number(v[0]?.next || 1);
    }
    const isActive = parsed.data.activate ? 1 : 0;
    // Check if form definition already exists
    const existing = await AppDataSource.query(
      'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1',
      [productId, version]
    );
    
    if (existing.length > 0) {
      // Update existing
      await AppDataSource.query(
        'UPDATE form_definitions SET json_schema=@0, updated_at=GETUTCDATE() WHERE product_id=@1 AND version=@2',
        [JSON.stringify(parsed.data.jsonSchema), productId, version]
      );
    } else {
      // Insert new
      await AppDataSource.query(
        'INSERT INTO form_definitions (product_id, version, json_schema, is_active) VALUES (@0, @1, @2, @3)',
        [productId, version, JSON.stringify(parsed.data.jsonSchema), isActive]
      );
    }
    if (isActive) {
      await AppDataSource.query('UPDATE form_definitions SET is_active=0 WHERE product_id=@0 AND version<>@1', [productId, version]);
      await AppDataSource.query('UPDATE form_definitions SET is_active=1 WHERE product_id=@0 AND version=@1', [productId, version]);
    }
    return res.status(201).json({ productKey, version, active: !!isActive });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'form_upsert_failed' });
  }
});

// POST /admin/downloads/application-document { applicationDocumentId, ttlSec }
router.post('/downloads/application-document', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const body = z.object({ applicationDocumentId: z.coerce.number().int().positive(), ttlSec: z.coerce.number().int().min(30).max(86400).default(600) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const doc = await AppDataSource.query('SELECT TOP 1 id FROM application_documents WHERE id=@0', [body.data.applicationDocumentId]);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    const exp = Math.floor(Date.now() / 1000) + body.data.ttlSec;
    const payload = `kind=appdoc&id=${body.data.applicationDocumentId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const url = `/downloads/${token}`;
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// POST /admin/downloads/kyc-document { kycDocumentId, ttlSec }
router.post('/downloads/kyc-document', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  const body = z.object({ kycDocumentId: z.coerce.number().int().positive(), ttlSec: z.coerce.number().int().min(30).max(86400).default(600) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const doc = await AppDataSource.query('SELECT TOP 1 id FROM kyc_documents WHERE id=@0', [body.data.kycDocumentId]);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    const exp = Math.floor(Date.now() / 1000) + body.data.ttlSec;
    const payload = `kind=kycdoc&id=${body.data.kycDocumentId}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const token = `${payload}&sig=${sig}`;
    const url = `/downloads/${token}`;
    return res.json({ url, expiresAt: new Date(exp * 1000).toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'issue_download_link_failed' });
  }
});

// GET /admin/users/unverified/stats - Get statistics about unverified users
router.get('/users/unverified/stats', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const stats = await getUnverifiedUserStats();
    return res.json(stats);
  } catch (err) {
    console.error('[ADMIN] Get unverified user stats failed:', err);
    return res.status(500).json({ error: 'get_stats_failed' });
  }
});

// POST /admin/users/unverified/cleanup - Manually trigger cleanup of unverified users
router.post('/users/unverified/cleanup', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const result = await cleanupUnverifiedUsers();
    
    return res.json({
      success: true,
      deletedCount: result.deletedCount,
      deletedUsers: result.deletedUsers,
      errors: result.errors,
      message: `Successfully deleted ${result.deletedCount} unverified users older than 24 hours`
    });
  } catch (err) {
    console.error('[ADMIN] Manual cleanup failed:', err);
    return res.status(500).json({ error: 'cleanup_failed' });
  }
});

// GET /admin/applications/products - Get list of products with submitted applications
router.get('/applications/products', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const query = `
      SELECT DISTINCT 
        p.id,
        p.key_slug,
        p.name,
        COUNT(DISTINCT a.id) + COUNT(DISTINCT aa.id) as application_count
      FROM products p
      LEFT JOIN applications a ON a.product_id = p.id AND a.status != 'DRAFT'
      LEFT JOIN agent_applications aa ON aa.product_id = p.id AND aa.status != 'DRAFT'
      GROUP BY p.id, p.key_slug, p.name
      HAVING COUNT(DISTINCT a.id) + COUNT(DISTINCT aa.id) > 0
      ORDER BY p.name
    `;
    const products = await AppDataSource.query(query);
    res.json({ products });
  } catch (err) {
    console.error('[ADMIN] Get products for export failed:', err);
    res.status(500).json({ error: 'failed_to_fetch_products' });
  }
});

// GET /admin/applications/export/csv-zip - Export all products as separate CSVs in ZIP
router.get('/applications/export/csv-zip', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const archiver = require('archiver');
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get all products with applications
    const productsQuery = `
      SELECT DISTINCT p.key_slug, p.name
      FROM products p
      LEFT JOIN applications a ON a.product_id = p.id AND a.status != 'DRAFT'
      LEFT JOIN agent_applications aa ON aa.product_id = p.id AND aa.status != 'DRAFT'
      WHERE (a.id IS NOT NULL OR aa.id IS NOT NULL)
      ORDER BY p.name
    `;
    const products = await AppDataSource.query(productsQuery);
    
    if (products.length === 0) {
      return res.status(404).json({ error: 'no_applications_found' });
    }

    // Set headers for ZIP download
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = `applications_all_products_${timestamp}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    // Create ZIP archive
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(res);

    // Generate CSV for each product and add to ZIP
    for (const product of products) {
      const { applications, columns } = await fetchAllApplicationsForExport(product.key_slug);
      
      if (applications.length > 0) {
        const csv = applicationsToCSV(applications, columns);
        const csvFilename = `${product.key_slug}_${timestamp}.csv`;
        archive.append(csv, { name: csvFilename });
        
        // Add documents for each application
        for (const app of applications) {
          const appFolderName = `${product.key_slug}/${app.id}`;
          
          // Fetch documents from database with file content
          const docs = await AppDataSource.query(
            'SELECT doc_key, file_path, file_content, mime_type FROM application_documents WHERE application_id=@0',
            [app.id]
          );
          
          for (const doc of docs) {
            if (doc.file_content) {
              const filename = doc.file_path || `${doc.doc_key}.${getExtensionFromMimeType(doc.mime_type)}`;
              archive.append(doc.file_content, { 
                name: `${appFolderName}/${filename}` 
              });
            }
          }
          
          // Also include KYC certificate if available (need to get user_id from app)
          const userIdQuery = (app as any).user_id || (app as any).client_id ? 
            [(app as any).user_id || (app as any).client_id] : 
            await AppDataSource.query('SELECT user_id FROM applications WHERE id=@0 UNION SELECT client_id FROM agent_applications WHERE id=@0', [app.id]);
          
          if (userIdQuery && userIdQuery.length > 0) {
            const userId = (app as any).user_id || (app as any).client_id || userIdQuery[0].user_id || userIdQuery[0].client_id;
            
            const kycDocs = await AppDataSource.query(
              'SELECT file_name, file_content FROM kyc_documents WHERE user_id=@0 AND doc_key=@1',
              [userId, 'kyc_certificate']
            );
            
            for (const kycDoc of kycDocs) {
              if (kycDoc.file_content) {
                const kycFilename = kycDoc.file_name || 'KYC_Certificate.pdf';
                archive.append(kycDoc.file_content, {
                  name: `${appFolderName}/${kycFilename}`
                });
              }
            }
          }
        }
      }
    }

    await archive.finalize();
  } catch (err) {
    console.error('[ADMIN] ZIP export failed:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'export_failed' });
    }
  }
});

// GET /admin/applications/export/csv - Export all applications to CSV
router.get('/applications/export/csv', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    // Optional filters
    const productKey = req.query.product as string | undefined;
    const agentId = req.query.agentId as string | undefined;

    // Fetch applications with answers
    const { applications, columns, productName } = await fetchAllApplicationsForExport(productKey, agentId);

    if (applications.length === 0) {
      return res.status(404).json({ 
        error: 'no_applications_found',
        message: productKey 
          ? `No applications found for product: ${productKey}`
          : 'No applications found'
      });
    }

    // Generate CSV
    const csv = applicationsToCSV(applications, columns);

    // Set headers for CSV download
    const timestamp = new Date().toISOString().split('T')[0];
    let filename = `applications_${timestamp}.csv`;
    if (productKey) filename = `${productKey}_${timestamp}.csv`;
    if (agentId) filename = `agent_${agentId}_${filename}`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Product-Name', productName);
    res.setHeader('X-Total-Records', applications.length.toString());

    return res.send(csv);
  } catch (error) {
    console.error('[ADMIN] Error exporting applications to CSV:', error);
    return res.status(500).json({ error: 'export_failed' });
  }
});

