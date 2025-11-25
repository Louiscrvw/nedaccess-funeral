import { runQuery } from './base';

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
		'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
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

