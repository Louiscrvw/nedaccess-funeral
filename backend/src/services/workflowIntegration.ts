/**
 * Workflow Integration Service
 * Helper functions for third-party integrations to properly transition applications through workflow
 */

import { transitionWorkflow } from './workflow';

export class WorkflowTransitionError extends Error {
  readonly currentState: string;
  readonly targetStatus: string;
  readonly validNextStates: string[];

  constructor(currentState: string, targetStatus: string, validNextStates: string[]) {
    super(
      `Invalid transition: Cannot move from ${currentState} to ${targetStatus}. ` +
        `Valid next states: ${validNextStates.join(', ') || 'none'}.`
    );
    this.name = 'WorkflowTransitionError';
    this.currentState = currentState;
    this.targetStatus = targetStatus;
    this.validNextStates = validNextStates;
  }
}

export interface StatusTransitionOptions {
  applicationId: number;
  targetStatus: string;
  actorId: string;
  productKey: string;
  notes?: string;
  force?: boolean; // Allow force mode for backward compatibility
  isAgentApplication?: boolean;
  /**
   * Declares that a third-party integration (RPA/CDE) has determined this
   * application should be auto-approved without human credit review. Only
   * meaningful when targetStatus is PENDING_CREDIT_APPROVAL — suppresses the
   * credit-team notification email and is persisted on the workflow event
   * for audit purposes. Route handlers are responsible for scope-gating this.
   */
  autoApproved?: boolean;
}

export interface StatusTransitionResult {
  success: boolean;
  fromState: string;
  toState: string;
  workflowInstanceId: number;
  message?: string;
  warnings?: string[];
}

/**
 * Map status to workflow action based on form definition
 * Infers the correct workflow action by examining the workflow definition
 */
async function inferWorkflowAction(
  productKey: string,
  currentState: string,
  targetStatus: string
): Promise<{ action?: string; to?: string } | null> {
  const { getWorkflowDefinition } = await import('./workflow');
  const def = await getWorkflowDefinition(productKey);

  // Find current state
  const state = def.states.find((s) => s.key === currentState);
  if (!state || !state.transitions) return null;

  // Find transition that leads to target status
  const transition = state.transitions.find((t) => t.to === targetStatus);
  if (!transition) return null;

  const result: { action?: string; to: string } = {
    to: transition.to,
  };
  if (transition.action) result.action = transition.action;
  return result;
}

/**
 * Transition application through workflow for integration API
 * This is the main entry point for third-party integrations to update application status
 * It ensures workflow instances stay synchronized and validates transitions
 */
export async function transitionApplicationStatus(
  options: StatusTransitionOptions
): Promise<StatusTransitionResult> {
  const {
    applicationId,
    targetStatus,
    actorId,
    productKey,
    notes,
    force = false,
    isAgentApplication = false,
    autoApproved = false,
  } = options;

  const warnings: string[] = [];

  try {
    // Get current workflow state
    const { getOrInitWorkflowInstance } = await import('./workflow');
    const instance = await getOrInitWorkflowInstance(
      productKey,
      applicationId,
      undefined,
      isAgentApplication
    );

    const currentState = instance.current_state;

    // Check if already in target state
    if (currentState === targetStatus) {
      return {
        success: true,
        fromState: currentState,
        toState: targetStatus,
        workflowInstanceId: instance.id,
        message: `Application already in ${targetStatus} state`,
      };
    }

    // Infer workflow action
    const transition = await inferWorkflowAction(productKey, currentState, targetStatus);

    if (!transition && !force) {
      // Provide helpful error message with valid next states
      const { getWorkflowDefinition } = await import('./workflow');
      const def = await getWorkflowDefinition(productKey);
      const state = def.states.find((s) => s.key === currentState);
      const validTransitions = state?.transitions?.map((t) => t.to) || [];

      throw new WorkflowTransitionError(currentState, targetStatus, validTransitions);
    }

    if (force) {
      // Force mode always bypasses the guarded workflow path (role/capability/condition
      // checks in transitionWorkflow), even when a matching transition exists in the
      // workflow definition. Without this, "force" only helped when no transition was
      // defined at all, so e.g. cancelling a draft application via the integration API
      // still hit the `editableBy: ['user','agent']` role guard on the APPLICATION state
      // and failed with "forbidden" despite force: true being set.
      warnings.push(
        `FORCED transition ${currentState} -> ${targetStatus} bypasses workflow validation. ` +
          `This may cause data inconsistencies.`
      );

      // Force update (fallback to old behavior with warning)
      const { applicationAnswers: QAnswers } = await import('../queries');

      await QAnswers.upsertApplicationAnswer(applicationId, 'app.status', JSON.stringify(targetStatus));

      // Manually update workflow instance (all queries must use qr to avoid deadlock)
      const { workflow: QWorkflow } = await import('../queries');
      const { AppDataSource } = await import('../config/typeorm.ops');
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      const qr = AppDataSource.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await QWorkflow.updateWorkflowInstanceState(instance.id, targetStatus, qr);
        
        // Update context_json to track force mode usage (use qr to stay in same transaction)
        await QWorkflow.updateWorkflowInstanceContextJson(
          instance.id,
          JSON.stringify({
            lastForceUpdate: new Date().toISOString(),
            forceUpdateCount: (instance.context_json ? JSON.parse(instance.context_json).forceUpdateCount || 0 : 0) + 1,
            notes,
          }),
          qr
        );
        
        await QWorkflow.insertWorkflowEvent(
          {
            instanceId: instance.id,
            fromState: currentState,
            toState: targetStatus,
            action: 'force_update',
            actorId,
            actorRolesJson: JSON.stringify(['integration_api']),
            snapshotJson: JSON.stringify({ notes, forced: true, ...(autoApproved ? { autoApproved: true } : {}) }),
          },
          qr
        );

        // Stamp applications.submitted_at when a force_update lands on
        // SUBMITTED. Belt-and-braces alongside the transactional path so even
        // forced integration-API transitions never leave submitted_at NULL.
        await QWorkflow.stampSubmittedAtIfNeeded(applicationId, targetStatus, qr);

        await qr.commitTransaction();
      } catch (err) {
        await qr.rollbackTransaction();
        throw err;
      } finally {
        await qr.release();
      }

      return {
        success: true,
        fromState: currentState,
        toState: targetStatus,
        workflowInstanceId: instance.id,
        warnings,
        message: `Forced transition completed with warnings`,
      };
    }

    // Use proper workflow transition
    const workflowOptions: any = {
      productKey,
      applicationId,
      actorId,
      actorRoles: ['integration_api', 'admin'], // Integration API acts as admin
      to: transition!.to,
      payload: { via: 'integration_api' },
      isAgentApplication,
    };
    if (transition!.action) workflowOptions.action = transition!.action;
    if (notes) workflowOptions.payload.notes = notes;
    if (autoApproved) workflowOptions.payload.autoApproved = true;
    await transitionWorkflow(workflowOptions);

    return {
      success: true,
      fromState: currentState,
      toState: targetStatus,
      workflowInstanceId: instance.id,
      message: `Successfully transitioned from ${currentState} to ${targetStatus}`,
    };
  } catch (err: any) {
    // Re-throw WorkflowTransitionError as-is so route handlers can return 400 with structured response
    if (err instanceof WorkflowTransitionError) {
      throw err;
    }
    throw new Error(`Workflow transition failed: ${err.message}`);
  }
}
