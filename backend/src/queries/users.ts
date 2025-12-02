import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function findUserIdByEmail(email: string) {
	return runQuery<any>('SELECT TOP 1 id FROM users WHERE email=@0', [email]);
}

export async function findUserIdByUsername(username: string) {
	return runQuery<any>('SELECT TOP 1 id FROM users WHERE username=@0', [username]);
}

export async function insertUserRegister(params: {
	email: string;
	username: string;
	passwordHash: string;
	rolesJson: string;
	cellPhone?: string | null;
	verificationToken: string | null;
	verificationExpiresAt: Date | null;
	emailVerifiedAt: Date | null;
}) {
	return runQuery<any>(
		'INSERT INTO users (email, username, password_hash, roles, cell_phone, email_verification_token, email_verification_expires_at, email_verified_at) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6,@7)',
		[
			params.email,
			params.username,
			params.passwordHash,
			params.rolesJson,
			params.cellPhone ?? null,
			params.verificationToken,
			params.verificationExpiresAt,
			params.emailVerifiedAt,
		]
	);
}

export async function findUserForVerification(token: string) {
	return runQuery<any>(
		`SELECT TOP 1 id, email, email_verification_expires_at 
		 FROM users 
		 WHERE email_verification_token = @0 AND email_verified_at IS NULL`,
		[token]
	);
}

export async function markEmailVerified(userId: number) {
	return runQuery<any>(
		`UPDATE users 
		 SET email_verified_at = GETUTCDATE(), 
		     email_verification_token = NULL, 
		     email_verification_expires_at = NULL 
		 WHERE id = @0`,
		[userId]
	);
}

export async function findUserByEmail(email: string) {
	return runQuery<any>(
		`SELECT TOP 1 id, email, email_verified_at 
		 FROM users 
		 WHERE email = @0`,
		[email]
	);
}

export async function updateVerificationToken(userId: number, token: string, expiresAt: Date) {
	return runQuery<any>(
		`UPDATE users 
		 SET email_verification_token = @0, 
		     email_verification_expires_at = @1 
		 WHERE id = @2`,
		[token, expiresAt, userId]
	);
}

export async function findUserByEmailFull(email: string) {
	return runQuery<any>('SELECT TOP 1 * FROM users WHERE email=@0', [email]);
}

export async function findUserByIdWithHash(userId: string | number) {
	return runQuery<any>('SELECT TOP 1 id, email, password_hash FROM users WHERE id=@0', [userId]);
}

export async function updatePasswordHash(userId: number, newHash: string) {
	return runQuery<any>('UPDATE users SET password_hash=@0 WHERE id=@1', [newHash, userId]);
}

export async function findUserForResetByEmail(email: string) {
	return runQuery<any>('SELECT TOP 1 id, email, password_hash FROM users WHERE email=@0', [email]);
}

export async function findByPaytodayIdOrEmail(paytodayUserId: string, email: string) {
	return runQuery<any>('SELECT TOP 1 * FROM users WHERE paytoday_user_id=@0 OR email=@1', [paytodayUserId, email]);
}

export async function insertUserFromPaytoday(params: {
	email: string;
	rolesJson: string;
	paytodayUserId: string;
	paytodayRealm?: string | null;
	emailVerifiedAt: Date | null;
	cellPhone?: string | null;
}) {
	return runQuery<any>(
		'INSERT INTO users (email, password_hash, roles, paytoday_user_id, paytoday_realm, email_verified_at, cell_phone) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6)',
		[
			params.email,
			'-',
			params.rolesJson,
			params.paytodayUserId,
			params.paytodayRealm ?? null,
			params.emailVerifiedAt,
			params.cellPhone ?? null,
		]
	);
}

/**
 * Verify client belongs to agent
 * @param clientId - Client user ID
 * @param agentId - Agent user ID
 * @returns Client row if found and belongs to agent
 */
export async function verifyClientBelongsToAgent(clientId: number | string, agentId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM users WHERE id = @0 AND onboarded_by_agent_id = @1',
		[clientId, agentId]
	);
}

/**
 * Check if email exists
 * @param email - Email address
 * @returns User row with id if found
 */
export async function checkEmailExists(email: string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM users WHERE email=@0',
		[email]
	);
}

/**
 * Get user by email for login (full user row)
 * @param email - Email address
 * @returns Full user row
 */
export async function getUserByEmailForLogin(email: string) {
	return runQuery<any>(
		'SELECT TOP 1 * FROM users WHERE email=@0',
		[email]
	);
}

/**
 * Get user by ID with basic fields for token refresh
 * @param userId - User ID
 * @returns User row with id, email, cell_phone, roles, kyc_status
 */
export async function getUserByIdForRefresh(userId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id, email, cell_phone, roles, kyc_status FROM users WHERE id = @0',
		[userId]
	);
}

/**
 * Insert user registration (with transaction support)
 * @param params - User registration parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted user ID
 */
export async function insertUserRegistration(params: {
	email: string;
	username: string;
	passwordHash: string;
	rolesJson: string;
	cellPhone?: string | null;
	verificationToken: string | null;
	verificationExpiresAt: Date | null;
	emailVerifiedAt: Date | null;
	requiresPasswordChange: boolean;
	createdByAdminId?: number | null;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO users (email, username, password_hash, roles, cell_phone, email_verification_token, email_verification_expires_at, email_verified_at, requires_password_change, created_by_admin_id) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6,@7,@8,@9)',
		[
			params.email.toLowerCase(),
			params.username,
			params.passwordHash,
			params.rolesJson,
			params.cellPhone ?? null,
			params.verificationToken,
			params.verificationExpiresAt,
			params.emailVerifiedAt,
			params.requiresPasswordChange ? 1 : 0,
			params.createdByAdminId ?? null,
		],
		runner
	);
}

