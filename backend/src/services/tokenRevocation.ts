/**
 * Token Revocation Service
 * 
 * Provides server-side JWT token invalidation capabilities.
 * Tokens are added to a revocation list on logout or when manually invalidated.
 * The auth middleware checks this list to reject revoked tokens.
 * 
 * SECURITY: This addresses the vulnerability where cleared cookies don't
 * invalidate tokens that may have been captured by attackers.
 */

import { AppDataSource } from '../config/typeorm.ops';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';

export interface RevokedTokenInfo {
  tokenJti: string;
  userId: string;
  tokenType: 'access' | 'refresh';
  revokedAt: Date;
  expiresAt: Date;
  revocationReason?: string;
  revokedBy?: string;
  ipAddress?: string;
}

/**
 * Extract or generate JTI from a JWT token
 * If the token doesn't have a jti claim, generate one from the token signature
 */
export function getTokenJti(token: string): string | null {
  try {
    const decoded = jwt.decode(token) as any;
    if (!decoded) return null;
    
    // If token has jti claim, use it
    if (decoded.jti) {
      return decoded.jti;
    }
    
    // Otherwise, generate a deterministic ID from the token
    // Use the last part of the token (signature) hashed
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    
    const signature = parts[2];
    if (!signature) return null;
    
    return crypto.createHash('sha256').update(signature).digest('hex').substring(0, 32);
  } catch {
    return null;
  }
}

/**
 * Get token expiration time from JWT
 */
export function getTokenExpiration(token: string): Date | null {
  try {
    const decoded = jwt.decode(token) as any;
    if (!decoded || !decoded.exp) return null;
    return new Date(decoded.exp * 1000);
  } catch {
    return null;
  }
}

/**
 * Check if a token has been revoked
 * This is called on every authenticated request, so it must be fast
 */
export async function isTokenRevoked(token: string): Promise<boolean> {
  try {
    const jti = getTokenJti(token);
    if (!jti) return false; // Can't check without JTI
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const result = await AppDataSource.query(
      `SELECT TOP 1 id FROM revoked_tokens WHERE token_jti = @0`,
      [jti]
    );
    
    return result.length > 0;
  } catch (err) {
    console.error('[TOKEN_REVOCATION] Error checking token revocation:', err);
    // Fail open to avoid blocking legitimate users on DB errors
    // In high-security environments, you might want to fail closed instead
    return false;
  }
}

/**
 * Revoke a specific token
 */
export async function revokeToken(
  token: string,
  options: {
    userId: string;
    tokenType?: 'access' | 'refresh';
    reason?: string;
    revokedBy?: string;
    ipAddress?: string;
  }
): Promise<boolean> {
  try {
    const jti = getTokenJti(token);
    if (!jti) {
      console.warn('[TOKEN_REVOCATION] Cannot revoke token - no JTI');
      return false;
    }
    
    const expiresAt = getTokenExpiration(token);
    if (!expiresAt) {
      console.warn('[TOKEN_REVOCATION] Cannot revoke token - no expiration');
      return false;
    }
    
    // Skip if token is already expired
    if (expiresAt < new Date()) {
      console.log('[TOKEN_REVOCATION] Token already expired, skipping revocation');
      return true;
    }
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Use upsert pattern to handle duplicate JTIs
    await AppDataSource.query(
      `MERGE INTO revoked_tokens AS target
       USING (SELECT @0 AS token_jti) AS source
       ON target.token_jti = source.token_jti
       WHEN NOT MATCHED THEN
         INSERT (token_jti, user_id, token_type, revoked_at, expires_at, revocation_reason, revoked_by, ip_address)
         VALUES (@0, @1, @2, GETUTCDATE(), @3, @4, @5, @6);`,
      [
        jti,
        options.userId,
        options.tokenType || 'access',
        expiresAt,
        options.reason || null,
        options.revokedBy || null,
        options.ipAddress || null,
      ]
    );
    
    console.log('[TOKEN_REVOCATION] Token revoked:', {
      jti: jti.substring(0, 8) + '...',
      userId: options.userId,
      tokenType: options.tokenType,
      reason: options.reason,
    });
    
    return true;
  } catch (err) {
    console.error('[TOKEN_REVOCATION] Error revoking token:', err);
    return false;
  }
}

/**
 * Revoke all tokens for a user (e.g., on password change or security breach)
 * Note: This only affects tokens that have been added to the revocation list.
 * For a complete logout-everywhere, you need to also invalidate sessions.
 */
export async function revokeAllUserTokens(
  userId: string,
  options?: {
    reason?: string;
    revokedBy?: string;
    ipAddress?: string;
  }
): Promise<boolean> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // We can't revoke tokens we don't know about.
    // This function is a placeholder for future enhancement where we track all active tokens.
    // For now, log the intent.
    console.log('[TOKEN_REVOCATION] Revoke all tokens requested for user:', userId);
    
    // Record a marker entry that indicates all tokens before this time are revoked
    // This can be checked by comparing token iat with this timestamp
    await AppDataSource.query(
      `INSERT INTO revoked_tokens (token_jti, user_id, token_type, revoked_at, expires_at, revocation_reason, revoked_by, ip_address)
       VALUES (@0, @1, 'all', GETUTCDATE(), DATEADD(day, 30, GETUTCDATE()), @2, @3, @4)`,
      [
        `all_tokens_${userId}_${Date.now()}`,
        userId,
        options?.reason || 'revoke_all',
        options?.revokedBy || null,
        options?.ipAddress || null,
      ]
    );
    
    return true;
  } catch (err) {
    console.error('[TOKEN_REVOCATION] Error revoking all user tokens:', err);
    return false;
  }
}

/**
 * Clean up expired revoked tokens
 * Should be run periodically (e.g., daily) to prevent table bloat
 */
export async function cleanupExpiredRevokedTokens(): Promise<number> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const result = await AppDataSource.query(
      `DELETE FROM revoked_tokens WHERE expires_at < GETUTCDATE()`
    );
    
    const deletedCount = typeof result === 'number' ? result : (result?.rowsAffected || 0);
    
    if (deletedCount > 0) {
      console.log('[TOKEN_REVOCATION] Cleaned up expired tokens:', deletedCount);
    }
    
    return deletedCount;
  } catch (err) {
    console.error('[TOKEN_REVOCATION] Error cleaning up expired tokens:', err);
    return 0;
  }
}

