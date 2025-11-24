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

