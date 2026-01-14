import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Check if user address exists
 * @param userId - User ID
 * @param kind - Address kind (e.g., 'RESIDENTIAL')
 * @param runner - Optional query runner for transactions
 * @returns Address row if exists
 */
export async function getUserAddressExists(
  userId: number | string,
  kind: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'SELECT TOP 1 1 FROM user_addresses WHERE user_id=@0 AND kind=@1',
    [userId, kind],
    runner
  );
}

/**
 * Update user address
 * @param userId - User ID
 * @param kind - Address kind
 * @param line1 - Address line 1
 * @param runner - Optional query runner for transactions
 * @returns Updated row count
 */
export async function updateUserAddress(
  userId: number | string,
  kind: string,
  line1: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE user_addresses SET line1=@2, updated_at=GETUTCDATE() WHERE user_id=@0 AND kind=@1',
    [userId, kind, line1],
    runner
  );
}

/**
 * Insert user address
 * @param userId - User ID
 * @param kind - Address kind
 * @param line1 - Address line 1
 * @param city - City (optional)
 * @param country - Country (optional)
 * @param isPrimary - Whether this is primary address
 * @param runner - Optional query runner for transactions
 * @returns Inserted row
 */
export async function insertUserAddress(
  userId: number | string,
  kind: string,
  line1: string,
  city?: string | null,
  country?: string | null,
  isPrimary: boolean = false,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'INSERT INTO user_addresses (user_id, kind, line1, city, country, is_primary) VALUES (@0, @1, @2, @3, @4, @5)',
    [userId, kind, line1, city ?? null, country ?? null, isPrimary ? 1 : 0],
    runner
  );
}

/**
 * Get user profile (legacy user_profiles table)
 */
export async function getUserProfile(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 * FROM user_profiles WHERE user_id=@0',
		[userId]
	);
}

