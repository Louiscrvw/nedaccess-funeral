import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, blockAgents } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { skipKycForAgents } from '../middleware/agent';
import { verifyApplicationStatus } from '../middleware/applicationOwnership';
import { AppDataSource } from '../config/typeorm.ops';
import { applications as QApplications, forms as QForms } from '../queries';
import { fetchFormByProductId, flattenScalarFieldMap } from '../services/forms';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { collectCurrentAnswers } from '../services/validation';
import { getWorkflowDefinition, getOrInitWorkflowInstance } from '../services/workflow';
import { validateDropdownValue } from '../utils/validateDropdownValue';

const router = Router();

// Whitelisted IPs (skip rate limiting entirely)
const RATE_LIMIT_WHITELIST = [
  '163.201.226.52', // Nedbank corporate network
];

// Rate limiters - more permissive for corporate networks sharing IPs
const limiter = rateLimit({ 
  windowMs: 60_000, 
  max: 100, 
  standardHeaders: true, 
  legacyHeaders: false,
  skip: (req) => {
    const clientIp = req.ip || req.socket.remoteAddress || '';
    return RATE_LIMIT_WHITELIST.some(ip => clientIp.includes(ip));
  }
});
const createLimiter = rateLimit({ 
  windowMs: 60_000, 
  max: 30, 
  standardHeaders: true, 
  legacyHeaders: false,
  skip: (req) => {
    const clientIp = req.ip || req.socket.remoteAddress || '';
    return RATE_LIMIT_WHITELIST.some(ip => clientIp.includes(ip));
  }
});

const bodySchema = z.object({
  answers: z.record(z.string(), z.unknown()),
});

function zodForField(field: any): z.ZodTypeAny {
  switch (field.type) {
    case 'text':
    case 'alphanumeric': {
      let s = z.string();
      if (typeof field.minLength === 'number') s = s.min(field.minLength);
      if (typeof field.maxLength === 'number') s = s.max(field.maxLength);
      if (typeof field.pattern === 'string') s = s.regex(new RegExp(field.pattern));
      return s;
    }
    case 'numeric': {
      let n = z.number();
      if (typeof field.min === 'number') n = n.min(field.min);
      if (typeof field.max === 'number') n = n.max(field.max);
      return n;
    }
    case 'boolean':
      return z.boolean();
    case 'date':
      return z.string(); // ISO date validations can be added
    case 'dropdown':
    case 'radio': {
      // Accept both string and boolean for yes/no dropdowns (normalize to string)
      // This handles cases where boolean values are sent for yes/no fields
      let validator: z.ZodTypeAny = z.union([z.string(), z.boolean()]).transform((val) => {
        // Normalize boolean to string for yes/no dropdowns
        if (typeof val === 'boolean') {
          return val ? 'yes' : 'no';
        }
        return val;
      });
      
      // For dropdowns with optionsCategory, validate against lookup table
      if (field.optionsCategory) {
        validator = validator.refine(
          async (v) => await validateDropdownValue(field.optionsCategory, v as string),
          { message: `invalid_option_for_category_${field.optionsCategory}` }
        );
      }
      // Fallback: validate against embedded options (deprecated but still supported)
      else if (Array.isArray(field.options) && field.options.length > 0) {
        const values = field.options.map((o: any) => o.value);
        validator = validator.refine((v) => values.includes(v), { message: 'invalid_option' });
      }
      return validator;
    }
    case 'signature':
      // Signature fields store base64 data URLs or signature data
      return z.string();
    default:
      return z.any();
  }
}

