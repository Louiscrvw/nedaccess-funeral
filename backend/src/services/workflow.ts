import { AppDataSource } from '../config/typeorm.ops';
import { workflow as QWorkflow } from '../queries';
import { readFileSync } from 'fs';
import path from 'path';

type WorkflowDef = {
  initial: string;
  states: Array<{
    key: string;
    label?: string;
    editableBy?: string[];
    terminal?: boolean;
    transitions?: Array<{ to: string; action?: string; when?: any }>;
  }>;
};

async function loadFormJson(productKey: string): Promise<any> {
  // Load from compiled form_definitions table; fallback to filesystem for bootstrap
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const row = await QWorkflow.getLatestActiveFormSchemaByProductKey(productKey);
  if (row.length) return JSON.parse(row[0].json_schema);
  
  // Filesystem fallback for known products only
  if (productKey === 'personal_loan') {
    const raw = readFileSync(path.join(process.cwd(), 'src', 'PersonalLoan.json'), 'utf8');
    return JSON.parse(raw);
  } else if (productKey === 'funeral_cover') {
    const raw = readFileSync(path.join(process.cwd(), 'src', 'FuneralCover.json'), 'utf8');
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

export async function getOrInitWorkflowInstance(productKey: string, applicationId?: number, userId?: string) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const existing = await QWorkflow.findWorkflowInstance(productKey, applicationId, userId);
  if (existing.length) return existing[0];
  const def = await getWorkflowDefinition(productKey);
  const result = await QWorkflow.insertWorkflowInstance({
    productKey,
    ...(applicationId !== undefined ? { applicationId } : {}),
    ...(userId !== undefined ? { userId } : {}),
    currentState: def.initial,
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
  // Resolve from applications answers if available
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  if (applicationId) {
    // Prefer denormalized JSON if present; otherwise build from application_answers table
    let answers: any = {};
    try {
      const ans = await AppDataSource.query('SELECT TOP 1 answers_json FROM applications WHERE id=@0', [applicationId]);
      if (ans.length && typeof ans[0]?.answers_json === 'string') {
        answers = JSON.parse(ans[0].answers_json || '{}');
      } else {
        const rows = await AppDataSource.query('SELECT field_key, field_value FROM application_answers WHERE application_id=@0', [applicationId]);
        const map: Record<string, any> = {};
        for (const r of rows) {
          try { map[r.field_key] = JSON.parse(r.field_value); } catch { map[r.field_key] = r.field_value; }
        }
        answers = map;
      }
    } catch {
      const rows = await AppDataSource.query('SELECT field_key, field_value FROM application_answers WHERE application_id=@0', [applicationId]);
      const map: Record<string, any> = {};
      for (const r of rows) {
        try { map[r.field_key] = JSON.parse(r.field_value); } catch { map[r.field_key] = r.field_value; }
      }
      answers = map;
    }
    const value = cond.field.split('.').reduce((acc: any, k: string) => (acc ? acc[k] : undefined), answers);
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
}) {
  console.log('[WORKFLOW_START]', {
    productKey: params.productKey,
    applicationId: params.applicationId,
    userId: params.userId,
    action: params.action,
    to: params.to,
    actorId: params.actorId,
    actorRoles: params.actorRoles
  });

  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  await qr.startTransaction();
  try {
    const rows = await QWorkflow.lockWorkflowInstance(
      params.productKey,
      params.applicationId,
      params.userId,
      qr
    );
    const instance = rows[0] ?? (await getOrInitWorkflowInstance(params.productKey, params.applicationId, params.userId));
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
      await QWorkflow.updateApplicationStatus(params.applicationId, t.to, qr);
    }

    await qr.commitTransaction();

    console.log('[WORKFLOW_SUCCESS]', {
      from: state.key,
      to: t.to,
      applicationId: params.applicationId,
      instanceId: instance.id
    });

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
      } catch {
        // ignore and continue to next candidate
      }
    }
  }
  return { transitioned: false };
}


