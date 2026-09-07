import { AppDataSource } from '../config/typeorm.ops';
import { workflow as QWorkflow, applications as QApplications } from '../queries';
import { readFileSync } from 'fs';
import path from 'path';
import { QueryRunner } from 'typeorm';
import { getIntegrationConfig } from './integrationConfig';

/**
 * Read the configurable global limit on how many times an application
 * may transition into PENDING_CORRECTION. Falls back to 3 when the
 * system_settings row is missing.
 */
async function getMaxCorrectionCycles(): Promise<number> {
  const raw = await getIntegrationConfig('max_correction_cycles', 3);
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 3;
}

type WorkflowDef = {
  initial: string;
  states: Array<{
    key: string;
    label?: string;
    editableBy?: string[];
    terminal?: boolean;
    transitions?: Array<{
      to: string;
      action?: string;
      when?: any;
      roles?: string[];
      /** Capability slug required in addition to role (checked fresh from DB). admin/super_admin bypass. */
      requiresCapability?: string;
    }>;
  }>;
};

async function loadFormJson(productKey: string): Promise<any> {
  // Load from compiled form_definitions table; fallback to filesystem for bootstrap
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const row = await QWorkflow.getLatestActiveFormSchemaByProductKey(productKey);
  if (row.length) return JSON.parse(row[0].json_schema);
  
  const formJsonByProductKey: Record<string, string> = {
    personal_loan: 'PersonalLoan.json',
    overdraft: 'Overdraft.json',
    funeral_cover: 'Funeral Cover.json',
    funeral_cover_tcs: 'Funeral Cover_TCS.json',
    funeral_fixed: 'FuneralFixed.json',
    life_cover: 'MyCover.json',
    vehicle_finance: 'VehicleFinance.json',
    casa_account: 'CASAACCOUNT.json',
  };
  const filename = formJsonByProductKey[productKey];
  if (filename) {
    const raw = readFileSync(path.join(process.cwd(), 'src', filename), 'utf8');
    return JSON.parse(raw);
  }

  throw new Error(`Product form not found: ${productKey}. KYC is no longer a product form.`);
}

export async function getWorkflowDefinition(productKey: string): Promise<WorkflowDef> {
  const form = await loadFormJson(productKey);
  const wf = form.workflow as WorkflowDef | undefined;
  if (!wf || !wf.initial || !Array.isArray(wf.states)) throw new Error(`Workflow not defined for product ${productKey}`);
  return wf;
}

export async function getOrInitWorkflowInstance(productKey: string, applicationId?: number, userId?: string, isAgentApplication?: boolean) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const existing = await QWorkflow.findWorkflowInstance(productKey, applicationId, userId);
  if (existing.length) return existing[0];
  const def = await getWorkflowDefinition(productKey);
  
  // For new workflow instances, check the actual application status
  // This handles cases where applications were submitted before workflow was properly integrated
  let initialState = def.initial;
  let actualUserId = userId;
  let actualIsAgentApp = isAgentApplication ?? false;
  
  if (applicationId) {
    try {
      // Always use unified applications table (agent and user applications are now unified)
      const statusRows = await QWorkflow.getApplicationStatusForWorkflowInit(applicationId);
      const appStatus = statusRows[0]?.status;
      
      // Extract user_id from application if not provided
      if (!actualUserId && statusRows[0]?.user_id) {
        actualUserId = String(statusRows[0].user_id);
      }
      
      // Determine if this is an agent application from the database
      if (statusRows[0]?.application_type) {
        actualIsAgentApp = statusRows[0].application_type === 'AGENT';
      }
      
      // If the application has a status that's a valid workflow state, use that
      if (appStatus && def.states.some(s => s.key === appStatus)) {
        initialState = appStatus;
        console.log(`[WORKFLOW] Syncing workflow instance to actual application status: ${appStatus} for app ${applicationId}`);
      }
    } catch (err) {
      console.warn(`[WORKFLOW] Failed to check application status for workflow init:`, err);
      // Continue with default initial state
    }
  }
  
  const result = await QWorkflow.insertWorkflowInstance({
    productKey,
    ...(applicationId !== undefined ? { applicationId } : {}),
    ...(actualUserId !== undefined ? { userId: actualUserId } : {}),
    currentState: initialState,
    isAgentApplication: actualIsAgentApp,
    contextJson: JSON.stringify({ createdAt: new Date().toISOString(), productKey }), // Initialize context
  });
  return result[0];
}

function findState(def: WorkflowDef, stateKey: string) {
  const s = def.states.find((x) => x.key === stateKey);
  if (!s) throw new Error(`Unknown state ${stateKey}`);
  return s;
}