router.patch('/:id/answers', requireAuth, verifyApplicationStatus(['DRAFT', 'RETURNED', 'APPLICATION', 'PENDING_CORRECTION']), limiter, skipKycForAgents(), async (req, res) => {
  const parse = bodySchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  const applicationId = req.params.id;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const appRows = await QApplications.getApplicationById(Number(applicationId));
    if (!appRows.length) return res.status(404).json({ error: 'application_not_found' });

    const form = await fetchFormByProductId(Number(appRows[0].product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });
    const fieldMap = flattenScalarFieldMap(form);

    // Workflow guard: current state must allow editing by caller role
    const productKeyRow = await QApplications.getProductKeyById(appRows[0].product_id);
    const productKey = productKeyRow[0]?.key_slug as string;
    const inst = await getOrInitWorkflowInstance(productKey, Number(applicationId));
    const def = await getWorkflowDefinition(productKey);
    const state = (def.states || []).find((s: any) => s.key === inst.current_state);
    if (!state) return res.status(409).json({ error: 'invalid_workflow_state' });
    const roles: string[] = req.user?.roles || [];
    const roleAllowed = (state.editableBy || []).length === 0 || roles.some((r) => (state.editableBy || []).includes(r));
    if (!roleAllowed) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(req.user?.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'forbidden_workflow_state_edit',
        metadata: { applicationId, currentState: inst.current_state, userRoles: roles },
      });
      return res.status(403).json({ error: 'forbidden_state_edit' });
    }

    // Whitelist of system fields that bypass form validation
    const SYSTEM_FIELDS = new Set([
      'app.status',
      'verification.status',
      'verification.flags',
      'verification.notes',
      'verification.reviewed_by',
      'verification.reviewed_at',
      'invoice_verification.status',
      'invoice_verification.flags',
      'offer_details.approved_amount',
      'offer_details.interest_rate',
      'offer_details.loan_term_months',
      'offer_details.monthly_payment',
      'offer_details.expires_at',
    ]);

    const updates: Array<{ key: string; value: unknown }> = [];
    const errors: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parse.data.answers)) {
      // Allow system fields to bypass form validation
      const isSystemField = SYSTEM_FIELDS.has(key);
      
      // Handle null values (for clearing/deleting answers). Checked before the
      // unknown-key skip below so that answers left behind by a retired section
      // can still be cleared — otherwise they are unreachable through the API.
      if (value === null || value === undefined) {
        updates.push({ key, value: null });
        continue;
      }

      const field = fieldMap.get(key);
      if (!field && !isSystemField) {
        // Silently skip unknown field keys — the form schema may have evolved
        // (e.g. repeater row fields, info headers) and draft data should not
        // block saving. Unknown keys are dropped rather than causing a 400.
        continue;
      }
      
      // System fields bypass validation and role checks
      if (isSystemField) {
        updates.push({ key, value });
        continue;
      }
      
      // userside vs role enforcement: end-users can only edit userside===true fields
      const isUserOnly = roles.length && roles.every((r) => r === 'user');
      if (isUserOnly && (field as any).userside === false) {
        errors[key] = 'field_not_editable_by_user_in_current_state';
        continue;
      }
      
      const validator = zodForField(field);
      // Use safeParseAsync because dropdown validators may have async refinements
      const r = await validator.safeParseAsync(value);
      if (!r.success) {
        errors[key] = r.error.format();
        continue;
      }
      updates.push({ key, value: r.data });
    }

    if (Object.keys(errors).length) return res.status(400).json({ error: 'validation_failed', details: errors });

    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      for (const u of updates) {
        // If value is null, delete the answer; otherwise upsert
        const val = u.value === null ? null : JSON.stringify(u.value);
        await QApplications.upsertScalarAnswer(Number(applicationId), u.key, val, qr);
      }
      await qr.commitTransaction();
    } catch (e) {
      await qr.rollbackTransaction();
      throw e;
    } finally {
      await qr.release();
    }

    await audit({
      actorId: req.user!.id,
      action: 'answers.upsert',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { count: updates.length },
    });

    // Return meaningful response
    const response: any = {
      success: true,
      applicationId: Number(applicationId),
      answersSaved: updates.length,
      fieldsUpdated: updates.map((u) => u.key),
      validationErrors: Object.keys(errors).length > 0 ? errors : null
    };
    
    if (updates.length > 0) {
      response.message = `Successfully saved ${updates.length} answer(s)`;
    } else {
      response.message = 'No valid answers to save';
    }
    
    // Attempt auto-transition if conditions are met for current state
    try {
      if (productKey) {
        const { attemptAutoTransition } = await import('../services/workflow');
        await attemptAutoTransition(productKey, Number(applicationId), req.user!.id, req.user!.roles || []);
      }
    } catch (wfErr) {
      logger.warn('Auto-transition check failed', { err: wfErr, applicationId, userId: req.user?.id });
    }

    return res.json(response);
  } catch (err) {
    logger.error('Answer upsert failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'upsert_failed' });
  }
});

