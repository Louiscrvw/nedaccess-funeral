import { runQuery, SqlParams } from './base';

/**
 * Get user last login timestamp
 * @param userId - User ID
 * @returns User row with last_login_at
 */
export async function getUserLastLogin(userId: string | number) {
	return runQuery<any>(
		`SELECT last_login_at FROM users WHERE id = @0`,
		[userId]
	);
}

/**
 * Get user by email with last login
 * @param email - User email (case-insensitive)
 * @returns User row with id, last_login_at
 */
export async function getUserByEmailWithLogin(email: string) {
	return runQuery<any>(
		`SELECT id, last_login_at FROM users WHERE email = @0`,
		[email.toLowerCase()]
	);
}

/**
 * Set user OTP code
 * @param userId - User ID
 * @param hashedOtp - Bcrypt hashed OTP code
 * @param expiresAt - OTP expiration timestamp
 * @returns Update result
 */
export async function setUserOtpCode(userId: string | number, hashedOtp: string, expiresAt: Date) {
	return runQuery<any>(
		`UPDATE users
		 SET otp_code = @1, otp_expires_at = @2, otp_attempts = 0
		 WHERE id = @0`,
		[userId, hashedOtp, expiresAt]
	);
}

/**
 * Get user OTP info for validation
 * @param userId - User ID
 * @returns User row with otp_code, otp_expires_at, otp_attempts
 */
export async function getUserOtpInfo(userId: string | number) {
	return runQuery<any>(
		`SELECT otp_code, otp_expires_at, otp_attempts FROM users WHERE id = @0`,
		[userId]
	);
}

/**
 * Clear user OTP (after max attempts or successful verification)
 * @param userId - User ID
 * @returns Update result
 */
export async function clearUserOtp(userId: string | number) {
	return runQuery<any>(
		`UPDATE users SET otp_code = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = @0`,
		[userId]
	);
}

/**
 * Increment user OTP attempts
 * @param userId - User ID
 * @returns Update result
 */
export async function incrementOtpAttempts(userId: string | number) {
	return runQuery<any>(
		`UPDATE users SET otp_attempts = otp_attempts + 1 WHERE id = @0`,
		[userId]
	);
}

/**
 * Update user last login timestamp
 * @param userId - User ID
 * @returns Update result
 */
export async function updateUserLastLogin(userId: string | number) {
	return runQuery<any>(
		`UPDATE users SET last_login_at = GETUTCDATE() WHERE id = @0`,
		[userId]
	);
}