async function evaluateSimpleWhen(cond: any, applicationId?: number): Promise<boolean> {
  if (!cond) return true;
  if (cond === 'always') return true;
  
  // Check if offer exists
  if (cond === 'has_offer' || cond?.has_offer === true) {
    if (!applicationId) return false;
    const { applications: QApplications } = await import('../queries');
    return await QApplications.hasCompleteOffer(applicationId);
  }
  
  // Resolve from applications answers if available
  if (applicationId) {
    // Prefer denormalized JSON if present; otherwise build from application_answers table
    let answers: any = {};
    try {
      const ans = await QWorkflow.getApplicationAnswersJson(applicationId);
      if (ans.length && typeof ans[0]?.answers_json === 'string') {
        answers = JSON.parse(ans[0].answers_json || '{}');
      } else {
        const rows = await QWorkflow.getApplicationAnswerFields(applicationId);
        const map: Record<string, any> = {};
        for (const r of rows) {
          try { map[r.field_key] = JSON.parse(r.field_value); } catch { map[r.field_key] = r.field_value; }
        }
        answers = map;
      }
    } catch {
      const rows = await QWorkflow.getApplicationAnswerFields(applicationId);
      const map: Record<string, any> = {};
      for (const r of rows) {
        try { map[r.field_key] = JSON.parse(r.field_value); } catch { map[r.field_key] = r.field_value; }
      }
      answers = map;
    }
    // Check flat key first (e.g., 'offer.user_decision'), then fall back to nested access
    let value = answers[cond.field];
    if (value === undefined) {
      // Fall back to nested access: answers['offer']['user_decision']
      value = cond.field.split('.').reduce((acc: any, k: string) => (acc ? acc[k] : undefined), answers);
    }
    if (cond.equals !== undefined) return value === cond.equals;
    if (Array.isArray(cond.in)) return cond.in.includes(value);
  }
  return false;
}

