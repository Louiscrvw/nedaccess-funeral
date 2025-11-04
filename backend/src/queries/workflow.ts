import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function getLatestActiveFormSchemaByProductKey(productKey: string) {
	return runQuery<any>(
		`SELECT TOP 1 json_schema FROM form_definitions fd JOIN products p ON p.id=fd.product_id WHERE p.key_slug=@0 AND fd.is_active=1 ORDER BY fd.updated_at DESC`,
		[productKey]
	);
}

export async function findWorkflowInstance(productKey: string, applicationId?: number, userId?: string) {
	return runQuery<any>(
		'SELECT TOP 1 * FROM workflow_instances WHERE product_key=@0 AND application_id ' +
			(applicationId ? '= @1' : 'IS NULL AND user_id=@1'),
		[productKey, applicationId ?? userId ?? null]
	);
}

export async function insertWorkflowInstance(params: {
	productKey: string;
	applicationId?: number;
	userId?: string;
	currentState: string;
}) {
	return runQuery<any>(
		'INSERT INTO workflow_instances (product_key, application_id, user_id, current_state) OUTPUT INSERTED.* VALUES (@0,@1,@2,@3)',
		[params.productKey, params.applicationId ?? null, params.userId ?? null, params.currentState]
	);
}

export async function lockWorkflowInstance(productKey: string, applicationId?: number, userId?: string, runner?: QueryRunner) {
	return runQuery<any>(
		'SELECT TOP 1 * FROM workflow_instances WITH (UPDLOCK, ROWLOCK) WHERE product_key=@0 AND application_id ' +
			(applicationId ? '= @1' : 'IS NULL AND user_id=@1'),
		[productKey, applicationId ?? userId ?? null],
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

export async function updateApplicationStatus(applicationId: number, toState: string, runner?: QueryRunner) {
	return runQuery<any>(
		'UPDATE applications SET status=@0, updated_at=GETUTCDATE() WHERE id=@1',
		[toState, applicationId],
		runner
	);
}

export async function listWorkflowEvents(instanceId: number) {
	return runQuery<any>('SELECT * FROM workflow_events WHERE workflow_instance_id=@0 ORDER BY id ASC', [instanceId]);
}


