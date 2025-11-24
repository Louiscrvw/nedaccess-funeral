import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get identity by user ID
 * @param userId - User ID
 * @returns Identity row with id
 */
export async function getIdentityByUserId(userId: string | number) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM identities WHERE user_id=@0',
    [userId]
  );
}

/**
 * Get identity by KYC session ID (all fields)
 * @param sessionId - KYC session ID
 * @returns Array of identity rows ordered by id DESC
 */
export async function getIdentityBySessionId(sessionId: number | string) {
  return runQuery<any>(
    'SELECT * FROM identities WHERE kyc_session_id=@0 ORDER BY id DESC',
    [sessionId]
  );
}

/**
 * Get identity by KYC session ID (formatted fields)
 * @param sessionId - KYC session ID
 * @returns Identity row with formatted field names (surname, first_names, id_type, etc.)
 */
export async function getIdentityFormattedBySessionId(sessionId: number | string) {
  return runQuery<any>(
    `SELECT TOP 1 last_name AS surname, first_name AS first_names, id_type, id_number, date_of_birth AS dob, nationality AS country, sex AS gender FROM identities WHERE kyc_session_id=@0`,
    [sessionId]
  );
}