export async function transitionWorkflow(params: {
  productKey: string;
  applicationId?: number;
  userId?: string;
  actorId: string;
  actorRoles: string[];
  action?: string;
  to?: string;
  payload?: any;
  isAgentApplication?: boolean;
}) {
  console.log('[WORKFLOW_START]', {
    productKey: params.productKey,
    applicationId: params.applicationId,
    userId: params.userId,
    action: params.action,
    to: params.to,
    actorId: params.actorId,
    actorRoles: params.actorRoles,
    isAgentApplication: params.isAgentApplication
  });

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const isAgentApp = params.isAgentApplication || false;
    const rows = await QWorkflow.lockWorkflowInstance(
      params.productKey,
      params.applicationId,
      params.userId,
      qr
    );
    const instance = rows[0] ?? (await getOrInitWorkflowInstance(params.productKey, params.applicationId, params.userId, isAgentApp));
    const def = await getWorkflowDefinition(params.productKey);
    const state = findState(def, instance.current_state);

    console.log('[WORKFLOW_CURRENT_STATE]', {
      currentState: instance.current_state,
      stateLabel: state.label,
      editableBy: state.editableBy || [],
      availableTransitions: (state.transitions || []).map(t => ({
        to: t.to,
        action: t.action,
        hasCondition: !!t.when
      }))
    });

    // role guard
    const editableBy = state.editableBy ?? [];
    const roleAllowed = editableBy.length === 0 || params.actorRoles.some((r) => editableBy.includes(r));
    
    console.log('[WORKFLOW_ROLE_CHECK]', {
      editableBy,
      actorRoles: params.actorRoles,
      roleAllowed
    });
    
    if (!roleAllowed) {
      console.log('[WORKFLOW_ERROR] Role not allowed for this state');
      throw new Error('forbidden');
    }

    // pick transition
    const candidates = state.transitions || [];
    const t = candidates.find((tr) => (params.action && tr.action === params.action) || (params.to && tr.to === params.to));
    
    console.log('[WORKFLOW_TRANSITION_SEARCH]', {
      searchingFor: params.action ? `action=${params.action}` : `to=${params.to}`,
      found: !!t,
      candidateCount: candidates.length
    });
    
    if (!t) {
      console.log('[WORKFLOW_ERROR] No valid transition found');
      throw new Error('invalid_transition');
    }

    // Per-transition role guard (stricter than state-level editableBy)
    if (t.roles && t.roles.length > 0) {
      const transitionRoleAllowed = params.actorRoles.some((r) => t.roles!.includes(r));
      if (!transitionRoleAllowed) {
        console.log('[WORKFLOW_ERROR] Role not allowed for this transition', { required: t.roles, actorRoles: params.actorRoles });
        throw new Error('forbidden');
      }
    }

    // Capability guard: admin/super_admin bypass; integration_api treated as admin (its
    // scopes are checked at the route layer before reaching here).
    if (t.requiresCapability) {
      const isAdminActor = params.actorRoles.some((r) =>
        ['admin', 'super_admin', 'integration_api'].includes(r),
      );
      if (!isAdminActor) {
        const { adminCapabilities: QCapabilities } = await import('../queries');
        const hasCap = await QCapabilities.hasCapability(params.actorId, t.requiresCapability);
        if (!hasCap) {
          console.log('[WORKFLOW_ERROR] Missing required capability', {
            required: t.requiresCapability,
            actorId: params.actorId,
            actorRoles: params.actorRoles,
          });
          // Audit the blocked attempt (best-effort; uses separate logs DB so no tx interference)
          try {
            const { audit } = await import('../services/audit');
            await audit({
              actorId: String(params.actorId),
              action: 'application.approval.blocked',
              resourceType: 'application',
              resourceId: String(params.applicationId ?? ''),
              applicationId: params.applicationId ? String(params.applicationId) : null,
              ip: null,
              meta: {
                requiredCapability: t.requiresCapability,
                attemptedAction: t.action || params.action || params.to,
                actorRoles: params.actorRoles,
              },
            });
          } catch (auditErr) {
            console.warn('[WORKFLOW] Blocked-attempt audit write failed:', auditErr);
          }
          throw new Error('forbidden');
        }
      }
    }

    // condition
    if (t.when) {
      console.log('[WORKFLOW_CONDITION_CHECK]', {
        condition: t.when,
        applicationId: params.applicationId
      });
      
      const ok = await evaluateSimpleWhen(t.when, params.applicationId);
      
      console.log('[WORKFLOW_CONDITION_RESULT]', { passed: ok });
      
      if (!ok) {
        console.log('[WORKFLOW_ERROR] Transition condition not met');
        throw new Error('precondition_failed');
      }
    }

    // Corrections-limit guard (defence in depth for admin "flag for correction"
    // and any other path that drives an app into PENDING_CORRECTION).
    // The submit route also enforces this on the user/agent side.
    if (t.to === 'PENDING_CORRECTION' && params.applicationId) {
      const limit = await getMaxCorrectionCycles();
      const currentCount = await QApplications.getCorrectionCount(params.applicationId);
      if (currentCount >= limit) {
        console.warn('[WORKFLOW_CORRECTIONS_LIMIT] Blocking PENDING_CORRECTION transition', {
          applicationId: params.applicationId,
          currentCount,
          limit,
        });
        throw new Error('corrections_limit_exceeded');
      }
    }

    await QWorkflow.updateWorkflowInstanceState(instance.id, t.to, qr);
    await QWorkflow.insertWorkflowEvent(
      {
        instanceId: instance.id,
        fromState: state.key,
        toState: t.to,
        ...(t.action ? { action: t.action } : params.action ? { action: params.action } : {}),
        actorId: params.actorId,
        actorRolesJson: JSON.stringify(params.actorRoles),
        snapshotJson: JSON.stringify(params.payload ?? null),
      },
      qr
    );

    // optional mirror applications.status for reporting
    if (params.applicationId) {
      await QWorkflow.updateApplicationStatus(params.applicationId, t.to, qr, isAgentApp);
    }

    // Atomically bump the corrections counter when entering PENDING_CORRECTION
    if (params.applicationId && t.to === 'PENDING_CORRECTION') {
      await QApplications.incrementCorrectionCount(params.applicationId, qr);
      console.log('[WORKFLOW_CORRECTIONS_LIMIT] Incremented correction_count', {
        applicationId: params.applicationId,
      });
    }

    await qr.commitTransaction();

    console.log('[WORKFLOW_SUCCESS]', {
      from: state.key,
      to: t.to,
      applicationId: params.applicationId,
      instanceId: instance.id
    });

    // Post-commit notifications (single source of truth, also used by
    // transactional callers - see firePostTransitionNotifications).
    if (params.applicationId) {
      const _notifApplicationId = params.applicationId;
      const _notifNotes: string | undefined = typeof params.payload?.notes === 'string' ? params.payload.notes : undefined;
      const _notifAutoApproved = params.payload?.autoApproved === true;
      setImmediate(() => {
        firePostTransitionNotifications({
          productKey: params.productKey,
          applicationId: _notifApplicationId,
          fromState: state.key,
          toState: t.to,
          ...(_notifNotes !== undefined ? { notes: _notifNotes } : {}),
          ...(_notifAutoApproved ? { autoApproved: true } : {}),
        }).catch(err => console.error('[WORKFLOW] Notification dispatch failed:', err));
      });
    }

    // Trigger document OCR processing if configured (after commit, non-blocking)
    if (params.applicationId) {
      const { triggerDocumentOcr } = await import('./documentOcrTrigger');
      setImmediate(async () => {
        try {
          await triggerDocumentOcr(params.applicationId!, t.to);
        } catch (err) {
          console.error('[WORKFLOW] OCR trigger failed:', err);
          // Don't throw - OCR failures shouldn't affect workflow
        }
      });
    }

    // Attempt automatic transitions after successful transition (e.g., APPROVED -> OFFERED when has_offer)
    if (params.applicationId) {
      setImmediate(async () => {
        try {
          const autoResult = await attemptAutoTransition(
            params.productKey,
            params.applicationId!,
            params.actorId,
            params.actorRoles
          );
          if (autoResult.transitioned) {
            console.log(`[WORKFLOW] Auto-transitioned from ${autoResult.from} to ${autoResult.to} for app ${params.applicationId}`);
          }
        } catch (err) {
          console.error('[WORKFLOW] Auto-transition check failed:', err);
        }
      });
    }

    return { from: state.key, to: t.to };
  } catch (e) {
    console.log('[WORKFLOW_ERROR]', {
      error: e instanceof Error ? e.message : String(e),
      productKey: params.productKey,
      applicationId: params.applicationId
    });
    
    await qr.rollbackTransaction();
    throw e;
  } finally {
    await qr.release();
  }
}

