import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { skipKycForAgents } from '../middleware/agent';
import { requireProfileComplete } from '../middleware/profilePolicy';
import { verifyApplicationStatus } from '../middleware/applicationOwnership';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchFormByProductId } from '../services/forms';
import { collectCurrentAnswers, evaluateRequirements } from '../services/validation';
import { buildApplicationSummary } from '../services/applicationSummary';
import { audit } from '../services/audit';
import { validateBusinessRules } from '../services/businessRules';
import { applications as QApplications } from '../queries';
import { getIntegrationConfig } from '../services/integrationConfig';

/**
 * Read configurable corrections limit (defaults to 3 when missing).
 */
async function readCorrectionsLimit(): Promise<number> {
  const raw = await getIntegrationConfig('max_correction_cycles', 3);
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

const router = Router();

router.post('/:id/submit', requireAuth, verifyApplicationStatus(['DRAFT', 'APPLICATION', 'PENDING_CORRECTION']), skipKycForAgents(), requireProfileComplete, async (req, res) => {
  const applicationId = Number(req.params.id);
  const force = String(req.query.force || 'false') === 'true';
  try {
    const result = await QApplications.getApplicationWithStatus(applicationId);
    if (!result || result.length === 0) return res.status(404).json({ error: 'application_not_found' });
    const app = result[0];
    // Always use unified applications table
    const tableName = 'applications';
    
    // Prevent submission if not in DRAFT or APPLICATION state
    if (!['DRAFT', 'APPLICATION'].includes(app.status)) {
      if (app.status === 'SUBMITTED' && !force) {
        return res.status(409).json({ error: 'already_submitted' });
      }
      // For any other non-draft state, prevent submission
      return res.status(409).json({ 
        error: 'invalid_submission_state',
        currentStatus: app.status,
        message: `Application cannot be submitted - current status is ${app.status}. Only DRAFT applications can be submitted.`
      });
    }

    // Corrections-limit guard: once an application has been sent back for
    // corrections N times (configured via system_settings.max_correction_cycles),
    // user/agent resubmissions are blocked. The application sits in its
    // current state until an admin cancels it or overrides via ?force=true.
    const correctionCount = Number(app.correction_count ?? 0);
    if (correctionCount > 0) {
      const correctionsLimit = await readCorrectionsLimit();
      const userRoles = (req.user?.roles as string[] | undefined) || [];
      const isOverrideAllowed = userRoles.includes('admin') || userRoles.includes('ops');

      if (correctionCount >= correctionsLimit && !(force && isOverrideAllowed)) {
        await audit({
          actorId: String(req.user!.id),
          action: 'application.submit.blocked_corrections_limit',
          resourceType: 'application',
          resourceId: String(applicationId),
          applicationId: String(applicationId),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
          meta: { correctionCount, limit: correctionsLimit },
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
          meta: { correctionCount, limit: correctionsLimit, overriddenBy: req.user!.id },
        });
        console.warn('[SUBMIT] Corrections limit override applied', {
          applicationId,
          correctionCount,
          limit: correctionsLimit,
          actorId: req.user!.id,
        });
      }
    }

    // Get product key for signature generation
    const productRows = await QApplications.getProductKeyById(app.product_id);
    const productKey = productRows.length > 0 ? productRows[0].key_slug : null;
    
    const form = await fetchFormByProductId(Number(app.product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });

    // Check form has sections
    if (!form.sections || form.sections.length === 0) {
      console.error(`[SUBMIT_VALIDATION] App ${applicationId} has form with no sections`);
      return res.status(500).json({ error: 'invalid_form_definition' });
    }

    const data = await collectCurrentAnswers(applicationId);
    
    // LOG DATA COLLECTION
    console.log(`[SUBMIT_VALIDATION] App ${applicationId} collected data:`, {
      scalarCount: Object.keys(data.scalars).length,
      sectionCount: Object.keys(data.sections).length,
      documentCount: data.documents.length,
      isAgentApp: result[0].application_type === 'AGENT',
      productKey,
      scalarKeys: Object.keys(data.scalars).slice(0, 10), // Show first 10 for debugging
      sectionKeys: Object.keys(data.sections)
    });

    // Prevent submission of completely empty applications
    if (Object.keys(data.scalars).length === 0 && Object.keys(data.sections).length === 0) {
      console.warn(`[SUBMIT_VALIDATION] App ${applicationId} has NO data - blocking submission`);
      return res.status(422).json({
        error: 'no_data',
        message: 'Cannot submit application with no data. Please fill in required fields.',
        failures: [{ path: 'application', message: 'no_data_provided' }]
      });
    }
    
    // Run form-level validation
    const formFailures = evaluateRequirements(form, data, req.user?.roles);
    
    // LOG VALIDATION RESULTS
    console.log(`[SUBMIT_VALIDATION] App ${applicationId} form validation:`, {
      failureCount: formFailures.length,
      failures: formFailures
    });
    
    // Run business rules validation
    const businessFailures = validateBusinessRules(productKey || '', data);
    
    // LOG BUSINESS RULES
    console.log(`[SUBMIT_VALIDATION] App ${applicationId} business rules:`, {
      failureCount: businessFailures.length,
      failures: businessFailures
    });
    
    // Combine all validation failures
    const allFailures = [...formFailures, ...businessFailures];
    if (allFailures.length) {
      console.warn(`[SUBMIT_VALIDATION] App ${applicationId} FAILED validation:`, {
        totalFailures: allFailures.length,
        failures: allFailures
      });
      return res.status(422).json({ 
        error: 'validation_failed', 
        failures: allFailures 
      });
    }

    console.log(`[SUBMIT_VALIDATION] App ${applicationId} PASSED all validation - proceeding with submission`);

    const snapshot = buildApplicationSummary(form, data);

    // Use transaction for atomic application submission
    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    
    try {
      const isAgentApplication = result[0].application_type === 'AGENT';
      await QApplications.updateApplicationSubmission(
        applicationId,
        JSON.stringify(snapshot),
        isAgentApplication,
        qr
      );

      // Persist app.status as an answer for workflow-aware visibility
      const statusVal = JSON.stringify('SUBMITTED');
      const statusExists = await QApplications.checkApplicationAnswerExists(
        applicationId,
        'app.status',
        isAgentApplication,
        qr
      );
      if (statusExists && statusExists.length) {
        await QApplications.updateApplicationAnswer(
          applicationId,
          'app.status',
          statusVal,
          isAgentApplication,
          qr
        );
      } else {
        await QApplications.insertApplicationAnswer(
          applicationId,
          'app.status',
          statusVal,
          isAgentApplication,
          qr
        );
      }

      // Update generated_policies section: change all policies from 'draft' to 'submitted'
      if (productKey === 'funeral_cover' && data.sections['generated_policies']) {
        console.log(`[SUBMIT] Updating generated_policies status to 'submitted' for app ${applicationId}`);
        
        const policies = data.sections['generated_policies'];
        if (Array.isArray(policies) && policies.length > 0) {
          const updatedPolicies = policies.map(policy => ({
            ...policy,
            policy_status: 'submitted'
          }));
          
          console.log(`[SUBMIT] Updated ${updatedPolicies.length} policies to submitted status`);
          
          // Save updated section to unified table
          await QApplications.updateApplicationSectionAnswer(
            applicationId,
            'generated_policies',
            JSON.stringify(updatedPolicies),
            qr
          );
          
          console.log(`[SUBMIT] Successfully saved updated policies for app ${applicationId}`);
        }
      }

      // Transition workflow BEFORE commit (ensures atomicity)
      let transitionResult: { from: string; to: string } | null = null;
      try {
        const prod = await QApplications.getProductKeyById(app.product_id);
        if (prod.length) {
          const { ensureWorkflowInstanceInTransaction, transitionWorkflowInTransaction } = await import('../services/workflow');
          
          // Ensure workflow instance exists within transaction
          const workflowInstance = await ensureWorkflowInstanceInTransaction(
            String(prod[0].key_slug),
            applicationId,
            req.user!.id,
            isAgentApplication,
            qr
          );
          
          // Only transition if not already SUBMITTED
          if (workflowInstance.current_state !== 'SUBMITTED') {
            transitionResult = await transitionWorkflowInTransaction(
              workflowInstance,
              'SUBMITTED',
              req.user!.id,
              req.user!.roles || [],
              qr,
              'submit'
            );
            console.log(`[WORKFLOW_TX] Successfully transitioned workflow for app ${applicationId} within transaction`);
          } else {
            console.log(`[WORKFLOW_TX] Workflow for app ${applicationId} already in SUBMITTED state`);
          }
        }
      } catch (wfErr) {
        console.error('[WORKFLOW_TX] Workflow transition failed within transaction:', wfErr);
        // Rollback will be handled by the outer try-catch
        throw wfErr;
      }

      // Commit transaction (includes both application status and workflow transition)
      await qr.commitTransaction();
      console.log(`[SUBMIT] Transaction committed successfully for app ${applicationId}`);

      // Fire post-commit notifications (backoffice email, generic per-state
      // client email, etc.) using the same helper that transitionWorkflow
      // invokes. transitionWorkflowInTransaction itself does no email work,
      // so the dispatch must happen here, after the outer commit.
      // Scheduled BEFORE the auto-transition setImmediate below so the
      // SUBMITTED notifications still go out even when an auto-transition
      // immediately moves the app to a subsequent state.
      if (transitionResult && productKey) {
        const _notifFrom = transitionResult.from;
        const _notifTo = transitionResult.to;
        const _notifProductKey = productKey;
        setImmediate(async () => {
          try {
            const { firePostTransitionNotifications } = await import('../services/workflow');
            await firePostTransitionNotifications({
              productKey: _notifProductKey,
              applicationId,
              fromState: _notifFrom,
              toState: _notifTo,
            });
          } catch (err) {
            console.error('[SUBMIT] Notification dispatch failed:', err);
          }
        });
      }

      // Audit log after successful transaction commit
      await audit({
        actorId: req.user!.id,
        action: 'application.submit',
        resourceType: 'application',
        resourceId: String(applicationId),
        applicationId: String(applicationId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { submitted: true },
      });

      // Generate signature documents (after workflow, before SFTP)
      if (productKey) {
        try {
          const { generateSignatureDocuments } = await import('../services/signatureDocuments');
          await generateSignatureDocuments(applicationId, productKey, data);
        } catch (docErr) {
          console.warn('[SIGNATURE_DOCS] Generation failed:', docErr);
          // Don't fail submission if document generation fails
        }
      }

      // Trigger document OCR for documents with triggerState = 'SUBMITTED' (e.g. bank_statement)
      setImmediate(async () => {
        try {
          const { triggerDocumentOcr } = await import('../services/documentOcrTrigger');
          await triggerDocumentOcr(applicationId, 'SUBMITTED');
        } catch (ocrErr) {
          console.warn('[SUBMIT] OCR trigger failed:', ocrErr);
        }
      });

      // Trigger the credit-check worker (fails closed: only enqueues when the
      // product form defines a creditCheck block and consent is granted).
      // Never runs inline — see docs/credit info/02-trigger-and-gating.md.
      setImmediate(async () => {
        try {
          const { triggerCreditCheck } = await import('../services/creditCheckTrigger');
          await triggerCreditCheck(applicationId, 'SUBMITTED');
        } catch (creditCheckErr) {
          console.warn('[SUBMIT] Credit check trigger failed:', creditCheckErr);
        }
      });

      // Run form-defined calculated fields (e.g. household expenses from Gross PIM)
      setImmediate(async () => {
        try {
          const { computeCalculatedFields } = await import('../services/calculatedFields');
          await computeCalculatedFields(applicationId, form, data.scalars);
        } catch (err) {
          console.warn('[SUBMIT] Calculated fields failed:', err);
        }
      });

      // Fire auto-transition after submit (e.g., VAF: SUBMITTED -> PENDING_CREDIT_APPROVAL)
      if (productKey) {
        const _productKeyForAutoTransition = productKey;
        setImmediate(async () => {
          try {
            const { attemptAutoTransition } = await import('../services/workflow');
            await attemptAutoTransition(_productKeyForAutoTransition, applicationId, 'system', ['admin', 'ops', 'system']);
          } catch (err) {
            console.error('[SUBMIT] Auto-transition check failed:', err);
          }
        });
      }

      // Trigger SFTP export asynchronously (after commit and workflow)
      try {
        const { queueSftpExport } = await import('../services/sftpExportProcessor');
        await queueSftpExport(String(applicationId));
      } catch (sftpErr) {
        console.warn('[SFTP] Export queuing failed:', sftpErr);
        // Don't fail the submission if SFTP export fails to queue
      }

      return res.json({ status: 'SUBMITTED', snapshot });
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  } catch (err) {
    console.error('[SUBMIT] Submission failed:', {
      applicationId,
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined
    });
    
    // Check if this is a validation error that should be surfaced
    if (err instanceof Error && err.message.includes('validation')) {
      return res.status(422).json({ 
        error: 'validation_failed', 
        message: err.message 
      });
    }
    
    return res.status(500).json({ error: 'submit_failed' });
  }
});

export default router;

// Convenience: drafts for current user (must be defined BEFORE :id route)
router.get('/drafts', requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const rows = await QApplications.getUserDraftApplications(userId);
    return res.json({ items: rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'drafts_failed' });
  }
});

// Get application details with product information and answers (for form editing)
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    
    // Get application with product information
    const appRows = await QApplications.getApplicationByIdWithProduct(applicationId);
    if (!appRows || appRows.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = appRows[0];
    
    // Load answers separately
    const answersRows = await QApplications.getApplicationAnswers(applicationId);
    
    // Convert answers array to flat object format
    const answersObj: Record<string, any> = {};
    for (const row of answersRows) {
      try {
        answersObj[row.field_key] = JSON.parse(row.field_value);
      } catch {
        answersObj[row.field_key] = row.field_value;
      }
    }
    
    await audit({
      actorId: String(req.user!.id),
      action: 'application.view',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });

    const correctionsLimit = await readCorrectionsLimit();

    return res.json({
      application: {
        id: app.id,
        userId: app.user_id,
        productId: app.product_id,
        productKey: app.productKey,  // Already in camelCase from query
        productName: app.productName, // Already in camelCase from query
        status: app.status,
        createdAt: app.created_at,
        updatedAt: app.updated_at,
        submittedAt: app.submitted_at,
        correctionCount: Number(app.correction_count ?? 0),
        correctionsLimit,
        cisNumber: app.cisNumber ?? null,
        answers: answersObj
      }
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'read_failed' });
  }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const userId = req.user!.id;
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const [items, totalRows] = await Promise.all([
      QApplications.listUserApplications(userId, status, offset, size),
      QApplications.countUserApplications(userId, status),
    ]);
    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;
    return res.json({ items, page, size, total, hasNext });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'search_failed' });
  }
});

