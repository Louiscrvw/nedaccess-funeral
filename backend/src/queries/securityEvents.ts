import { runQuery, SqlParams } from './base';

/**
 * Get user security info for failed login tracking
 * @param email - User email (case-insensitive)
 * @returns User row with id, failed_login_attempts, failed_login_window_start, account_locked_until
 */
export async function getUserSecurityInfo(email: string) {
	return runQuery<any>(
		'SELECT TOP 1 id, failed_login_attempts, failed_login_window_start, account_locked_until FROM users WHERE email=@0',
		[email.toLowerCase()]
	);
}

/**
 * Reset account lockout (unlock account)
 * @param userId - User ID
 * @returns Update result
 */
export async function resetAccountLockout(userId: number | string) {
	return runQuery<any>(
		'UPDATE users SET account_locked_until=NULL, failed_login_attempts=0, failed_login_window_start=NULL WHERE id=@0',
		[userId]
	);
}

/**
 * Reset failed login attempts and start new tracking window
 * @param userId - User ID
 * @param windowStart - New window start timestamp
 * @returns Update result
 */
export async function resetFailedLoginWindow(userId: number | string, windowStart: Date) {
	return runQuery<any>(
		'UPDATE users SET failed_login_attempts=1, failed_login_window_start=@1 WHERE id=@0',
		[userId, windowStart]
	);
}

/**
 * Lock user account after max failed attempts
 * @param userId - User ID
 * @param attempts - Failed attempt count
 * @param windowStart - Window start timestamp
 * @param lockUntil - Lock until timestamp
 * @param ipAddress - Failed login IP address
 * @param failedAt - Failed login timestamp
 * @returns Update result
 */
export async function lockUserAccount(
	userId: number | string,
	attempts: number,
	windowStart: Date,
	lockUntil: Date,
	ipAddress: string,
	failedAt: Date
) {
	return runQuery<any>(
		`UPDATE users
		 SET failed_login_attempts=@1,
		     failed_login_window_start=@2,
		     account_locked_until=@3,
		     last_failed_login_ip=@4,
		     last_failed_login_at=@5
		 WHERE id=@0`,
		[userId, attempts, windowStart, lockUntil, ipAddress, failedAt]
	);
}

/**
 * Update failed login attempt count
 * @param userId - User ID
 * @param attempts - Failed attempt count
 * @param windowStart - Window start timestamp
 * @param ipAddress - Failed login IP address
 * @returns Update result
 */
export async function updateFailedLoginAttempts(
	userId: number | string,
	attempts: number,
	windowStart: Date,
	ipAddress: string
) {
	return runQuery<any>(
		`UPDATE users
		 SET failed_login_attempts=@1,
		     failed_login_window_start=@2,
		     last_failed_login_ip=@3,
		     updated_at=GETUTCDATE()
		 WHERE id=@0`,
		[userId, attempts, windowStart, ipAddress]
	);
}

/**
 * Update failed login attempt count with timestamp
 * @param userId - User ID
 * @param attempts - Failed attempt count
 * @param windowStart - Window start timestamp
 * @param ipAddress - Failed login IP address
 * @param failedAt - Failed login timestamp
 * @returns Update result
 */
export async function updateFailedLoginAttemptsWithTimestamp(
	userId: number | string,
	attempts: number,
	windowStart: Date,
	ipAddress: string,
	failedAt: Date
) {
	return runQuery<any>(
		`UPDATE users
		 SET failed_login_attempts=@1,
		     failed_login_window_start=@2,
		     last_failed_login_ip=@3,
		     last_failed_login_at=@4
		 WHERE id=@0`,
		[userId, attempts, windowStart, ipAddress, failedAt]
	);
}


/**
 * Clear failed login tracking on successful login
 * @param email - User email (case-insensitive)
 * @returns Update result
 */
export async function clearFailedLoginTracking(email: string) {
	return runQuery<any>(
		`UPDATE users
		 SET failed_login_attempts=0,
		     failed_login_window_start=NULL,
		     account_locked_until=NULL
		 WHERE email=@0`,
		[email.toLowerCase()]
	);
}

/**
 * Get user lockout status
 * @param email - User email (case-insensitive)
 * @returns User row with account_locked_until
 */
export async function getUserLockoutStatus(email: string) {
	return runQuery<any>(
		'SELECT TOP 1 account_locked_until FROM users WHERE email=@0',
		[email.toLowerCase()]
	);
}

/**
 * Unlock user account (admin action)
 * @param email - User email (case-insensitive)
 * @returns Update result
 */
export async function unlockUserAccount(email: string) {
	return runQuery<any>(
		`UPDATE users
		 SET account_locked_until=NULL,
		     failed_login_attempts=0,
		     failed_login_window_start=NULL
		 WHERE email=@0`,
		[email.toLowerCase()]
	);
}

/**
 * Unlock user account by user ID (admin action)
 * @param userId - User ID
 * @returns Update result
 */
export async function unlockUserAccountById(userId: number | string) {
	return runQuery<any>(
		`UPDATE users
		 SET account_locked_until=NULL,
		     failed_login_attempts=0,
		     failed_login_window_start=NULL
		 WHERE id=@0`,
		[userId]
	);
}

/**
 * Get user ID by email for audit logging
 * @param email - User email (case-insensitive)
 * @returns User row with id
 */
export async function getUserIdByEmail(email: string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM users WHERE email=@0',
		[email.toLowerCase()]
	);
}

/**
 * Get user email by ID for notifications
 * @param userId - User ID
 * @returns User row with email
 */
export async function getUserEmailById(userId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 email FROM users WHERE id=@0',
		[userId]
	);
}