export async function getWorkflowInstance(productKey: string, applicationId?: number, userId?: string) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const rows = await QWorkflow.findWorkflowInstance(productKey, applicationId, userId);
  return rows[0] ?? null;
}

export async function listWorkflowEvents(instanceId: number) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  return QWorkflow.listWorkflowEvents(instanceId);
}

export async function attemptAutoTransition(
  productKey: string,
  applicationId: number,
  actorId: string,
  actorRoles: string[]
): Promise<{ transitioned: boolean; to?: string; from?: string }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const instance = await getWorkflowInstance(productKey, applicationId);
  if (!instance) return { transitioned: false };

  const def = await getWorkflowDefinition(productKey);
  const state = findState(def, instance.current_state);
  const autoTransitions = (state.transitions || []).filter((t) => t.when && !t.action);
  for (const t of autoTransitions) {
    const ok = await evaluateSimpleWhen(t.when, applicationId);
    if (ok) {
      try {
        const r = await transitionWorkflow({ productKey, applicationId, actorId, actorRoles, to: t.to });
        return { transitioned: true, ...r };
      } catch (err) {
        // Log the error instead of silently ignoring
        console.error(`[WORKFLOW] Auto-transition to ${t.to} failed for app ${applicationId}:`, err);
        // Continue to next candidate
      }
    } else {
      // Log why condition failed
      console.log(`[WORKFLOW] Auto-transition condition not met for ${t.to}, applicationId: ${applicationId}, condition:`, t.when);
    }
  }
  return { transitioned: false };
}

/**
 * Fire all post-commit notifications for a workflow state transition.
 *
 * This is the single source of truth for "what emails go out when a workflow
 * reaches state X". It is called both by `transitionWorkflow` (the
 * non-transactional path, after its internal commit) and by transactional
 * callers (e.g. the user-facing submit route in
 * `routes/applications.submit.ts`) after they commit their outer transaction.
 *
 * Each notification runs inside its own try/catch so a failure in one does
 * not stop the others. The function never throws.
 */
