import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { skipKycForAgents } from '../middleware/agent';
import { verifyApplicationStatus } from '../middleware/applicationOwnership';
import { AppDataSource } from '../config/typeorm.ops';
import { applications as QApplications } from '../queries';
import { fetchFormByProductId, flattenScalarFieldMap } from '../services/forms';
import { collectCurrentAnswers } from '../services/validation';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { getWorkflowDefinition, getOrInitWorkflowInstance } from '../services/workflow';
import { validateDropdownValue } from '../utils/validateDropdownValue';

const router = Router();

// Whitelisted IPs (skip rate limiting entirely)
const RATE_LIMIT_WHITELIST = [
  '163.201.226.52', // Nedbank corporate network
];

// Rate limiter - more permissive for corporate networks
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

// Request body schema - all fields optional
const updateBodySchema = z.object({
  answers: z.record(z.string(), z.unknown()).optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'RETURNED', 'APPLICATION', 'APPROVED', 'CREDIT_DECLINED', 'CANCELLED']).optional(),
  notes: z.string().optional(),
});

function zodForField(field: any): z.ZodTypeAny {
  switch (field.type) {
    case 'text':
    case 'alphanumeric': {
      let s = z.string();
      if (typeof field.minLength === 'number') s = s.min(field.minLength);
      if (typeof field.maxLength === 'number') s = s.max(field.maxLength);
      if (typeof field.pattern === 'string') s = s.regex(new RegExp(field.pattern));
      // Backend-prefilled fields (e.g. quote amounts) may arrive as numbers when
      // the client re-sends existing answers — coerce to string before validating.
      return z.preprocess((val) => (typeof val === 'number' ? String(val) : val), s);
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
    default:
      return z.any();
  }
}

/**
 * PUT /applications/:id - General application update endpoint
 * 
 * Handles:
 * - Answer updates (form field values)
 * - Status changes (with workflow validation)
 * - Notes updates (append to audit log)
 * 
 * Authorization: Agent (linked) or Owner
 * Works with unified applications table
 */
router.put('/:id', 
  requireAuth, 
  requireAuth,
  verifyApplicationStatus(['DRAFT', 'RETURNED', 'APPLICATION', 'PENDING_CORRECTION']), 
  limiter, 
  skipKycForAgents(),
  async (req, res) => {
    logger.debug('PUT application update route hit', { applicationId: req.params.id, userId: req.user?.id });
    
    const parse = updateBodySchema.safeParse(req.body);
    if (!parse.success) {
      return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
    }

    const applicationId = Number(req.params.id);
    const { answers, status, notes } = parse.data;

    // At least one field must be provided
    if (!answers && !status && !notes) {
      return res.status(400).json({ 
        error: 'no_updates_provided', 
        message: 'Must provide at least one of: answers, status, or notes' 
      });
    }

    try {
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();

      const appRows = await QApplications.getApplicationById(applicationId);
      if (!appRows.length) {
        return res.status(404).json({ error: 'application_not_found' });
      }

      const app = appRows[0];
      const form = await fetchFormByProductId(Number(app.product_id));
      if (!form) {
        return res.status(400).json({ error: 'form_not_found' });
      }

      // Get product key for workflow
      const productKeyRow = await QApplications.getProductKeyById(app.product_id);
      const productKey = productKeyRow[0]?.key_slug as string;

      // Workflow guard: current state must allow editing by caller role
      const inst = await getOrInitWorkflowInstance(productKey, applicationId);
      const def = await getWorkflowDefinition(productKey);
      const state = (def.states || []).find((s: any) => s.key === inst.current_state);
      
      if (!state) {
        return res.status(409).json({ error: 'invalid_workflow_state' });
      }

      const roles: string[] = req.user?.roles || [];
      const roleAllowed = (state.editableBy || []).length === 0 || roles.some((r) => (state.editableBy || []).includes(r));
      
      if (!roleAllowed) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: String(req.user?.id),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'forbidden_workflow_state_edit',
          metadata: { applicationId: req.params.id, currentState: inst.current_state, userRoles: roles },
        });
        return res.status(403).json({ 
          error: 'forbidden_state_edit',
          message: `Current workflow state (${inst.current_state}) does not allow editing by your role`
        });
      }

      const qr = AppDataSource.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();

      try {
        let answersUpdated = 0;
        let statusUpdated = false;

        // Handle answer updates
        if (answers && Object.keys(answers).length > 0) {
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

          const fieldMap = flattenScalarFieldMap(form);
          const updates: Array<{ key: string; value: unknown }> = [];
          const errors: Record<string, unknown> = {};

          for (const [key, value] of Object.entries(answers)) {
            // Allow system fields to bypass form validation
            const isSystemField = SYSTEM_FIELDS.has(key);
            
            const field = fieldMap.get(key);
            if (!field && !isSystemField) {
              // Silently skip unknown field keys — the form schema may have evolved
              // (e.g. field renamed) and draft data from before the change should not
              // block saving. Unknown keys are simply dropped rather than causing a 400.
              continue;
            }

            // Handle null values (for clearing/deleting answers)
            if (value === null || value === undefined) {
              updates.push({ key, value: null });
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
            const r = await validator.safeParseAsync(value);
            if (!r.success) {
              errors[key] = r.error.format();
              continue;
            }
            updates.push({ key, value: r.data });
          }

          if (Object.keys(errors).length) {
            await qr.rollbackTransaction();
            await qr.release();
            return res.status(400).json({ 
              error: 'validation_failed', 
              details: errors 
            });
          }

          // Apply answer updates
          for (const u of updates) {
            const val = u.value === null ? null : JSON.stringify(u.value);
            await QApplications.upsertScalarAnswer(applicationId, u.key, val, qr);
          }

          // Build the final merged answer state (existing DB answers + just-applied
          // updates) so visibility can be evaluated against the committed picture.
          // We pass the qr so the read sees the uncommitted writes above.
          const existingAnswerRows = await QApplications.getApplicationAnswers(applicationId, qr);
          const mergedAnswers: Record<string, unknown> = {};
          for (const row of existingAnswerRows) {
            try { mergedAnswers[row.field_key] = JSON.parse(row.field_value); }
            catch { mergedAnswers[row.field_key] = row.field_value; }
          }
          for (const u of updates) {
            if (u.value === null) delete mergedAnswers[u.key];
            else mergedAnswers[u.key] = u.value;
          }

          // Delete any fields/sections that are now hidden due to the updates.
          const { cleanupHiddenFields } = await import('../services/visibility');
          const cleanup = await cleanupHiddenFields(form, mergedAnswers, applicationId, qr, roles);

          if (cleanup.scalarKeys.length > 0 || cleanup.sectionKeys.length > 0) {
            await audit({
              actorId: req.user!.id,
              action: 'application.fields_cleanup',
              resourceType: 'application',
              resourceId: String(applicationId),
              applicationId: String(applicationId),
              ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
              meta: {
                removedScalarFields: cleanup.scalarKeys,
                removedSections: cleanup.sectionKeys,
              },
            });
          }

          answersUpdated = updates.length;
        }

        // Handle status updates
        if (status) {
          // Validate status transition via workflow
          const validTransitions = state.transitions || [];
          const transitionExists = validTransitions.some((t: any) => 
            t.to === status || t.toState === status
          );

          // Allow agents/admins to force status changes even without explicit transitions
          const canForceStatus = roles.some(r => ['agent', 'admin', 'ops'].includes(r));

          if (!transitionExists && !canForceStatus) {
            await qr.rollbackTransaction();
            await qr.release();
            return res.status(409).json({ 
              error: 'invalid_status_transition',
              message: `Cannot transition from ${inst.current_state} to ${status}`,
              currentStatus: inst.current_state,
              requestedStatus: status
            });
          }

          // Corrections-limit guard for SUBMITTED transitions (mirrors the
          // POST /applications/:id/submit guard so agent resubmissions via
          // PUT /applications/:id { status: 'SUBMITTED' } are also blocked
          // once the configured limit has been reached).
          if (status === 'SUBMITTED') {
            const { getIntegrationConfig } = await import('../services/integrationConfig');
            const correctionRows = await qr.query(
              'SELECT TOP 1 correction_count FROM applications WHERE id = @0',
              [applicationId]
            );
            const correctionCount = Number(correctionRows[0]?.correction_count ?? 0);

            if (correctionCount > 0) {
              const limitRaw = await getIntegrationConfig('max_correction_cycles', 3);
              const limitParsed = Number(limitRaw);
              const correctionsLimit = Number.isFinite(limitParsed) && limitParsed > 0 ? limitParsed : 3;
              const isOverrideAllowed = roles.includes('admin') || roles.includes('ops');
              const force = String(req.query.force || 'false') === 'true';

              if (correctionCount >= correctionsLimit && !(force && isOverrideAllowed)) {
                await qr.rollbackTransaction();
                await qr.release();
                await audit({
                  actorId: String(req.user!.id),
                  action: 'application.submit.blocked_corrections_limit',
                  resourceType: 'application',
                  resourceId: String(applicationId),
                  applicationId: String(applicationId),
                  ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
                  meta: { correctionCount, limit: correctionsLimit, via: 'PUT /applications/:id' },
                });
                return res.status(422).json({
                  error: 'corrections_limit_exceeded',
                  correctionCount,
                  limit: correctionsLimit,
                  message: `This application has reached the maximum of ${correctionsLimit} correction cycles. Please contact support or cancel the application.`,
                });
              }

              if (correctionCount >= correctionsLimit && force && isOverrideAllowed) {
                await audit({
                  actorId: String(req.user!.id),
                  action: 'application.submit.corrections_limit_override',
                  resourceType: 'application',
                  resourceId: String(applicationId),
                  applicationId: String(applicationId),
                  ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
                  meta: { correctionCount, limit: correctionsLimit, overriddenBy: req.user!.id, via: 'PUT /applications/:id' },
                });
              }
            }
          }

          // Route the state change through the workflow service so we always
          // get a workflow_events row AND applications.submitted_at stamped
          // when the target is SUBMITTED. The previous raw UPDATE skipped both
          // and was the original cause of NULL submitted_at on PUT-driven
          // transitions.
          const { transitionWorkflowInTransaction } = await import('../services/workflow');
          const { workflow: QWorkflowSvc } = await import('../queries');
          if (transitionExists) {
            await transitionWorkflowInTransaction(
              inst,
              status,
              String(req.user!.id),
              roles,
              qr
            );
          } else {
            // Admin/agent forced transition (no declared transition exists).
            // Mirror workflowIntegration.transitionApplicationStatus(force=true)
            // inline so it shares the surrounding transaction.
            await QWorkflowSvc.updateWorkflowInstanceState(inst.id, status, qr);
            await qr.manager.query(
              `UPDATE workflow_instances SET context_json = @0, updated_at = GETUTCDATE() WHERE id = @1`,
              [
                JSON.stringify({
                  lastForceUpdate: new Date().toISOString(),
                  forceUpdateCount:
                    (inst.context_json ? (JSON.parse(inst.context_json).forceUpdateCount || 0) : 0) + 1,
                  via: 'PUT /applications/:id',
                }),
                inst.id,
              ]
            );
            await QWorkflowSvc.insertWorkflowEvent(
              {
                instanceId: inst.id,
                fromState: String(inst.current_state),
                toState: status,
                action: 'force_update',
                actorId: String(req.user!.id),
                actorRolesJson: JSON.stringify(roles),
                snapshotJson: JSON.stringify({ forced: true, via: 'PUT /applications/:id', notes }),
              },
              qr
            );
            await QWorkflowSvc.stampSubmittedAtIfNeeded(applicationId, status, qr);
          }

          // Persist status as an answer for workflow-aware visibility
          const statusVal = JSON.stringify(status);
          const statusExists = await QApplications.checkApplicationAnswerExists(
            applicationId,
            'app.status',
            false, // unified table
            qr
          );

          if (statusExists && statusExists.length) {
            await QApplications.updateApplicationAnswer(
              applicationId,
              'app.status',
              statusVal,
              false, // unified table
              qr
            );
          } else {
            await QApplications.insertApplicationAnswer(
              applicationId,
              'app.status',
              statusVal,
              false, // unified table
              qr
            );
          }

          statusUpdated = true;
        }

        await qr.commitTransaction();

        // Audit log after successful transaction
        await audit({
          actorId: req.user!.id,
          action: 'application.update',
          resourceType: 'application',
          resourceId: String(applicationId),
          applicationId: String(applicationId),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: { 
            answersUpdated, 
            statusUpdated, 
            newStatus: status,
            notesProvided: !!notes 
          },
        });

        // If notes were provided, log them separately
        if (notes) {
          await audit({
            actorId: req.user!.id,
            action: 'application.notes',
            resourceType: 'application',
            resourceId: String(applicationId),
            applicationId: String(applicationId),
            ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
            meta: { notes },
          });
        }

        // Attempt auto-transition if conditions are met for current state
        // Use system roles so workflow auto-transitions are not blocked by the editing user's role
        try {
          if (productKey) {
            const { attemptAutoTransition } = await import('../services/workflow');
            await attemptAutoTransition(productKey, applicationId, 'system', ['admin', 'ops', 'system']);
          }
        } catch (wfErr) {
          logger.warn('Auto-transition check failed', { err: wfErr, applicationId, userId: req.user?.id });
        }

        // If status changed to SUBMITTED, trigger OCR
        if (status === 'SUBMITTED') {
          try {
            const { triggerDocumentOcr } = await import('../services/documentOcrTrigger');
            await triggerDocumentOcr(applicationId, 'SUBMITTED');
          } catch (ocrErr) {
            logger.warn('OCR trigger failed on status change to SUBMITTED', { err: ocrErr, applicationId });
          }
          
          // Generate signature documents (after workflow, same as submit endpoint)
          if (productKey) {
            try {
              const { generateSignatureDocuments } = await import('../services/signatureDocuments');
              const data = await collectCurrentAnswers(applicationId);
              await generateSignatureDocuments(applicationId, productKey, data);
            } catch (docErr) {
              logger.warn('Signature document generation failed', { err: docErr, applicationId, productKey });
              // Don't fail submission if document generation fails
            }
          }
        }

        // Fire post-transition notifications after commit so the notification
        // services read the final committed state. Mirrors applications.submit.ts.
        if (statusUpdated && productKey && status) {
          const _notifFrom = inst.current_state; // state before the transition
          const _notifTo   = status;
          const _notifPK   = productKey;
          setImmediate(async () => {
            try {
              const { firePostTransitionNotifications } = await import('../services/workflow');
              await firePostTransitionNotifications({
                productKey: _notifPK,
                applicationId,
                fromState: _notifFrom,
                toState: _notifTo,
              });
            } catch (err) {
              logger.warn('[UPDATE] Notification dispatch failed', { err, applicationId });
            }
          });
        }

        return res.json({
          success: true,
          applicationId,
          answersUpdated,
          statusUpdated,
          newStatus: status || app.status,
          message: `Successfully updated application`
        });

      } catch (err) {
        await qr.rollbackTransaction();
        throw err;
      } finally {
        await qr.release();
      }

    } catch (err) {
      logger.error('Application update failed', { err, applicationId, userId: req.user?.id, path: req.path });
      return res.status(500).json({ error: 'update_failed' });
    }
  }
);

export default router;