export default router;

// GET /applications/:id/answers Ã¢â‚¬â€ owner read of scalar answers (agents allowed if they created it)
router.get('/:id/answers', requireAuth, limiter, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);
    const result = await QApplications.getApplicationBasicInfo(applicationId);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const data = await collectCurrentAnswers(applicationId);
    return res.json({ answers: data.scalars });
  } catch (err) {
    logger.error('Answers read failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'answers_read_failed' });
  }
});

// GET /applications/:id/sections Ã¢â‚¬â€ owner read of section/group/repeater data
router.get('/:id/sections', requireAuth, limiter, skipKycForAgents(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);
    const result = await QApplications.getApplicationBasicInfo(applicationId);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const data = await collectCurrentAnswers(applicationId);
    return res.json({ sections: data.sections });
  } catch (err) {
    logger.error('Sections read failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'sections_read_failed' });
  }
});

// GET /applications/:id/state Ã¢â‚¬â€ combined scalars and sections for editing
router.get('/:id/state', requireAuth, limiter, skipKycForAgents(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const applicationId = Number(req.params.id);
    const result = await QApplications.getApplicationBasicInfo(applicationId);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const data = await collectCurrentAnswers(applicationId);
    return res.json({ answers: data.scalars, sections: data.sections });
  } catch (err) {
    logger.error('Application state read failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'application_state_failed' });
  }
});

// Create a new application (DRAFT)
const createBodySchema = z.object({
  productKey: z.string().min(1).optional(),
  productId: z.number().int().positive().optional(),
}).refine((v) => !!(v.productKey || v.productId), { message: 'productKey_or_productId_required' });

router.post('/', requireAuth, blockAgents, idempotency(), createLimiter, async (req, res) => {
  const parsed = createBodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const { productKey, productId } = parsed.data;
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    let pid = productId as number | undefined;
    if (!pid && productKey) {
      const rows = await QApplications.getProductIdByKey(productKey);
      if (!rows.length) return res.status(404).json({ error: 'product_not_found' });
      pid = Number(rows[0].id);
    }
    if (!pid) return res.status(400).json({ error: 'product_required' });

    // Guard: prevent multiple active applications for the same product per user
    // An active application is any that's not in a terminal state (COMPLETED, CREDIT_DECLINED, CANCELLED, etc.)
    const existing = await QApplications.getActiveApplicationForProduct(req.user!.id, pid);
    if (existing.length) {
      const appStatus = existing[0].status;
      return res.status(409).json({
        error: 'active_application_exists',
        details: {
          applicationId: Number(existing[0].id),
          productId: pid,
          status: appStatus,
          createdAt: existing[0].created_at,
        },
        message: appStatus === 'DRAFT' 
          ? 'A draft application for this product already exists. Continue the existing draft or cancel it before creating another.'
          : `An active application for this product already exists (status: ${appStatus}). Please wait for it to complete or be cancelled before starting a new one.`
      });
    }

    // Get the active form definition for this product
    const formDefRows = await QForms.getActiveFormDefinitionByProductId(pid);
    if (!formDefRows.length) {
      return res.status(400).json({ error: 'no_active_form_definition', message: 'No active form found for this product' });
    }
    const formDefinitionId = Number(formDefRows[0].id);

    const result = await QApplications.insertDraftApplication(req.user!.id, pid, formDefinitionId);
    const newId = Number(result[0]?.id);

    // Get product key if not provided (needed for workflow initialization)
    let pkey = productKey;
    if (!pkey) {
      const prodRows = await QApplications.getProductKeyById(pid);
      pkey = prodRows[0]?.key_slug;
    }

    // Initialize workflow instance immediately to ensure status is never NULL
    if (pkey) {
      await getOrInitWorkflowInstance(pkey, newId);
    }

    await audit({
      actorId: req.user!.id,
      action: 'applications.create',
      resourceType: 'application',
      resourceId: String(newId),
      applicationId: String(newId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { productId: pid },
    });

    return res.status(201).json({ id: newId, status: 'DRAFT' });
  } catch (err) {
    logger.error('Create application failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'create_failed' });
  }
});