export async function firePostTransitionNotifications(params: {
  productKey: string;
  applicationId: number;
  fromState: string;
  toState: string;
  notes?: string;
  /**
   * Set when a third-party integration (e.g. RPA/CDE) has declared this
   * application as auto-approved on its side. Suppresses the credit-team
   * "requires review" email for this PENDING_CREDIT_APPROVAL entry, since a
   * human reviewer is not expected to act on it.
   */
  autoApproved?: boolean;
}): Promise<void> {
  const { productKey, applicationId, fromState, toState, notes, autoApproved } = params;

  // Credit team notification when entering PENDING_CREDIT_APPROVAL
  // (skipped when the integration declared auto-approval — see `autoApproved` above)
  if (toState === 'PENDING_CREDIT_APPROVAL' && !autoApproved) {
    try {
      const { applications: QApplications } = await import('../queries');
      const appDetails = await QApplications.getApplicationForWorkflow(applicationId);

      if (appDetails && appDetails.length > 0) {
        const { identities: QIdentities, products: QProducts } = await import('../queries');
        const answersArray = await QApplications.getApplicationAnswers(applicationId);
        const answers: Record<string, any> = {};
        for (const ans of answersArray) {
          answers[ans.field_key] = ans.field_value;
        }
        const identity = await QIdentities.getIdentityByUserId(appDetails[0].user_id);
        const productRows = await QProducts.getProductById(appDetails[0].product_id);

        const clientName = identity.length
          ? `${identity[0].first_name} ${identity[0].last_name}`
          : 'Unknown Client';
        const requestedAmount = parseFloat(answers['loan_details.loan_amount'] || '0');
        const productName = productRows.length ? productRows[0].name : 'Personal Loan';

        const cdeDecision = answers['decision.status_admin'] as string | undefined;
        const cdeAmount = answers['decision.approved_amount']
          ? parseFloat(answers['decision.approved_amount'] as string)
          : undefined;

        const nedbankReferenceNumber = String(answers['loan_details.nedbank_reference_number'] ?? '');

        let agentName: string | undefined;
        let agentBranch: string | undefined;
        const agentId = appDetails[0].created_by_agent_id;
        if (agentId) {
          const {
            agentProfiles: QAgentProfiles,
            dropdownValues: QDropdownValues,
            users: QUsers,
          } = await import('../queries');
          const profile = await QAgentProfiles.getAgentProfileForPrefill(Number(agentId));
          const consultantName = String(profile['consultant_name'] ?? '').trim();
          if (consultantName) {
            agentName = consultantName;
          } else {
            const agentUsers = await QUsers.getUserForPrefill(agentId);
            if (agentUsers.length > 0) {
              const fullName = `${agentUsers[0].first_name || ''} ${agentUsers[0].last_name || ''}`.trim();
              agentName = fullName || agentUsers[0].email || undefined;
            }
          }

          const branchValue = String(profile['branch'] ?? '').trim();
          if (branchValue) {
            const branchMap = await QDropdownValues.getDropdownValueMapByCategory('branch');
            agentBranch = branchMap.get(branchValue) || branchValue;
          }
        }

        // Continue-class income verification flags (informational only — the application was
        // never bounced for these). Stored `flags` includes INFO-class messages too, which are
        // always prefixed "INFO:"; a CONTINUE_FLAGGED outcome never carries a BOUNCE flag by
        // construction, so filtering out the INFO prefix leaves exactly the continue-class set.
        let incomeVerificationFlags: string[] | undefined;
        try {
          const { incomeVerifications: QIncomeVerifications } = await import('../queries');
          const ivRows = await QIncomeVerifications.getByApplicationId(applicationId);
          if (ivRows.length > 0 && ivRows[0]!.outcome === 'CONTINUE_FLAGGED' && ivRows[0]!.flags) {
            const storedFlags: string[] = JSON.parse(ivRows[0]!.flags);
            const continueOnly = storedFlags.filter(f => !f.startsWith('INFO:'));
            if (continueOnly.length > 0) incomeVerificationFlags = continueOnly;
          }
        } catch (ivErr) {
          console.error('[WORKFLOW] Failed to load income verification flags for credit team email:', ivErr);
        }

        const { sendCreditTeamNotification } = await import('./creditTeamNotification');
        await sendCreditTeamNotification(appDetails[0].product_id, {
          applicationId,
          clientName,
          requestedAmount,
          productName,
          nedbankReferenceNumber,
          ...(cdeDecision ? { cdeDecision } : {}),
          ...(cdeAmount !== undefined ? { cdeRecommendedAmount: cdeAmount } : {}),
          ...(agentName ? { agentName } : {}),
          ...(agentBranch ? { agentBranch } : {}),
          ...(incomeVerificationFlags ? { incomeVerificationFlags } : {}),
        });
      }
    } catch (emailErr) {
      console.error('[WORKFLOW] Failed to send credit team notification:', emailErr);
    }
  } else if (toState === 'PENDING_CREDIT_APPROVAL' && autoApproved) {
    console.log(`[WORKFLOW] Credit team notification suppressed for app ${applicationId} (auto_approved by integration)`);
  }

  // Client approval notification when entering APPROVED
  if (toState === 'APPROVED') {
    try {
      const { applications: QApplications } = await import('../queries');
      const appDetails = await QApplications.getApplicationForWorkflow(applicationId);

      if (appDetails && appDetails.length > 0) {
        const { users: QUsers, identities: QIdentities } = await import('../queries');
        const user = await QUsers.getUserById(appDetails[0].user_id);
        const answersArray = await QApplications.getApplicationAnswers(applicationId);
        const answers: Record<string, any> = {};
        for (const ans of answersArray) {
          answers[ans.field_key] = ans.field_value;
        }
        const identity = await QIdentities.getIdentityByUserId(appDetails[0].user_id);
        const offer = await QApplications.getOfferFromApplication(applicationId);

        if (user && user.length > 0 && offer) {
          const clientName = identity.length
            ? `${identity[0].first_name} ${identity[0].last_name}`
            : 'Valued Client';

          const { shouldSendClientEmail } = await import('./featureFlags');
          if (await shouldSendClientEmail(user[0].email)) {
            const { sendClientApprovalNotification } = await import('./clientApprovalNotification');
            await sendClientApprovalNotification({
              applicationId,
              clientEmail: user[0].email,
              clientName,
              approvedAmount: offer.approved_amount ?? 0,
              requestedAmount: parseFloat(answers['loan_details.loan_amount'] || '0'),
              interestRate: offer.interest_rate ?? 0,
              loanTermMonths: offer.loan_term_months ?? 0,
              monthlyPayment: offer.monthly_payment ?? 0,
            });
            console.log(`[WORKFLOW] Sent client approval email for app ${applicationId}`);
          } else {
            console.log(`[WORKFLOW] Client approval email suppressed (default address or toggle off) for app ${applicationId}`);
          }
        }
      }
    } catch (emailErr) {
      console.error('[WORKFLOW] Failed to send client approval notification:', emailErr);
    }
  }

  // Backoffice submission notification (independent of client email settings)
  if (toState === 'SUBMITTED') {
    try {
      const { applications: QApplications, users: QUsers, products: QProducts } = await import('../queries');
      const appDetails = await QApplications.getApplicationForWorkflow(applicationId);

      if (appDetails && appDetails.length > 0) {
        const user = await QUsers.getUserById(appDetails[0].user_id);
        const productRows = await QProducts.getProductById(appDetails[0].product_id);

        const userEmail = user.length ? user[0].email : 'unknown';
        const productName = productRows.length ? productRows[0].name : 'Unknown Product';

        const { sendBackofficeSubmissionNotification } = await import('./backofficeSubmissionNotification');
        await sendBackofficeSubmissionNotification(appDetails[0].product_id, {
          applicationId,
          userEmail,
          productName,
        });
      }
    } catch (emailErr) {
      console.error('[WORKFLOW] Failed to send backoffice submission notification:', emailErr);
    }
  }

  // Generic per-state client email (driven by workflow definition + system settings)
  try {
    await sendWorkflowTransitionEmail({
      applicationId,
      fromState,
      toState,
      productKey,
      ...(notes !== undefined ? { notes } : {}),
    });
  } catch (err) {
    console.error('[WORKFLOW] Email notification failed:', err);
  }
}

