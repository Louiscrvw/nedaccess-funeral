import { AppDataSource } from '../config/typeorm.ops';

/**
 * Cleanup Service for Old KYC Sessions and Expired Tokens
 * 
 * This service handles periodic cleanup of:
 * - Old KYC sessions (older than configured days, or expired)
 * - Expired email verification tokens
 */

export interface CleanupResult {
  kycSessions: {
    expired: number;
    old: number;
    failed: number;
  };
  expiredTokens: {
    emailVerification: number;
  };
  errors: Array<{
    type: string;
    error: string;
  }>;
}

/**
 * Clean up old KYC sessions and expired tokens
 * @param maxKycAgeDays - Maximum age in days for KYC sessions (default: 90)
 */
export async function cleanupOldKycAndTokens(maxKycAgeDays: number = 90): Promise<CleanupResult> {
  const result: CleanupResult = {
    kycSessions: {
      expired: 0,
      old: 0,
      failed: 0,
    },
    expiredTokens: {
      emailVerification: 0,
    },
    errors: [],
  };

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Clean up expired KYC sessions
    try {
      const expiredResult = await AppDataSource.query(`
        UPDATE kyc_sessions 
        SET status = 'FAILED' 
        WHERE status IN ('CREATED', 'PENDING', 'PROCESSING') 
          AND expires_at IS NOT NULL 
          AND expires_at <= GETUTCDATE()
      `);
      // SQL Server returns rowCount directly as a number
      result.kycSessions.expired = typeof expiredResult === 'number' ? expiredResult : (expiredResult?.rowsAffected || expiredResult?.affected || 0);
      console.log(`[CLEANUP] Marked ${result.kycSessions.expired} expired KYC sessions as FAILED`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push({ type: 'kyc_expired', error: errorMessage });
      console.error('[CLEANUP] Failed to clean up expired KYC sessions:', error);
    }

    // Clean up old completed/failed KYC sessions (older than maxKycAgeDays)
    try {
      const oldDate = new Date(Date.now() - maxKycAgeDays * 24 * 60 * 60 * 1000);
      
      // First, get count of old sessions for logging
      const [countResult] = await AppDataSource.query(`
        SELECT COUNT(*) as count
        FROM kyc_sessions
        WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
          AND updated_at < @0
      `, [oldDate]);
      
      const oldCount = parseInt(countResult?.count || '0');
      
      if (oldCount > 0) {
        // Delete old KYC sessions and related data
        // Note: This is a cascading delete - foreign keys will handle related records
        const deleteResult = await AppDataSource.query(`
          DELETE FROM kyc_sessions
          WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
            AND updated_at < @0
        `, [oldDate]);
        
        // SQL Server returns rowCount directly as a number
        result.kycSessions.old = typeof deleteResult === 'number' ? deleteResult : (deleteResult?.rowsAffected || deleteResult?.affected || 0);
        console.log(`[CLEANUP] Deleted ${result.kycSessions.old} old KYC sessions (older than ${maxKycAgeDays} days)`);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push({ type: 'kyc_old', error: errorMessage });
      console.error('[CLEANUP] Failed to clean up old KYC sessions:', error);
    }

    // Clean up expired email verification tokens
    try {
      const tokenResult = await AppDataSource.query(`
        UPDATE users 
        SET email_verification_token = NULL,
            email_verification_expires_at = NULL
        WHERE email_verification_token IS NOT NULL
          AND email_verification_expires_at IS NOT NULL
          AND email_verification_expires_at < GETUTCDATE()
          AND email_verified_at IS NULL
      `);
      // SQL Server returns rowCount directly as a number
      result.expiredTokens.emailVerification = typeof tokenResult === 'number' ? tokenResult : (tokenResult?.rowsAffected || tokenResult?.affected || 0);
      console.log(`[CLEANUP] Cleaned up ${result.expiredTokens.emailVerification} expired email verification tokens`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push({ type: 'expired_tokens', error: errorMessage });
      console.error('[CLEANUP] Failed to clean up expired tokens:', error);
    }

    // Mark failed sessions that have been stuck in processing for too long (24 hours)
    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const stuckResult = await AppDataSource.query(`
        UPDATE kyc_sessions 
        SET status = 'FAILED'
        WHERE status = 'PROCESSING'
          AND updated_at < @0
      `, [oneDayAgo]);
      // SQL Server returns rowCount directly as a number
      result.kycSessions.failed = typeof stuckResult === 'number' ? stuckResult : (stuckResult?.rowsAffected || stuckResult?.affected || 0);
      if (result.kycSessions.failed > 0) {
        console.log(`[CLEANUP] Marked ${result.kycSessions.failed} stuck KYC sessions as FAILED`);
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      result.errors.push({ type: 'kyc_stuck', error: errorMessage });
      console.error('[CLEANUP] Failed to clean up stuck KYC sessions:', error);
    }

    console.log(`[CLEANUP] KYC and token cleanup complete:`, {
      expiredSessions: result.kycSessions.expired,
      oldSessions: result.kycSessions.old,
      stuckSessions: result.kycSessions.failed,
      expiredTokens: result.expiredTokens.emailVerification,
      errors: result.errors.length,
    });

    return result;
  } catch (error) {
    console.error('[CLEANUP] Fatal error during KYC/token cleanup:', error);
    throw error;
  }
}

/**
 * Schedule cleanup to run periodically
 * @param intervalHours - Interval in hours (default: 24)
 * @param maxKycAgeDays - Maximum age in days for KYC sessions (default: 90)
 * @returns Interval ID that can be used to stop the cleanup
 */
export function scheduleKycAndTokenCleanup(
  intervalHours: number = 24,
  maxKycAgeDays: number = 90
): NodeJS.Timeout {
  console.log(`[CLEANUP] Scheduling KYC and token cleanup every ${intervalHours} hours`);
  
  // Run immediately on startup (after 10 seconds)
  setTimeout(() => {
    cleanupOldKycAndTokens(maxKycAgeDays).catch(error => {
      console.error('[CLEANUP] Initial KYC/token cleanup failed:', error);
    });
  }, 10000); // Wait 10 seconds after server start
  
  // Then run periodically
  const interval = setInterval(() => {
    cleanupOldKycAndTokens(maxKycAgeDays).catch(error => {
      console.error('[CLEANUP] Scheduled KYC/token cleanup failed:', error);
    });
  }, intervalHours * 60 * 60 * 1000);
  
  return interval;
}

/**
 * Stop scheduled cleanup
 */
export function stopKycAndTokenCleanup(interval: NodeJS.Timeout): void {
  clearInterval(interval);
  console.log('[CLEANUP] Stopped KYC and token cleanup scheduler');
}

/**
 * Get statistics about old KYC sessions and expired tokens
 */
export async function getCleanupStats(): Promise<{
  kycSessions: {
    expired: number;
    old: number;
    stuck: number;
  };
  expiredTokens: {
    emailVerification: number;
  };
}> {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Count expired sessions
    const [expiredResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM kyc_sessions
      WHERE status IN ('CREATED', 'PENDING', 'PROCESSING')
        AND expires_at IS NOT NULL
        AND expires_at <= GETUTCDATE()
    `);

    // Count old sessions (older than 90 days)
    const oldDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [oldResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM kyc_sessions
      WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
        AND updated_at < @0
    `, [oldDate]);

    // Count stuck sessions (processing for more than 24 hours)
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [stuckResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM kyc_sessions
      WHERE status = 'PROCESSING'
        AND updated_at < @0
    `, [oneDayAgo]);

    // Count expired email verification tokens
    const [tokenResult] = await AppDataSource.query(`
      SELECT COUNT(*) as count
      FROM users
      WHERE email_verification_token IS NOT NULL
        AND email_verification_expires_at IS NOT NULL
        AND email_verification_expires_at < GETUTCDATE()
        AND email_verified_at IS NULL
    `);

    return {
      kycSessions: {
        expired: parseInt(expiredResult?.count || '0'),
        old: parseInt(oldResult?.count || '0'),
        stuck: parseInt(stuckResult?.count || '0'),
      },
      expiredTokens: {
        emailVerification: parseInt(tokenResult?.count || '0'),
      },
    };
  } catch (error) {
    console.error('[CLEANUP] Failed to get cleanup stats:', error);
    throw error;
  }
}

