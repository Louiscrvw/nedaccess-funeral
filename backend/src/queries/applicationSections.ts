import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Get application section by application ID and section key
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param runner - Optional query runner for transactions
 * @returns Section row with id
 */
export async function getApplicationSection(
  applicationId: number | string,
  sectionKey: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM application_sections WHERE application_id = @0 AND section_key = @1',
    [applicationId, sectionKey],
    runner
  );
}

/**
 * Update application section data
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param data - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateApplicationSection(
  applicationId: number | string,
  sectionKey: string,
  data: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE application_sections SET data = @0, updated_at = GETUTCDATE() WHERE application_id = @1 AND section_key = @2',
    [data, applicationId, sectionKey],
    runner
  );
}

/**
 * Insert application section
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param data - Section data (JSON stringified)
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertApplicationSection(
  applicationId: number | string,
  sectionKey: string,
  data: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'INSERT INTO application_sections (application_id, section_key, data, created_at, updated_at) VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE())',
    [applicationId, sectionKey, data],
    runner
  );
}

/**
 * Get all section answers for an application
 * @param applicationId - Application ID
 * @param tableName - Table name (application_section_answers or agent_application_section_answers)
 * @returns Array of section_key and section_data rows
 */
export async function getApplicationSectionAnswers(applicationId: number, tableName: string = 'application_section_answers'): Promise<any[]> {
	return runQuery<any[]>(`SELECT section_key, section_data FROM ${tableName} WHERE application_id=@0`, [applicationId]);
}

/**
 * Get previous section data (for audit trail)
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @returns Section row with section_data
 */
export async function getPreviousSectionData(applicationId: number, sectionKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 section_data FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey]
	);
}

/**
 * Check if section answer exists
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @returns Section row with id if exists
 */
export async function checkSectionAnswerExists(applicationId: number, sectionKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 1 FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey]
	);
}

/**
 * Update section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionData - Section data (JSON stringified)
 * @returns Update result
 */
export async function updateSectionAnswer(applicationId: number, sectionKey: string, sectionData: string) {
	return runQuery<any>(
		'UPDATE application_section_answers SET section_data=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey, sectionData]
	);
}

/**
 * Insert section answer
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionData - Section data (JSON stringified)
 * @returns Insert result
 */
export async function insertSectionAnswer(applicationId: number, sectionKey: string, sectionData: string) {
	return runQuery<any>(
		'INSERT INTO application_section_answers (application_id, section_key, section_data) VALUES (@0, @1, @2)',
		[applicationId, sectionKey, sectionData]
	);
}

/**
 * Delete a section answer row.
 * Called by the hidden-field cleanup when a repeater section becomes hidden.
 */
export async function deleteSectionAnswer(
	applicationId: number | string,
	sectionKey: string,
	runner: QueryRunner
): Promise<void> {
	await runQuery<any>(
		'DELETE FROM application_section_answers WHERE application_id=@0 AND section_key=@1',
		[applicationId, sectionKey],
		runner
	);
}

/**
 * Upsert section answer (update if exists, insert if not)
 * @param applicationId - Application ID
 * @param sectionKey - Section key
 * @param sectionData - Section data (JSON stringified)
 * @returns Upsert result
 */
export async function upsertSectionAnswer(applicationId: number, sectionKey: string, sectionData: string) {
	const exists = await checkSectionAnswerExists(applicationId, sectionKey);
	if (exists && exists.length > 0) {
		return updateSectionAnswer(applicationId, sectionKey, sectionData);
	} else {
		return insertSectionAnswer(applicationId, sectionKey, sectionData);
	}
}

