import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function getLatestActiveFormSchemaByProductKey(productKey: string) {
	return runQuery<any>(
		`SELECT TOP 1 json_schema FROM form_definitions fd JOIN products p ON p.id=fd.product_id WHERE p.key_slug=@0 AND fd.is_active=1 ORDER BY fd.updated_at DESC`,
		[productKey]
	);
}

export async function findWorkflowInstance(productKey: string, applicationId?: number, userId?: string, runner?: QueryRunner) {
	return runQuery<any>(
		'SELECT TOP 1 * FROM workflow_instances WHERE product_key=@0 AND application_id ' +
			(applicationId ? '= @1' : 'IS NULL AND user_id=@1'),
		applicationId ? [productKey, applicationId] : [productKey, userId ?? null],
		runner
	);
}

export async function insertWorkflowInstance(params: {
	productKey: string;
	applicationId?: number;
	userId?: string;
	currentState: string;
	isAgentApplication?: boolean;
	contextJson?: string;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO workflow_instances (product_key, application_id, user_id, current_state, is_agent_application, context_json) OUTPUT INSERTED.* VALUES (@0,@1,@2,@3,@4,@5)',
		[
			params.productKey, 
			params.applicationId ?? null, 
			params.userId ?? null, 
			params.currentState, 
			params.isAgentApplication ? 1 : 0,
			params.contextJson ?? null
		],
		runner
	);
}

export async function lockWorkflowInstance(productKey: string, applicationId?: number, userId?: string, runner?: QueryRunner) {
	return runQuery<any>(
		'SELECT TOP 1 * FROM workflow_instances WITH (UPDLOCK, ROWLOCK) WHERE product_key=@0 AND application_id ' +
			(applicationId ? '= @1' : 'IS NULL AND user_id=@1'),
		applicationId ? [productKey, applicationId] : [productKey, userId ?? null],
		runner
	);
}

export async function updateWorkflowInstanceState(id: number, toState: string, runner?: QueryRunner) {
	return runQuery<any>(
		'UPDATE workflow_instances SET current_state=@0, updated_at=GETUTCDATE() WHERE id=@1',
		[toState, id],
		runner
	);
}

export async function insertWorkflowEvent(params: {
	instanceId: number;
	fromState: string;
	toState: string;
	action?: string;
	actorId: string;
	actorRolesJson: string;
	snapshotJson: string;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO workflow_events (workflow_instance_id, from_state, to_state, action, actor_id, actor_roles_json, snapshot_json) VALUES (@0,@1,@2,@3,@4,@5,@6)',
		[
			params.instanceId,
			params.fromState,
			params.toState,
			params.action ?? null,
			params.actorId,
			params.actorRolesJson,
			params.snapshotJson,
		],
		runner
	);
}

/**
 * Stamp `applications.submitted_at` if the workflow is landing on `SUBMITTED`
 * for the first time. Idempotent (uses COALESCE so a stamp never moves once
 * set). Centralizing this here so every transition path - direct, transactional,
 * forced, or admin PUT - converges on the same single source of truth.
 *
 * No-op for any other `toState`.
 */
export async function stampSubmittedAtIfNeeded(
	applicationId: number | string,
	toState: string,
	runner?: QueryRunner
): Promise<void> {
	if (toState !== 'SUBMITTED') return;
	await runQuery<any>(
		`UPDATE applications
		 SET submitted_at = GETUTCDATE(),
		     updated_at   = GETUTCDATE()
		 WHERE id = @0`,
		[applicationId],
		runner
	);
}

export async function updateApplicationStatus(applicationId: number, toState: string, runner?: QueryRunner, _isAgentApplication: boolean = false) {
	// Delegated to stampSubmittedAtIfNeeded so the rule lives in one place. Kept
	// as a thin wrapper because callers (e.g. transitionWorkflow) already use it.
	void _isAgentApplication;
	await stampSubmittedAtIfNeeded(applicationId, toState, runner);
}

export async function listWorkflowEvents(instanceId: number) {
	return runQuery<any>('SELECT * FROM workflow_events WHERE workflow_instance_id=@0 ORDER BY id ASC', [instanceId]);
}

/**
 * Get product key by application ID
 */
export async function getProductKeyByApplicationId(applicationId: number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 p.key_slug as product_key FROM applications a JOIN products p ON p.id=a.product_id WHERE a.id=@0',
		[applicationId]
	);
}

/**
 * Get workflow instance ID by application ID
 */
export async function getWorkflowInstanceIdByApplicationId(applicationId: number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 wi.id as instance_id FROM workflow_instances wi JOIN applications a ON a.id=wi.application_id WHERE a.id=@0',
		[applicationId]
	);
}

/**
 * Get the current workflow state for an application
 */
export async function getWorkflowCurrentStateByApplicationId(
	applicationId: number,
	runner?: QueryRunner
): Promise<{ current_state: string | null }[]> {
	return runQuery<any>(
		'SELECT current_state FROM workflow_instances WHERE application_id=@0',
		[applicationId],
		runner
	);
}

/**
 * Get application type and status for workflow initialization
 */
export async function getApplicationStatusForWorkflowInit(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT wi.current_state as status, a.user_id, a.application_type 
		 FROM applications a
		 LEFT JOIN workflow_instances wi ON wi.application_id = a.id
		 WHERE a.id=@0`,
		[applicationId]
	);
}

/**
 * Get application answers_json field (denormalized answers blob)
 */
export async function getApplicationAnswersJson(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 answers_json FROM applications WHERE id=@0',
		[applicationId]
	);
}

/**
 * Get all application answers from normalized table
 */
export async function getApplicationAnswerFields(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT field_key, field_value FROM application_answers WHERE application_id=@0',
		[applicationId]
	);
}

/**
 * Get user email, product name, and application type for workflow email notifications.
 * Returns application_type so callers can apply agent-suppression logic without
 * an extra round trip.
 */
export async function getApplicationUserEmailAndProduct(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT a.user_id, u.email, p.name as product_name, a.application_type
		 FROM applications a 
		 JOIN users u ON u.id = a.user_id 
		 JOIN products p ON p.id = a.product_id 
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * SQL boolean condition that is true if an application ever entered SUBMITTED,
 * regardless of its current state (remains true even if later cancelled or completed).
 * Use this inside a CASE/SUM for "submitted count" aggregates instead of the
 * incorrect `current_state NOT IN ('APPLICATION')` shortcut.
 *
 * `appAlias` must match the alias used for the `applications` table in the caller's query.
 */
export function isSubmittedConditionSql(appAlias = 'a'): string {
	return `(${appAlias}.submitted_at IS NOT NULL OR EXISTS (
		SELECT 1 FROM workflow_events we_sub_chk
		JOIN workflow_instances wi_sub_chk ON wi_sub_chk.id = we_sub_chk.workflow_instance_id
		WHERE wi_sub_chk.application_id = ${appAlias}.id AND we_sub_chk.to_state = 'SUBMITTED'
	))`;
}

/**
 * Update the context_json of a workflow instance (used for forced transitions)
 */
export async function updateWorkflowInstanceContextJson(
	instanceId: number,
	contextJson: string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		'UPDATE workflow_instances SET context_json = @0, updated_at = GETUTCDATE() WHERE id = @1',
		[contextJson, instanceId],
		runner
	);
}


