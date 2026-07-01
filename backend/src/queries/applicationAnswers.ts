import type { QueryRunner } from 'typeorm';
import { runQuery, withTransaction } from './base';

/**
 * Get application answer by field key
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @returns Answer rows matching the field key
 */
export async function getApplicationAnswer(applicationId: number, fieldKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}

/**
 * Update application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - New field value (JSON string)
 * @returns Update result
 */
export async function updateApplicationAnswer(applicationId: number, fieldKey: string, fieldValue: string) {
	return runQuery<any>(
		'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey, fieldValue]
	);
}

/**
 * Insert application answer
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON string)
 * @returns Insert result
 */
export async function insertApplicationAnswer(applicationId: number, fieldKey: string, fieldValue: string) {
	return runQuery<any>(
		'INSERT INTO application_answers (application_id, field_key, field_value, created_at, updated_at) VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE())',
		[applicationId, fieldKey, fieldValue]
	);
}

/**
 * Upsert application answer (update if exists, insert if not)
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @param fieldValue - Field value (JSON string)
 * @returns Upsert result
 */
export async function upsertApplicationAnswer(applicationId: number, fieldKey: string, fieldValue: string) {
	const exists = await getApplicationAnswer(applicationId, fieldKey);
	if (exists && exists.length > 0) {
		return updateApplicationAnswer(applicationId, fieldKey, fieldValue);
	} else {
		return insertApplicationAnswer(applicationId, fieldKey, fieldValue);
	}
}

/**
 * Get all application answers for an application
 */
export async function getAllApplicationAnswers(applicationId: number | string): Promise<Array<{ field_key: string; field_value: string }>> {
	return runQuery<any>(
		'SELECT field_key, field_value FROM application_answers WHERE application_id=@0',
		[applicationId]
	);
}

/**
 * Bulk upsert multiple application answers in a single transaction
 */
export async function bulkUpsertApplicationAnswers(
	applicationId: number,
	answers: Array<{ key: string; value: string }>
): Promise<void> {
	await withTransaction(async (runner: QueryRunner) => {
		for (const { key, value } of answers) {
			const exists = await runner.query(
				'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
				[applicationId, key]
			);
			if (exists && exists.length > 0) {
				await runner.query(
					'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
					[applicationId, key, value]
				);
			} else {
				await runner.query(
					'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
					[applicationId, key, value]
				);
			}
		}
	});
}

/**
 * Get application answer by ID (for update)
 */
export async function getApplicationAnswerById(applicationId: number, fieldKey: string): Promise<{ id: number }[]> {
	return runQuery<{ id: number }[]>(
		'SELECT TOP 1 id FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}

/**
 * Get all scalar answers for an application
 * @param applicationId - Application ID
 * @param tableName - Optional table name (defaults to 'application_answers')
 * @returns Array of field_key and field_value rows
 */
export async function getApplicationScalarAnswers(applicationId: number, tableName: string = 'application_answers'): Promise<any[]> {
	return runQuery<any[]>(`SELECT field_key, field_value FROM ${tableName} WHERE application_id=@0`, [applicationId]);
}

/**
 * Get application documents
 * @param applicationId - Application ID
 * @param tableName - Documents table name
 * @returns Array of document rows
 */
export async function getApplicationDocuments(applicationId: number, tableName: string = 'application_documents'): Promise<any[]> {
	return runQuery<any[]>(`SELECT doc_key, mime_type, size_bytes FROM ${tableName} WHERE application_id=@0`, [applicationId]);
}

/**
 * Check if application answer exists
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @returns Answer row with id if exists
 */
export async function checkApplicationAnswerExists(applicationId: number, fieldKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}

/**
 * Update application answer by ID
 * @param answerId - Answer ID
 * @param fieldValue - New field value
 * @returns Update result
 */
export async function updateApplicationAnswerById(answerId: number, fieldValue: string) {
	return runQuery<any>(
		'UPDATE application_answers SET field_value=@0 WHERE id=@1',
		[fieldValue, answerId]
	);
}

/**
 * Get previous answer value (for audit trail)
 * @param applicationId - Application ID
 * @param fieldKey - Field key
 * @returns Answer row with field_value
 */
export async function getPreviousAnswerValue(applicationId: number, fieldKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 field_value FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}