/**
 * Get user email by ID
 * @param userId - User ID
 * @returns User row with email
 */
export async function getUserEmailById(userId: string | number) {
	return runQuery<any>(
		'SELECT TOP 1 email FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user KYC status
 * @param userId - User ID
 * @returns User row with kyc_status, kyc_passed_at, kyc_valid_until
 */
export async function getUserKycStatus(userId: string | number) {
	return runQuery<any>(
		'SELECT TOP 1 kyc_status, kyc_passed_at, kyc_valid_until FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user KYC profile
 * @param userId - User ID
 * @returns User row with kyc_status, kyc_passed_at (as verified_at), kyc_valid_until (as expires_at), updated_at
 */
export async function getUserKycProfile(userId: string | number) {
	return runQuery<any>(
		`SELECT kyc_status, kyc_passed_at as verified_at, kyc_valid_until as expires_at, updated_at FROM users WHERE id=@0`,
		[userId]
	);
}

/**
 * Update user KYC status to PASSED
 * @param userId - User ID
 * @param validUntil - KYC valid until date
 * @param sessionId - Last KYC session ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateUserKycStatusPassed(
	userId: string | number,
	validUntil: Date,
	sessionId: number | string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		`UPDATE users 
		 SET kyc_status='PASSED', kyc_passed_at=GETUTCDATE(), kyc_valid_until=@0, last_kyc_session_id=@1, updated_at=GETUTCDATE()
		 WHERE id=@2`,
		[validUntil, sessionId, userId],
		runner
	);
}

/**
 * Update user KYC passed date and valid until
 * @param userId - User ID
 * @param validUntil - KYC valid until date
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateUserKycPassedDate(
	userId: string | number,
	validUntil: Date,
	runner?: QueryRunner
) {
	return runQuery<any>(
		`UPDATE users SET kyc_passed_at=GETUTCDATE(), kyc_valid_until=@0, updated_at=GETUTCDATE() WHERE id=@1`,
		[validUntil, userId],
		runner
	);
}

/**
 * Update user KYC status to FAILED
 * @param userId - User ID
 * @param sessionId - Last KYC session ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateUserKycStatusFailed(
	userId: string | number,
	sessionId: number | string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		`UPDATE users SET kyc_status='FAILED', last_kyc_session_id=@0, updated_at=GETUTCDATE() WHERE id=@1`,
		[sessionId, userId],
		runner
	);
}

/**
 * Set password reset required flag for a user
 * @param userId - User ID
 * @param required - Whether password reset is required
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function setPasswordResetRequired(
	userId: number | string,
	required: boolean,
	runner?: QueryRunner
): Promise<void> {
	const sql = `
		UPDATE users 
		SET password_reset_required = @0,
		    password_reset_at = ${required ? 'GETUTCDATE()' : 'NULL'},
		    updated_at = GETUTCDATE()
		WHERE id = @1
	`;
	await runQuery<void>(sql, [required ? 1 : 0, userId], runner);
}

/**
 * Check if password reset is required for a user
 * @param userId - User ID
 * @returns True if password reset is required
 */
export async function isPasswordResetRequired(userId: number | string): Promise<boolean> {
	const sql = `SELECT password_reset_required FROM users WHERE id = @0`;
	const result = await runQuery<{ password_reset_required: number | boolean }[]>(sql, [userId]);
	// SQL Server BIT type can return either number (1/0) or boolean (true/false) depending on driver
	const value = result[0]?.password_reset_required;
	return result.length > 0 && (value === 1 || value === true);
}

/**
 * Get user by ID with agent number details
 * @param userId - User ID
 * @returns User row with id, email, roles, agent_number
 */
export async function getUserWithAgentNumber(userId: string) {
	return runQuery<any>(
		'SELECT TOP 1 id, email, roles, agent_number FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Check if agent number is already assigned to another user
 * @param agentNumber - Agent number to check
 * @param excludeUserId - User ID to exclude from check
 * @returns User rows with matching agent number (excluding the specified user)
 */
export async function checkDuplicateAgentNumber(agentNumber: string, excludeUserId: string) {
	return runQuery<any>(
		'SELECT TOP 1 id, email FROM users WHERE agent_number=@0 AND id<>@1',
		[agentNumber, excludeUserId]
	);
}

/**
 * Update user's agent number
 * @param userId - User ID
 * @param agentNumber - New agent number
 * @returns Update result
 */
export async function updateUserAgentNumber(userId: string, agentNumber: string) {
	return runQuery<any>(
		'UPDATE users SET agent_number=@1, updated_at=GETUTCDATE() WHERE id=@0',
		[userId, agentNumber]
	);
}

/**
 * Update user roles
 * @param userId - User ID
 * @param rolesJson - JSON string array of roles (e.g., '["admin","agent"]')
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateUserRoles(
	userId: string | number,
	rolesJson: string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'UPDATE users SET roles=@1, updated_at=GETUTCDATE() WHERE id=@0',
		[userId, rolesJson],
		runner
	);
}

/**
 * Get user by ID with roles
 * @param userId - User ID
 * @returns User row with id, email, roles
 */
export async function getUserById(userId: string | number) {
	return runQuery<any>(
		'SELECT TOP 1 id, email, username, roles FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get all users by role
 * @param role - Role to filter by (e.g., 'agent', 'admin', 'ops')
 * @returns Array of user rows
 */
export async function getUsersByRole(role: string) {
	return runQuery<any>(
		'SELECT id, email, username, roles, created_at FROM users WHERE roles LIKE @0 ORDER BY email',
		[`%"${role}"%`]
	);
}


