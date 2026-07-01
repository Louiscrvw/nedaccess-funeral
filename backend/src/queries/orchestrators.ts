import { runQuery } from './base';

/**
 * Get api_metadata from applications or agent_applications table
 */
export async function getApplicationApiMetadata(
	applicationId: number,
	isAgentApplication: boolean
): Promise<any[]> {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	return runQuery<any[]>(
		`SELECT api_metadata FROM ${tableName} WHERE id = @0`,
		[applicationId]
	);
}

/**
 * Update api_metadata on applications or agent_applications table
 */
export async function updateApplicationApiMetadata(
	applicationId: number,
	isAgentApplication: boolean,
	metadataJson: string
): Promise<void> {
	const tableName = isAgentApplication ? 'agent_applications' : 'applications';
	await runQuery<void>(
		`UPDATE ${tableName} SET api_metadata = @0 WHERE id = @1`,
		[metadataJson, applicationId]
	);
}
