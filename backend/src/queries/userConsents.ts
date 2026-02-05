import { runQuery } from './base';
import type { QueryRunner } from 'typeorm';

export interface UserConsentRow {
  id: number;
  user_id: number;
  consent_type: string;
  consent_given: boolean;
  consent_version: string | null;
  consented_at: Date;
  withdrawn_at: Date | null;
  ip_address: string | null;
  user_agent: string | null;
  notes: string | null;
}

/**
 * Get all consents for a user
 */
export async function getUserConsents(userId: string | number): Promise<UserConsentRow[]> {
  return runQuery<UserConsentRow[]>(
    `SELECT * FROM user_consents WHERE user_id = @0 ORDER BY consented_at DESC`,
    [userId]
  );
}

/**
 * Get the latest active consent for a specific consent type
 */
export async function getActiveConsent(userId: string | number, consentType: string): Promise<UserConsentRow | null> {
  const result = await runQuery<UserConsentRow[]>(
    `SELECT TOP 1 * FROM user_consents 
     WHERE user_id = @0 AND consent_type = @1 AND withdrawn_at IS NULL 
     ORDER BY consented_at DESC`,
    [userId, consentType]
  );
  return result.length > 0 ? (result[0] ?? null) : null;
}

/**
 * Check if user has active consent for a specific type
 */
export async function hasConsent(userId: string | number, consentType: string): Promise<boolean> {
  const result = await runQuery<Array<{ count: number }>>(
    `SELECT COUNT(*) as count FROM user_consents 
     WHERE user_id = @0 AND consent_type = @1 AND consent_given = 1 AND withdrawn_at IS NULL`,
    [userId, consentType]
  );
  return result.length > 0 && (result[0]?.count ?? 0) > 0;
}

/**
 * Create a new consent record
 */
export async function createConsent(params: {
  userId: string | number;
  consentType: string;
  consentGiven: boolean;
  consentVersion?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  notes?: string | null;
  queryRunner?: QueryRunner;
}): Promise<void> {
  await runQuery<void>(
    `INSERT INTO user_consents (user_id, consent_type, consent_given, consent_version, ip_address, user_agent, notes)
     VALUES (@0, @1, @2, @3, @4, @5, @6)`,
    [
      params.userId,
      params.consentType,
      params.consentGiven ? 1 : 0,
      params.consentVersion || null,
      params.ipAddress || null,
      params.userAgent || null,
      params.notes || null,
    ],
    params.queryRunner
  );
}

/**
 * Withdraw a consent (mark as withdrawn)
 */
export async function withdrawConsent(userId: string | number, consentType: string): Promise<void> {
  await runQuery<void>(
    `UPDATE user_consents 
     SET withdrawn_at = GETUTCDATE() 
     WHERE user_id = @0 AND consent_type = @1 AND withdrawn_at IS NULL`,
    [userId, consentType]
  );
}

/**
 * Get all active consents for a user (not withdrawn)
 */
export async function getActiveConsents(userId: string | number): Promise<UserConsentRow[]> {
  return runQuery<UserConsentRow[]>(
    `SELECT * FROM user_consents 
     WHERE user_id = @0 AND withdrawn_at IS NULL 
     ORDER BY consented_at DESC`,
    [userId]
  );
}