/**
 * Send email notification for workflow state transitions
 */
async function sendWorkflowTransitionEmail(params: {
  applicationId: number;
  fromState: string;
  toState: string;
  productKey: string;
  notes?: string;
}): Promise<void> {
  const { applicationId, toState, productKey, notes } = params;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const { isClientEmailsEnabled, isDefaultClientEmail } = await import('./featureFlags');
    if (!(await isClientEmailsEnabled())) {
      console.log(`[WORKFLOW_EMAIL] Client emails suppressed by system setting (application ${applicationId}, state ${toState})`);
      return;
    }
    
    // Get application and user details
    const appRows = await QWorkflow.getApplicationUserEmailAndProduct(applicationId);
    
    if (!appRows.length || !appRows[0]?.email) {
      console.log(`[WORKFLOW_EMAIL] No user email found for application ${applicationId}`);
      return;
    }
    
    const { email, product_name: productName, application_type: applicationType } = appRows[0];

    if (await isDefaultClientEmail(email)) {
      console.log(`[WORKFLOW_EMAIL] Suppressing email to default address for application ${applicationId}`);
      return;
    }

    // OFFER_EXPIRED has bespoke routing: agent apps notify the agent only;
    // USER apps notify the client. This must run before shouldSuppressAgentClientEmail
    // which would otherwise suppress both.
    if (toState === 'OFFER_EXPIRED') {
      const emailModule = await import('./email');
      if (applicationType === 'AGENT') {
        const { users: QUsers } = await import('../queries');
        const agentContact = await QUsers.getAgentContactByApplicationId(applicationId);
        if (agentContact && agentContact.length > 0 && agentContact[0].email) {
          await emailModule.sendOfferExpiredAgent({
            email: agentContact[0].email,
            applicationId,
            productName: productName || productKey,
          });
          console.log(`[WORKFLOW_EMAIL] Sent OFFER_EXPIRED agent notification to ${agentContact[0].email} for app ${applicationId}`);
        } else {
          console.log(`[WORKFLOW_EMAIL] No agent email found for OFFER_EXPIRED app ${applicationId}`);
        }
      } else {
        if (await isDefaultClientEmail(email)) {
          console.log(`[WORKFLOW_EMAIL] Suppressing OFFER_EXPIRED email to default address for application ${applicationId}`);
        } else {
          await emailModule.sendOfferExpired({
            email,
            applicationId,
            productName: productName || productKey,
          });
          console.log(`[WORKFLOW_EMAIL] Sent OFFER_EXPIRED notification to ${email} for app ${applicationId}`);
        }
      }
      return;
    }

    // Suppress interim-status emails for agent-created applications on products
    // that have opted in to this rule (personal_loan, vehicle_finance).
    // APPROVED and COMPLETED/ONBOARDED are kept; all other states are suppressed.
    const { shouldSuppressAgentClientEmail } = await import('../constants/agentEmailSuppression');
    if (shouldSuppressAgentClientEmail(applicationType, productKey, toState)) {
      console.log(`[WORKFLOW_EMAIL] Suppressed email for agent application ${applicationId} on product ${productKey} (state ${toState})`);
      return;
    }
    
    // Import email functions dynamically to avoid circular dependencies
    const emailModule = await import('./email');
    
    // Send appropriate email based on target state
    switch (toState) {
      case 'SUBMITTED':
        await emailModule.sendApplicationSubmitted({
          email,
          applicationId,
          productName: productName || productKey,
          submittedAt: new Date().toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' }),
        });
        console.log(`[WORKFLOW_EMAIL] Sent SUBMITTED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'UNDER_REVIEW':
        await emailModule.sendApplicationUnderReview({
          email,
          applicationId,
          productName: productName || productKey,
        });
        console.log(`[WORKFLOW_EMAIL] Sent UNDER_REVIEW notification to ${email} for app ${applicationId}`);
        break;
        
      case 'APPROVED':
        // Get offer details from application_answers if available
        const { applications: QApplications } = await import('../queries');
        const approvedOffer = await QApplications.getOfferFromApplication(applicationId);
        
        const approvedData: any = {
          email,
          applicationId,
          productName: productName || productKey,
        };
        
        // Include loan terms if available
        if (approvedOffer?.interest_rate) approvedData.interestRate = approvedOffer.interest_rate.toString();
        if (approvedOffer?.monthly_payment) approvedData.monthlyPayment = `N$ ${approvedOffer.monthly_payment.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (approvedOffer?.approved_amount) approvedData.approvedAmount = `N$ ${approvedOffer.approved_amount.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (approvedOffer?.loan_term_months) approvedData.loanTerm = approvedOffer.loan_term_months.toString();
        if (notes) approvedData.adminNotes = notes;
        
        await emailModule.sendApplicationApproved(approvedData);
        console.log(`[WORKFLOW_EMAIL] Sent APPROVED notification to ${email} for app ${applicationId} with offer details`);
        break;
        
      case 'CREDIT_DECLINED':
        await emailModule.sendApplicationRejected({
          email,
          applicationId,
          productName: productName || productKey,
          rejectionReason: notes || 'Your application did not meet our requirements',
        });
        console.log(`[WORKFLOW_EMAIL] Sent CREDIT_DECLINED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'COMPLETED':
      case 'ONBOARDED':
        const completedData: any = {
          email,
          applicationId,
          productName: productName || productKey,
        };
        if (notes) completedData.adminNotes = notes;
        await emailModule.sendApplicationCompleted(completedData);
        console.log(`[WORKFLOW_EMAIL] Sent COMPLETED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'OFFERED':
        // Fetch offer details for structured email
        const { applications: QApps } = await import('../queries');
        const offer = await QApps.getOfferFromApplication(applicationId);
        
        const offerData: any = {
          email,
          applicationId,
          productName: productName || productKey,
        };
        if (offer?.approved_amount) {
          offerData.approvedAmount = `N$ ${Number(offer.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        if (offer?.interest_rate) {
          offerData.interestRate = offer.interest_rate.toString();
        }
        if (offer?.loan_term_months) {
          offerData.loanTerm = offer.loan_term_months.toString();
        }
        if (offer?.monthly_payment) {
          offerData.monthlyPayment = `N$ ${Number(offer.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        if (offer?.expires_at) {
          offerData.expiresAt = new Date(offer.expires_at).toLocaleDateString('en-NA', { 
            day: 'numeric', 
            month: 'long', 
            year: 'numeric' 
          });
        }
        await emailModule.sendOfferMade(offerData);
        console.log(`[WORKFLOW_EMAIL] Sent OFFERED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'ACCEPTED':
        // Fetch offer details for acceptance confirmation
        const { applications: QAppsAccepted } = await import('../queries');
        const acceptedOffer = await QAppsAccepted.getOfferFromApplication(applicationId);
        
        const acceptedData: any = {
          email,
          applicationId,
          productName: productName || productKey,
        };
        if (acceptedOffer?.approved_amount) {
          acceptedData.approvedAmount = `N$ ${Number(acceptedOffer.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        if (acceptedOffer?.interest_rate) {
          acceptedData.interestRate = acceptedOffer.interest_rate.toString();
        }
        if (acceptedOffer?.loan_term_months) {
          acceptedData.loanTerm = acceptedOffer.loan_term_months.toString();
        }
        if (acceptedOffer?.monthly_payment) {
          acceptedData.monthlyPayment = `N$ ${Number(acceptedOffer.monthly_payment).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        
        await emailModule.sendOfferAccepted(acceptedData);
        console.log(`[WORKFLOW_EMAIL] Sent ACCEPTED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'PENDING_CORRECTION':
        await emailModule.sendApplicationFlaggedForCorrection({
          email,
          applicationId,
          productName: productName || productKey,
          ...(notes ? { correctionNotes: notes } : {}),
        });
        console.log(`[WORKFLOW_EMAIL] Sent PENDING_CORRECTION notification to ${email} for app ${applicationId}`);
        break;

      case 'OFFER_REJECTED':
        await emailModule.sendOfferDeclined({
          email,
          applicationId,
          productName: productName || productKey,
        });
        console.log(`[WORKFLOW_EMAIL] Sent OFFER_REJECTED notification to ${email} for app ${applicationId}`);
        break;
        
      case 'PROCESSING':
        // Fetch offer details for processing notification
        const { applications: QAppsProcessing } = await import('../queries');
        const processingOffer = await QAppsProcessing.getOfferFromApplication(applicationId);
        
        const processingData: any = {
          email,
          applicationId,
          productName: productName || productKey,
        };
        if (processingOffer?.approved_amount) {
          processingData.approvedAmount = `N$ ${Number(processingOffer.approved_amount).toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        }
        
        await emailModule.sendApplicationProcessing(processingData);
        console.log(`[WORKFLOW_EMAIL] Sent PROCESSING notification to ${email} for app ${applicationId}`);
        break;
        
      default:
        // No email for other states
        console.log(`[WORKFLOW_EMAIL] No email template for state ${toState}`);
        break;
    }
  } catch (err) {
    console.error(`[WORKFLOW_EMAIL] Failed to send email for app ${applicationId} to state ${toState}:`, err);
    // Don't re-throw - email failures shouldn't block workflow
  }
}

/**
 * Ensure workflow instance exists within a transaction
 * Creates new instance if it doesn't exist, syncing with application status
 */
export async function ensureWorkflowInstanceInTransaction(
  productKey: string,
  applicationId: number,
  userId: string,
  isAgentApplication: boolean,
  qr: QueryRunner
) {
  // Try to find existing instance within transaction
  const existing = await QWorkflow.findWorkflowInstance(
    productKey,
    applicationId,
    userId,
    qr
  );
  
  if (existing.length) return existing[0];
  
  // Create new instance within transaction
  const def = await getWorkflowDefinition(productKey);
  
  // Check application status to determine initial state
  const app = await QWorkflow.getWorkflowCurrentStateByApplicationId(applicationId, qr);
  
  const initialState = app[0]?.current_state === 'SUBMITTED' 
    ? 'SUBMITTED' 
    : def.initial;
  
  const result = await QWorkflow.insertWorkflowInstance({
    productKey,
    applicationId,
    userId,
    currentState: initialState,
    isAgentApplication,
    contextJson: JSON.stringify({ 
      createdAt: new Date().toISOString(),
      productKey
    })
  }, qr);
  
  return result[0];
}

/**
 * Transition workflow state within a transaction
 * Validates transition is allowed and updates workflow state atomically
 */
export async function transitionWorkflowInTransaction(
  instance: any,
  toState: string,
  actorId: string,
  actorRoles: string[],
  qr: QueryRunner,
  action?: string
): Promise<{ from: string; to: string }> {
  // Capture from-state up-front; the caller needs it after commit to dispatch
  // post-commit notifications via firePostTransitionNotifications.
  const fromState: string = String(instance.current_state);

  // Validate transition is allowed (check workflow definition)
  const def = await getWorkflowDefinition(instance.product_key);
  const currentState = def.states.find((s: any) => s.key === fromState);
  
  if (!currentState) {
    throw new Error(`Invalid current state: ${fromState}`);
  }
  
  // Find matching transition
  const transition = currentState.transitions?.find(
    (t: any) => t.to === toState || (action && t.action === action)
  );
  
  if (!transition) {
    throw new Error(`Invalid transition from ${fromState} to ${toState}` + (action ? ` with action ${action}` : ''));
  }
  
  console.log(`[WORKFLOW_TX] Transitioning workflow instance ${instance.id}: ${fromState} → ${toState}`);

  // Corrections-limit guard within transaction
  if (toState === 'PENDING_CORRECTION' && instance.application_id) {
    const limit = await getMaxCorrectionCycles();
    const currentCount = await QApplications.getCorrectionCount(instance.application_id);
    if (currentCount >= limit) {
      console.warn('[WORKFLOW_TX_CORRECTIONS_LIMIT] Blocking PENDING_CORRECTION transition', {
        applicationId: instance.application_id,
        currentCount,
        limit,
      });
      throw new Error('corrections_limit_exceeded');
    }
  }

  // Update workflow state within transaction
  await QWorkflow.updateWorkflowInstanceState(
    instance.id,
    toState,
    qr
  );
  
  // Record transition event within transaction
  await QWorkflow.insertWorkflowEvent({
    instanceId: instance.id,
    fromState,
    toState,
    action: action || transition.action || 'transition',
    actorId,
    actorRolesJson: JSON.stringify(actorRoles),
    snapshotJson: JSON.stringify({ transitionedAt: new Date().toISOString() }),
  }, qr);

  // Atomically bump corrections counter when entering PENDING_CORRECTION
  if (toState === 'PENDING_CORRECTION' && instance.application_id) {
    await QApplications.incrementCorrectionCount(instance.application_id, qr);
    console.log('[WORKFLOW_TX_CORRECTIONS_LIMIT] Incremented correction_count', {
      applicationId: instance.application_id,
    });
  }

  // Stamp applications.submitted_at when this transition lands on SUBMITTED.
  // Mirrors what the non-transactional transitionWorkflow already does so the
  // submit path can never leave submitted_at NULL once the workflow records
  // the SUBMITTED state.
  if (instance.application_id) {
    await QWorkflow.stampSubmittedAtIfNeeded(instance.application_id, toState, qr);
  }

  console.log(`[WORKFLOW_TX] ✓ Successfully transitioned workflow instance ${instance.id}: ${fromState} → ${toState}`);

  return { from: fromState, to: toState };
}

// ─── Aggregated workflow state catalogue ──────────────────────────────────────

export interface WorkflowStateInfo {
  key: string;
  label: string;
}

let _cachedWorkflowStates: WorkflowStateInfo[] | null = null;

/**
 * Returns a deduplicated, insertion-ordered list of all workflow state keys
 * and their labels, aggregated across every product JSON definition.
 * Result is cached in-process after the first call.
 */
export function getAllWorkflowStates(): WorkflowStateInfo[] {
  if (_cachedWorkflowStates) return _cachedWorkflowStates;

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const productJsons: any[] = [
    require('../PersonalLoan.json'),
    require('../Funeral Cover.json'),
    require('../Funeral Cover_TCS.json'),
    require('../FuneralFixed.json'),
    require('../MyCover.json'),
    require('../CASAACCOUNT.json'),
    require('../VehicleFinance.json'),
  ];

  const seen = new Set<string>();
  const result: WorkflowStateInfo[] = [];

  for (const product of productJsons) {
    const states: Array<{ key: string; label?: string }> = product?.workflow?.states ?? [];
    for (const state of states) {
      if (state.key && !seen.has(state.key)) {
        seen.add(state.key);
        result.push({ key: state.key, label: state.label ?? state.key });
      }
    }
  }

  _cachedWorkflowStates = result;
  return result;
}
