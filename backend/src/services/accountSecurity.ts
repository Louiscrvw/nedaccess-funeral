import { AppDataSource } from '../config/typeorm.ops';
import { sendAccountLockoutEmail } from './email';

/**
 * Account Security Service
 * Handles failed login tracking, account lockout, and brute-force protection
 */

interface LockoutInfo {
  isLocked: boolean;
  attemptsRemaining?: number;
  lockoutExpiresAt?: Date;
  lockoutReason?: string;
}

/**
 * Track a failed login attempt for an email address
 * Returns lockout information if account should be locked
 */
export async function trackFailedLogin(email: string, ip: string): Promise<LockoutInfo> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const emailLower = email.toLowerCase();
    const now = new Date();

    // Check if user exists
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 id, failed_login_attempts, failed_login_window_start, account_locked_until FROM users WHERE email=@0',
      [emailLower]
    );

    if (!user) {
      // Don't reveal if user exists or not - return generic response
      return { isLocked: false };
    }

    const userId = user.id;
    const currentAttempts = user.failed_login_attempts || 0;
    const windowStart = user.failed_login_window_start ? new Date(user.failed_login_window_start) : null;
    const lockedUntil = user.account_locked_until ? new Date(user.account_locked_until) : null;

    // Check if account is currently locked
    if (lockedUntil && lockedUntil > now) {
      return {
        isLocked: true,
        lockoutExpiresAt: lockedUntil,
        lockoutReason: 'Too many failed login attempts',
      };
    }

    // If locked period has expired, reset the lockout
    if (lockedUntil && lockedUntil <= now) {
      await AppDataSource.query(
        'UPDATE users SET account_locked_until=NULL, failed_login_attempts=0, failed_login_window_start=NULL WHERE id=@0',
        [userId]
      );
      // Now proceed to track this new failed attempt
    }

    // Reset window if it's been more than 15 minutes since the window started
    const windowDuration = 15 * 60 * 1000; // 15 minutes
    if (windowStart && now.getTime() - windowStart.getTime() > windowDuration) {
      // Reset the counter and start a new window
      await AppDataSource.query(
        'UPDATE users SET failed_login_attempts=1, failed_login_window_start=@1 WHERE id=@0',
        [userId, now]
      );
      return { isLocked: false, attemptsRemaining: 4 }; // 5 attempts allowed, 1 used
    }

    // Increment failed attempts
    const newAttempts = windowStart ? currentAttempts + 1 : 1;
    const newWindowStart = windowStart || now;

    // Check if we should lock the account (5 attempts = lockout)
    if (newAttempts >= 5) {
      // Lock account with exponential backoff based on how many times they've been locked
      const lockoutDuration = 15 * 60 * 1000; // 15 minutes for first lockout
      const lockoutUntil = new Date(now.getTime() + lockoutDuration);

      await AppDataSource.query(
        `UPDATE users 
         SET failed_login_attempts=@1, 
             failed_login_window_start=@2, 
             account_locked_until=@3,
             last_failed_login_ip=@4,
             last_failed_login_at=@5
         WHERE id=@0`,
        [userId, newAttempts, newWindowStart, lockoutUntil, ip, now]
      );

      // Send lockout notification email (async, don't wait)
      sendAccountLockoutEmail({
        email: emailLower,
        lockoutExpiresAt: lockoutUntil,
        ipAddress: ip,
      }).catch(err => console.error('[LOCKOUT_EMAIL_ERROR]', err));

      return {
        isLocked: true,
        lockoutExpiresAt: lockoutUntil,
        lockoutReason: 'Too many failed login attempts',
      };
    }

    // Update attempt count but don't lock yet
    await AppDataSource.query(
      `UPDATE users 
       SET failed_login_attempts=@1, 
           failed_login_window_start=@2,
           last_failed_login_ip=@3,
           last_failed_login_at=@4
       WHERE id=@0`,
      [userId, newAttempts, newWindowStart, ip, now]
    );

    return {
      isLocked: false,
      attemptsRemaining: 5 - newAttempts,
    };
  } catch (err) {
    console.error('[TRACK_FAILED_LOGIN_ERROR]', err);
    // On error, don't lock the account (fail open for user experience)
    return { isLocked: false };
  }
}

/**
 * Reset failed login attempts after successful login
 */
export async function resetFailedLoginAttempts(email: string): Promise<void> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const emailLower = email.toLowerCase();
    await AppDataSource.query(
      `UPDATE users 
       SET failed_login_attempts=0, 
           failed_login_window_start=NULL,
           account_locked_until=NULL
       WHERE email=@0`,
      [emailLower]
    );
  } catch (err) {
    console.error('[RESET_FAILED_LOGIN_ERROR]', err);
    // Non-critical error, log and continue
  }
}

/**
 * Check if an account is currently locked
 */
export async function isAccountLocked(email: string): Promise<LockoutInfo> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const emailLower = email.toLowerCase();
    const [user] = await AppDataSource.query(
      'SELECT TOP 1 account_locked_until FROM users WHERE email=@0',
      [emailLower]
    );

    if (!user) {
      return { isLocked: false };
    }

    const lockedUntil = user.account_locked_until ? new Date(user.account_locked_until) : null;
    const now = new Date();

    if (lockedUntil && lockedUntil > now) {
      return {
        isLocked: true,
        lockoutExpiresAt: lockedUntil,
        lockoutReason: 'Too many failed login attempts',
      };
    }

    return { isLocked: false };
  } catch (err) {
    console.error('[IS_ACCOUNT_LOCKED_ERROR]', err);
    return { isLocked: false };
  }
}

/**
 * Admin function: Manually unlock a user account
 */
export async function unlockAccount(email: string, adminUserId: string): Promise<boolean> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const emailLower = email.toLowerCase();
    await AppDataSource.query(
      `UPDATE users 
       SET account_locked_until=NULL, 
           failed_login_attempts=0, 
           failed_login_window_start=NULL 
       WHERE email=@0`,
      [emailLower]
    );

    // Log the unlock action for audit
    const [user] = await AppDataSource.query('SELECT TOP 1 id FROM users WHERE email=@0', [emailLower]);
    if (user) {
      const { audit } = await import('./audit');
      await audit({
        actorId: adminUserId,
        action: 'user.account_unlocked',
        resourceType: 'user',
        resourceId: String(user.id),
        applicationId: null,
        ip: null,
        meta: { unlockedBy: adminUserId },
      });
    }

    return true;
  } catch (err) {
    console.error('[UNLOCK_ACCOUNT_ERROR]', err);
    return false;
  }
}

