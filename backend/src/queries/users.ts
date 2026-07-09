import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function findUserIdByEmail(email: string) {
	return runQuery<any>('SELECT TOP 1 id FROM users WHERE email=@0', [email]);
}

export async function findUserIdByUsername(username: string) {
	return runQuery<any>('SELECT TOP 1 id FROM users WHERE username=@0', [username]);
}

export async function listAllUsernames(): Promise<Array<{ username: string }>> {
	return runQuery<Array<{ username: string }>>(
		'SELECT username FROM users WHERE username IS NOT NULL AND deleted_at IS NULL',
		[]
	);
}

/**
 * List all users (for admin operations and scripts)
 * @returns Array of all users with id, email, and roles
 */
export async function listAllUsers(): Promise<Array<{ id: string; email: string; roles: string }>> {
	return runQuery<Array<{ id: string; email: string; roles: string }>>(
		'SELECT id, email, roles FROM users ORDER BY email',
		[]
	);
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
	return runQuery<any>('SELECT TOP 1 * FROM users WHERE email=@0 AND deleted_at IS NULL', [email]);
}

export async function findUserByIdWithHash(userId: string | number) {
	return runQuery<any>('SELECT TOP 1 id, email, password_hash FROM users WHERE id=@0', [userId]);
}

export async function updatePasswordHash(userId: number | string, newHash: string) {
	return runQuery<any>('UPDATE users SET password_hash=@0, updated_at=GETUTCDATE() WHERE id=@1', [newHash, userId]);
}

/**
 * Get user password hash and PayToday ID (for password change check)
 */
export async function getUserPasswordAndPayTodayId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 password_hash, paytoday_user_id FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user for password change (with password hash and PayToday ID)
 */
export async function getUserForPasswordChange(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id, email, password_hash, paytoday_user_id FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user for email change
 */
export async function getUserForEmailChange(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id, email FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Check if email exists excluding user ID
 */
export async function checkEmailExistsExcludingUser(email: string, excludeUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id FROM users WHERE email=@0 AND id!=@1',
		[email.toLowerCase(), excludeUserId]
	);
}

/**
 * Set pending email change
 */
export async function setPendingEmailChange(userId: number | string, newEmail: string, token: string, expiresAt: Date): Promise<void> {
	return runQuery<void>(
		`UPDATE users
		SET pending_email=@1, email_change_token=@2, email_change_token_expires_at=@3, updated_at=GETUTCDATE()
		WHERE id=@0`,
		[userId, newEmail.toLowerCase(), token, expiresAt]
	);
}

/**
 * Clear pending email change
 */
export async function clearPendingEmailChange(userId: number | string): Promise<void> {
	return runQuery<void>(
		'UPDATE users SET pending_email=NULL, email_change_token=NULL, email_change_token_expires_at=NULL WHERE id=@0',
		[userId]
	);
}

/**
 * Get user by email change token
 */
export async function getUserByEmailChangeToken(token: string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id, email, pending_email, email_change_token_expires_at
		FROM users
		WHERE email_change_token=@0`,
		[token]
	);
}

/**
 * Update user email and clear pending email change
 */
export async function updateUserEmail(userId: number | string, newEmail: string): Promise<void> {
	return runQuery<void>(
		`UPDATE users
		SET email=@1, pending_email=NULL, email_change_token=NULL, email_change_token_expires_at=NULL,
		email_verified_at=GETUTCDATE(), updated_at=GETUTCDATE()
		WHERE id=@0`,
		[userId, newEmail.toLowerCase()]
	);
}

/**
 * Update contact details email
 */
export async function updateContactDetailsEmail(userId: number | string, newEmail: string): Promise<void> {
	return runQuery<void>(
		'UPDATE contact_details SET email=@1, updated_at=GETUTCDATE() WHERE user_id=@0',
		[userId, newEmail.toLowerCase()]
	);
}


export async function findUserForResetByEmail(email: string) {
	return runQuery<any>('SELECT TOP 1 id, email, password_hash FROM users WHERE email=@0 AND deleted_at IS NULL', [email]);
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
		'SELECT TOP 1 id FROM users WHERE id = @0 AND onboarded_by_agent_id = @1 AND deleted_at IS NULL',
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
 * Check if email exists and return the on-file id_number from identities (primary source)
 * and users (denormalized fallback) for the matched user.
 * Used by agent client onboarding to cross-check idNumber before trusting an email match.
 */
export async function checkEmailExistsWithIdNumbers(email: string): Promise<{
	id: number;
	email: string | null;
	users_id_number: string | null;
	identities_id_number: string | null;
}[]> {
	return runQuery<any>(
		`SELECT TOP 1 u.id, u.email, u.id_number AS users_id_number, i.id_number AS identities_id_number
		 FROM users u
		 LEFT JOIN identities i ON i.user_id = u.id
		 WHERE u.email = @0`,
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
		'SELECT TOP 1 * FROM users WHERE email=@0 AND deleted_at IS NULL',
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
		'SELECT TOP 1 id, email, cell_phone, roles, kyc_status FROM users WHERE id = @0 AND deleted_at IS NULL',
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
	firstName?: string | null;
	lastName?: string | null;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO users (email, username, password_hash, roles, cell_phone, email_verification_token, email_verification_expires_at, email_verified_at, requires_password_change, created_by_admin_id, first_name, last_name) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,@4,@5,@6,@7,@8,@9,@10,@11)',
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
			params.firstName ?? null,
			params.lastName ?? null,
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

export async function getUserEmailsByIds(userIds: Array<string | number>): Promise<Array<{ id: string; email: string }>> {
	const uniqueIds = [...new Set(userIds.map((id) => String(id)).filter(Boolean))];
	if (uniqueIds.length === 0) return [];

	const placeholders = uniqueIds.map((_, i) => `@${i}`).join(', ');
	return runQuery<Array<{ id: string; email: string }>>(
		`SELECT id, email FROM users WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
		uniqueIds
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
 * Reset user KYC status to NONE, clearing all KYC-related fields.
 * Used during agent-initiated KYC reset.
 */
export async function resetUserKycStatus(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery(
		`UPDATE users
		 SET kyc_status = 'NONE',
		     kyc_passed_at = NULL,
		     kyc_valid_until = NULL,
		     last_kyc_session_id = NULL,
		     updated_at = GETUTCDATE()
		 WHERE id = @0`,
		[userId],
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
 * Disable a user account (admin action)
 */
export async function setUserDisabled(userId: string | number) {
	return runQuery<any>(
		'UPDATE users SET disabled_at = GETUTCDATE(), updated_at = GETUTCDATE() WHERE id = @0',
		[userId]
	);
}

/**
 * Re-enable a disabled user account (admin action)
 */
export async function setUserEnabled(userId: string | number) {
	return runQuery<any>(
		'UPDATE users SET disabled_at = NULL, updated_at = GETUTCDATE() WHERE id = @0',
		[userId]
	);
}

/**
 * Get user by ID with roles
 * @param userId - User ID
 * @returns User row with id, email, roles
 */
export async function getUserById(userId: string | number) {
	return runQuery<any>(
		`SELECT TOP 1 
			id, 
			email, 
			username, 
			roles, 
			kyc_status, 
			kyc_passed_at, 
			kyc_valid_until, 
			onboarded_by_agent_id
		FROM users 
		WHERE id=@0`,
		[userId]
	);
}

/**
 * Get full user detail for admin user detail page.
 * Joins agent_groups to surface group name and active status in one query.
 */
export async function getAdminUserDetail(userId: string | number) {
	return runQuery<any>(
		`SELECT TOP 1
			u.id, u.email, u.username, u.roles, u.kyc_status,
			u.created_at, u.disabled_at, u.agent_number, u.group_id,
			ag.name AS group_name, ag.is_active AS group_is_active
		FROM users u
		LEFT JOIN agent_groups ag ON ag.id = u.group_id
		WHERE u.id = @0`,
		[userId],
	);
}

/**
 * Get user basic info for profile (legacy endpoint)
 */
export async function getUserBasicForProfile(userId: string | number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id, email, cell_phone, roles, password_reset_required FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user data for prefill (includes agent_number, first_name, last_name)
 */
export async function getUserForPrefill(userId: string | number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id, email, cell_phone, agent_number, first_name, last_name FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Get user complete profile (normalized tables)
 */
export async function getUserCompleteProfile(userId: string | number): Promise<any[]> {
	return runQuery<any>(
		`SELECT id, email, cell_phone, roles, kyc_status, kyc_passed_at, kyc_valid_until, 
		email_verified_at, created_at, updated_at
		FROM users WHERE id=@0`,
		[userId]
	);
}

/**
 * Update user first_name and/or last_name
 */
export async function updateUserName(
	userId: string | number,
	firstName: string | null | undefined,
	lastName: string | null | undefined,
): Promise<void> {
	const updates: string[] = ['updated_at = GETUTCDATE()'];
	const params: any[] = [userId];
	let idx = 1;
	if (firstName !== undefined) {
		updates.push(`first_name = @${idx++}`);
		params.push(firstName ?? null);
	}
	if (lastName !== undefined) {
		updates.push(`last_name = @${idx++}`);
		params.push(lastName ?? null);
	}
	if (updates.length === 1) return; // nothing to update beyond timestamp
	return runQuery<void>(`UPDATE users SET ${updates.join(', ')} WHERE id = @0`, params);
}

/**
 * Update user cell phone
 */
export async function updateUserCellPhone(userId: string | number, cellPhone: string | null): Promise<void> {
	return runQuery<void>(
		'UPDATE users SET cell_phone=@1, updated_at=GETUTCDATE() WHERE id=@0',
		[userId, cellPhone]
	);
}

/**
 * Get user by email (for integration)
 */
export async function getUserByEmailForIntegration(email: string): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id FROM users WHERE email=@0',
		[email.toLowerCase()]
	);
}

/**
 * Get user for integration (with KYC status)
 */
export async function getUserForIntegration(userId: string | number): Promise<any[]> {
	return runQuery<any>(
		'SELECT TOP 1 id, email, cell_phone, kyc_status, kyc_passed_at, kyc_valid_until, created_at FROM users WHERE id=@0',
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
		'SELECT id, email, username, roles, created_at FROM users WHERE roles LIKE @0 AND deleted_at IS NULL ORDER BY email',
		[`%"${role}"%`]
	);
}

/**
 * Get user email by ID
 * @param userId - User ID
 * @returns User row with email
 */
export async function getUserEmail(userId: number | string) {
	return runQuery<any>(
		'SELECT email FROM users WHERE id = @0',
		[userId]
	);
}

/**
 * Update user KYC status to PASSED
 * @param userId - User ID
 * @param passedAt - KYC passed timestamp
 * @param validUntil - KYC valid until date
 * @param kycSessionId - KYC session ID
 * @returns Update result
 */
export async function updateUserKycStatusToPassed(
	userId: number | string,
	passedAt: Date,
	validUntil: Date,
	kycSessionId: number
) {
	return runQuery<any>(
		`UPDATE users
		 SET kyc_status='PASSED', kyc_passed_at=@1, kyc_valid_until=@2, last_kyc_session_id=@3
		 WHERE id=@0`,
		[userId, passedAt, validUntil, kycSessionId]
	);
}

/**
 * Update user KYC status to FAILED
 * @param userId - User ID
 * @param kycSessionId - KYC session ID
 * @returns Update result
 */
export async function updateUserKycStatusToFailed(userId: number | string, kycSessionId: number) {
	return runQuery<any>(
		`UPDATE users
		 SET kyc_status='FAILED', last_kyc_session_id=@1
		 WHERE id=@0`,
		[userId, kycSessionId]
	);
}

/**
 * Get user email and cell phone
 * @param userId - User ID
 * @returns User row with email, cell_phone
 */
export async function getUserEmailAndPhone(userId: number | string) {
	return runQuery<any>(
		'SELECT email, cell_phone FROM users WHERE id=@0',
		[userId]
	);
}

/**
 * Clear expired email verification tokens
 * @returns Update result
 */
export async function clearExpiredEmailVerificationTokens() {
	return runQuery<any>(
		`UPDATE users
		 SET email_verification_token = NULL,
		     email_verification_expires_at = NULL
		 WHERE email_verification_token IS NOT NULL
		   AND email_verification_expires_at IS NOT NULL
		   AND email_verification_expires_at < GETUTCDATE()`
	);
}

/**
 * Count expired email verification tokens
 * @returns Count result
 */
export async function countExpiredEmailVerificationTokens() {
	return runQuery<any>(
		`SELECT COUNT(*) as count
		 FROM users
		 WHERE email_verification_token IS NOT NULL
		   AND email_verification_expires_at IS NOT NULL
		   AND email_verification_expires_at < GETUTCDATE()
		   AND email_verified_at IS NULL`
	);
}

/**
 * Reset failed login attempts for user
 * @param email - User email
 * @returns Update result
 */
export async function resetFailedLoginAttempts(email: string) {
	const emailLower = email.toLowerCase();
	return runQuery<any>(
		`UPDATE users 
		 SET failed_login_attempts=0, 
		     failed_login_window_start=NULL,
		     account_locked_until=NULL
		 WHERE email=@0`,
		[emailLower]
	);
}

function buildAgentClientsWhere(
	agentId: number | string,
	filters?: { search?: string; kycStatus?: string }
): { where: string; params: any[]; paramIndex: number } {
	let where = `u.onboarded_by_agent_id = @0 AND u.deleted_at IS NULL`;
	const params: any[] = [agentId];
	let paramIndex = 1;

	if (filters?.search) {
		where += ` AND (i.first_name LIKE @${paramIndex} OR i.last_name LIKE @${paramIndex} OR u.first_name LIKE @${paramIndex} OR u.last_name LIKE @${paramIndex} OR u.email LIKE @${paramIndex})`;
		params.push(`%${filters.search}%`);
		paramIndex++;
	}

	if (filters?.kycStatus) {
		where += ` AND u.kyc_status = @${paramIndex}`;
		params.push(filters.kycStatus);
		paramIndex++;
	}

	return { where, params, paramIndex };
}

/**
 * List agent's clients with pagination
 */
export async function listAgentClients(
	agentId: number | string,
	filters?: { search?: string; kycStatus?: string },
	offset: number = 0,
	size: number = 25
): Promise<any[]> {
	const { where, params, paramIndex } = buildAgentClientsWhere(agentId, filters);

	const sql = `SELECT
			u.id,
			u.email,
			COALESCE(
				u.cell_phone,
				CASE
					WHEN cd.mobile_country_code IS NOT NULL AND cd.mobile_number IS NOT NULL
					THEN cd.mobile_country_code + cd.mobile_number
					ELSE NULL
				END
			) as cell_phone,
			u.onboarded_by_agent_id,
			u.kyc_status,
			CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
			CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
		u.last_kyc_session_id,
		CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
		CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
		COALESCE(i.first_name, u.first_name) as first_name,
		COALESCE(i.last_name, u.last_name) as last_name
	FROM users u
	LEFT JOIN identities i ON i.user_id = u.id
	LEFT JOIN contact_details cd ON cd.user_id = u.id
	WHERE ${where}
	ORDER BY u.created_at DESC
	OFFSET @${paramIndex} ROWS FETCH NEXT @${paramIndex + 1} ROWS ONLY`;

	params.push(offset, size);
	return runQuery<any>(sql, params);
}

/**
 * Count agent's clients (for pagination total)
 */
export async function countAgentClients(
	agentId: number | string,
	filters?: { search?: string; kycStatus?: string }
): Promise<number> {
	const { where, params } = buildAgentClientsWhere(agentId, filters);

	const sql = `SELECT COUNT(*) as total
		FROM users u
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN contact_details cd ON cd.user_id = u.id
		WHERE ${where}`;

	const rows = await runQuery<any>(sql, params);
	return rows[0]?.total ?? 0;
}

/**
 * Search all users (for agent client linking)
 */
export async function searchUsersForAgent(searchQuery: string, agentId: number | string): Promise<any[]> {
	const search = `%${searchQuery.trim()}%`;
	return runQuery<any>(
		`SELECT
			u.id,
			CONCAT(ISNULL(u.first_name, ''), ' ', ISNULL(u.last_name, '')) as client_name,
			u.email as client_email,
			COALESCE(
				u.cell_phone,
				CASE
					WHEN cd.mobile_country_code IS NOT NULL AND cd.mobile_number IS NOT NULL
					THEN cd.mobile_country_code + cd.mobile_number
					ELSE NULL
				END
			) as client_phone,
			u.kyc_status,
			u.onboarded_by_agent_id,
			i.id_number as client_id_number,
			u.created_at,
			u.updated_at,
			CASE 
				WHEN u.onboarded_by_agent_id = @1 THEN 'linked'
				WHEN u.onboarded_by_agent_id IS NULL THEN 'available'
				ELSE 'linked_to_other'
			END as link_status
		FROM users u
		LEFT JOIN identities i ON u.id = i.user_id
		LEFT JOIN contact_details cd ON cd.user_id = u.id
		WHERE 
			u.deleted_at IS NULL
			AND (u.email LIKE @0
			OR u.cell_phone LIKE @0
			OR u.first_name LIKE @0
			OR u.last_name LIKE @0
			OR i.id_number LIKE @0
			OR (cd.mobile_country_code + cd.mobile_number) LIKE @0)
		ORDER BY 
			CASE WHEN u.onboarded_by_agent_id = @1 THEN 0 ELSE 1 END,
			u.created_at DESC`,
		[search, agentId]
	);
}

/**
 * Get user by phone number
 */
export async function getUserByPhone(phone: string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id, email FROM users WHERE cell_phone = @0 AND deleted_at IS NULL`,
		[phone]
	);
}

/**
 * Get user by ID number (via identities join)
 */
export async function getUserByIdNumber(idNumber: string, idType?: string): Promise<any[]> {
	if (idType === 'NATIONAL_ID') {
		return runQuery<any>(
			`SELECT TOP 1 u.id, u.email 
			FROM identities i
			JOIN users u ON i.user_id = u.id AND u.deleted_at IS NULL
			WHERE i.id_number = @0 AND i.id_type IN ('NATIONAL_ID', 'ID_CARD')`,
			[idNumber]
		);
	} else if (idType) {
		return runQuery<any>(
			`SELECT TOP 1 u.id, u.email 
			FROM identities i
			JOIN users u ON i.user_id = u.id AND u.deleted_at IS NULL
			WHERE i.id_number = @0 AND i.id_type = @1`,
			[idNumber, idType]
		);
	} else {
		return runQuery<any>(
			`SELECT TOP 1 u.id, u.email 
			FROM identities i
			JOIN users u ON i.user_id = u.id AND u.deleted_at IS NULL
			WHERE i.id_number = @0`,
			[idNumber]
		);
	}
}

/**
 * Insert user for agent (agent-created client)
 */
export async function insertUserForAgent(params: {
	email: string | null;
	username: string;
	passwordHash: string;
	rolesJson: string;
	cellPhone: string | null;
	firstName: string | null;
	lastName: string | null;
	idNumber: string | null;
	onboardedByAgentId: number | string;
}): Promise<{ id: number }[]> {
	return runQuery<any>(
		`INSERT INTO users (email, username, password_hash, roles, cell_phone, first_name, last_name, id_number, email_verified_at, onboarded_by_agent_id)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4, @5, @6, @7, GETUTCDATE(), @8)`,
		[
			params.email ? params.email.toLowerCase() : null,
			params.username,
			params.passwordHash,
			params.rolesJson,
			params.cellPhone,
			params.firstName,
			params.lastName,
			params.idNumber,
			params.onboardedByAgentId
		]
	);
}

/**
 * Update user's onboarded_by_agent_id (link client to agent)
 */
export async function linkUserToAgent(userId: number | string, agentId: number | string): Promise<void> {
	await runQuery<void>(
		`UPDATE users SET onboarded_by_agent_id = @0, updated_at = GETUTCDATE() WHERE id = @1 AND onboarded_by_agent_id IS NULL`,
		[agentId, userId]
	);
}

/**
 * Unlink client from agent
 */
export async function unlinkClientFromAgent(clientId: number | string, agentId: number | string): Promise<void> {
	await runQuery<void>(
		`UPDATE users SET onboarded_by_agent_id = NULL, updated_at = GETUTCDATE() WHERE id = @0 AND onboarded_by_agent_id = @1`,
		[clientId, agentId]
	);
}

/**
 * Get agent's clients (full version with all fields for agent-client-management.ts)
 */
export async function getAgentClientsFull(agentId: number | string, searchQuery?: string, isOpsOrAdmin?: boolean): Promise<any[]> {
	if (isOpsOrAdmin) {
		// OPS and ADMIN see ALL agent-onboarded clients
		if (searchQuery && searchQuery.trim().length > 0) {
			const search = `%${searchQuery.trim()}%`;
			return runQuery<any>(
				`SELECT
					u.id,
					u.email,
					u.cell_phone,
					u.onboarded_by_agent_id,
					u.kyc_status,
					CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
					CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
					u.last_kyc_session_id,
				CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
				CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
				COALESCE(i.first_name, u.first_name) as first_name,
				COALESCE(i.last_name, u.last_name) as last_name
			FROM users u
			LEFT JOIN identities i ON i.user_id = u.id
			WHERE u.onboarded_by_agent_id IS NOT NULL
				AND u.deleted_at IS NULL
				AND (u.email LIKE @0 OR u.cell_phone LIKE @0 OR i.first_name LIKE @0 OR i.last_name LIKE @0 OR u.first_name LIKE @0 OR u.last_name LIKE @0)
			ORDER BY u.created_at DESC`,
				[search]
			);
		} else {
			return runQuery<any>(
				`SELECT
					u.id,
					u.email,
					u.cell_phone,
					u.onboarded_by_agent_id,
					u.kyc_status,
					CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
					CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
					u.last_kyc_session_id,
				CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
				CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
				COALESCE(i.first_name, u.first_name) as first_name,
				COALESCE(i.last_name, u.last_name) as last_name
			FROM users u
			LEFT JOIN identities i ON i.user_id = u.id
			WHERE u.onboarded_by_agent_id IS NOT NULL
				AND u.deleted_at IS NULL
			ORDER BY u.created_at DESC`
			);
		}
	} else {
		// Regular agents see only their own clients
		if (searchQuery && searchQuery.trim().length > 0) {
			const search = `%${searchQuery.trim()}%`;
			return runQuery<any>(
				`SELECT
					u.id,
					u.email,
					u.cell_phone,
					u.onboarded_by_agent_id,
					u.kyc_status,
					CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
					CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
					u.last_kyc_session_id,
				CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
				CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
				COALESCE(i.first_name, u.first_name) as first_name,
				COALESCE(i.last_name, u.last_name) as last_name
			FROM users u
			LEFT JOIN identities i ON i.user_id = u.id
			WHERE u.onboarded_by_agent_id = @0
				AND u.deleted_at IS NULL
				AND (u.email LIKE @1 OR u.cell_phone LIKE @1 OR i.first_name LIKE @1 OR i.last_name LIKE @1 OR u.first_name LIKE @1 OR u.last_name LIKE @1)
			ORDER BY u.created_at DESC`,
				[agentId, search]
			);
		} else {
			return runQuery<any>(
				`SELECT
					u.id,
					u.email,
					u.cell_phone,
					u.onboarded_by_agent_id,
					u.kyc_status,
					CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
					CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
					u.last_kyc_session_id,
				CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
				CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
				COALESCE(i.first_name, u.first_name) as first_name,
				COALESCE(i.last_name, u.last_name) as last_name
			FROM users u
			LEFT JOIN identities i ON i.user_id = u.id
			WHERE u.onboarded_by_agent_id = @0
				AND u.deleted_at IS NULL
			ORDER BY u.created_at DESC`,
				[agentId]
			);
		}
	}
}

/**
 * Get client details by ID (for agent)
 */
export async function getClientDetailsById(userId: number | string, agentId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			u.id,
			u.email,
			u.cell_phone,
			u.onboarded_by_agent_id,
			u.kyc_status,
			CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
			CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
			u.last_kyc_session_id,
			CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
			CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at,
			u.first_name,
			u.last_name,
			u.id_number
		FROM users u
		WHERE u.id = @0 AND u.onboarded_by_agent_id = @1 AND u.deleted_at IS NULL`,
		[userId, agentId]
	);
}

/**
 * Basic user row for agent client lookup payloads (used to assemble a hydrated
 * profile from search + GET /agents/clients/:userId).
 */
export async function getUserForAgentClientLookup(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1
			id,
			email,
			cell_phone,
			username,
			onboarded_by_agent_id,
			kyc_status,
			created_at
		FROM users
		WHERE id = @0 AND deleted_at IS NULL`,
		[userId]
	);
}

/**
 * Get user by email/phone/idNumber (for agent client management)
 */
export async function getUserForAgentClientManagement(params: {
	email?: string;
	phone?: string;
	idNumber?: string;
	idType?: string;
}): Promise<any[]> {
	if (params.email) {
		const emailLower = params.email.toLowerCase();
		return runQuery<any>(
			`SELECT TOP 1 
				id,
				email,
				cell_phone,
				username,
				onboarded_by_agent_id,
				kyc_status,
				created_at
			FROM users 
			WHERE email = @0 AND deleted_at IS NULL`,
			[emailLower]
		);
	} else if (params.phone) {
		return runQuery<any>(
			`SELECT TOP 1 
				id,
				email,
				cell_phone,
				username,
				onboarded_by_agent_id,
				kyc_status,
				created_at
			FROM users 
			WHERE cell_phone = @0 AND deleted_at IS NULL`,
			[params.phone]
		);
	} else if (params.idNumber) {
		if (params.idType === 'NATIONAL_ID') {
			return runQuery<any>(
				`SELECT TOP 1 
					u.id,
					u.email,
					u.cell_phone,
					u.username,
					u.onboarded_by_agent_id,
					u.kyc_status,
					u.created_at
				FROM users u
				INNER JOIN identities i ON i.user_id = u.id
				WHERE i.id_number = @0 AND i.id_type IN ('NATIONAL_ID', 'ID_CARD') AND u.deleted_at IS NULL`,
				[params.idNumber]
			);
		} else if (params.idType) {
			return runQuery<any>(
				`SELECT TOP 1 
					u.id,
					u.email,
					u.cell_phone,
					u.username,
					u.onboarded_by_agent_id,
					u.kyc_status,
					u.created_at
				FROM users u
				INNER JOIN identities i ON i.user_id = u.id
				WHERE i.id_number = @0 AND i.id_type = @1 AND u.deleted_at IS NULL`,
				[params.idNumber, params.idType]
			);
		} else {
			return runQuery<any>(
				`SELECT TOP 1 
					u.id,
					u.email,
					u.cell_phone,
					u.username,
					u.onboarded_by_agent_id,
					u.kyc_status,
					u.created_at
				FROM users u
				INNER JOIN identities i ON i.user_id = u.id
				WHERE i.id_number = @0 AND u.deleted_at IS NULL`,
				[params.idNumber]
			);
		}
	}
	return Promise.resolve([]);
}

/**
 * Check if email exists (excluding specific user ID)
 */
export async function checkEmailExistsExcludingUserId(email: string, excludeUserId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 id FROM users WHERE email = @0 AND id != @1`,
		[email.toLowerCase(), excludeUserId]
	);
}

/**
 * Get a user restoration token record by token value
 */
export async function getRestorationToken(token: string): Promise<any[]> {
	return runQuery<any>(
		`SELECT user_id, expires_at, used_at FROM user_restoration_tokens WHERE token = @0`,
		[token]
	);
}

/**
 * Update user password and mark email as verified (used during account restoration)
 */
export async function updateUserPasswordAndVerify(userId: number | string, hashedPassword: string): Promise<void> {
	await runQuery<any>(
		`UPDATE users SET password = @0, email_verified_at = GETUTCDATE() WHERE id = @1`,
		[hashedPassword, userId]
	);
}

/**
 * Mark a restoration token as used (stamp used_at)
 */
export async function markRestorationTokenUsed(token: string): Promise<void> {
	await runQuery<any>(
		`UPDATE user_restoration_tokens SET used_at = GETUTCDATE() WHERE token = @0`,
		[token]
	);
}

/**
 * Get a user's deleted_at timestamp by email (used to check soft-deletion before login)
 */
export async function getUserDeletedAtByEmail(email: string): Promise<{ deleted_at: string | null }[]> {
	return runQuery<any>(
		`SELECT TOP 1 deleted_at FROM users WHERE email = @0`,
		[email]
	);
}

/**
 * List soft-deleted users with their restoration history for admin view
 */
export async function listDeletedUsers(): Promise<any[]> {
	return runQuery<any>(
		`SELECT
			u.id,
			u.email as anonymized_email,
			COALESCE(latest_dh.original_email, 'Unknown - deleted before restoration system') as original_email,
			u.deleted_at,
			latest_dh.deletion_reason,
			latest_dh.restored_at,
			latest_dh.new_user_id,
			latest_dh.hard_deleted_at,
			DATEDIFF(day, u.deleted_at, GETUTCDATE()) as days_since_deletion
		FROM users u
		LEFT JOIN (
			SELECT *,
				ROW_NUMBER() OVER (PARTITION BY deleted_user_id ORDER BY created_at DESC) as rn
			FROM user_deletion_history
		) latest_dh ON u.id = latest_dh.deleted_user_id AND latest_dh.rn = 1
		WHERE u.deleted_at IS NOT NULL
		ORDER BY u.deleted_at DESC`
	);
}

/**
 * Update client fields (for agent client management)
 */
export async function updateClientFields(userId: number | string, agentId: number | string, fields: {
	firstName?: string;
	lastName?: string;
	email?: string;
	cellPhone?: string | null;
	idNumber?: string | null;
}): Promise<void> {
	const updates: string[] = [];
	const params: any[] = [];
	let paramIndex = 0;

	if (fields.firstName !== undefined) {
		updates.push(`first_name = @${paramIndex}`);
		params.push(fields.firstName);
		paramIndex++;
	}
	if (fields.lastName !== undefined) {
		updates.push(`last_name = @${paramIndex}`);
		params.push(fields.lastName);
		paramIndex++;
	}
	if (fields.email !== undefined) {
		updates.push(`email = @${paramIndex}`);
		params.push(fields.email.toLowerCase());
		paramIndex++;
	}
	if (fields.cellPhone !== undefined) {
		updates.push(`cell_phone = @${paramIndex}`);
		params.push(fields.cellPhone);
		paramIndex++;
	}
	if (fields.idNumber !== undefined) {
		updates.push(`id_number = @${paramIndex}`);
		params.push(fields.idNumber);
		paramIndex++;
	}

	if (updates.length === 0) return;

	updates.push(`updated_at = GETUTCDATE()`);
	params.push(userId, agentId);

	await runQuery<void>(
		`UPDATE users SET ${updates.join(', ')} WHERE id = @${paramIndex} AND onboarded_by_agent_id = @${paramIndex + 1}`,
		params
	);
}

/**
 * Check if a password matches a known common password
 */
export async function isCommonPassword(password: string): Promise<boolean> {
	const rows = await runQuery<any>(
		'SELECT TOP 1 id FROM common_passwords WHERE LOWER(password_text) = LOWER(@0)',
		[password]
	);
	return rows.length > 0;
}

/**
 * Get a user's deleted_at and disabled_at for account status checks (used in auth middleware)
 */
export async function getUserStatusById(userId: number | string): Promise<{ deleted_at: string | null; disabled_at: string | null }[]> {
	return runQuery<any>(
		'SELECT TOP 1 deleted_at, disabled_at FROM users WHERE id = @0',
		[userId]
	);
}

/**
 * Get a user's kyc_status (used in agent KYC bypass middleware)
 */
export async function getUserKycStatusById(userId: number | string): Promise<{ kyc_status: string }[]> {
	return runQuery<any>(
		'SELECT kyc_status FROM users WHERE id = @0',
		[userId]
	);
}

/**
 * Get a user's cell_phone and kyc_status (used in profile policy middleware)
 */
export async function getUserCellPhoneAndKycStatus(userId: number | string): Promise<{ cell_phone: string | null; kyc_status: string }[]> {
	return runQuery<any>(
		'SELECT TOP 1 cell_phone, kyc_status FROM users WHERE id = @0',
		[userId]
	);
}

/**
 * Get agent_number for a user (agent)
 */
export async function getAgentNumber(userId: number | string): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 agent_number FROM users WHERE id = @0', [userId]);
}

/**
 * Get agent client relationship record
 */
export async function getAgentClientRelationship(agentId: number, clientUserId: number): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT 1 FROM agent_clients WHERE agent_id = @0 AND client_user_id = @1',
		[agentId, clientUserId]
	);
}

/**
 * Insert agent-client relationship
 */
export async function insertAgentClientRelationship(params: {
	agentId: number;
	clientUserId: number;
	fullName: string;
	email: string;
	phone: string | null;
}): Promise<void> {
	await runQuery<any>(
		`INSERT INTO agent_clients (agent_id, client_user_id, client_name, client_email, client_phone, created_at, updated_at)
		 VALUES (@0, @1, @2, @3, @4, GETUTCDATE(), GETUTCDATE())`,
		[params.agentId, params.clientUserId, params.fullName, params.email, params.phone]
	);
}

/**
 * Get client agents by client user ID
 */
export async function getClientAgentIds(clientUserId: number): Promise<any[]> {
	return runQuery<any[]>('SELECT agent_id FROM agent_clients WHERE client_user_id = @0', [clientUserId]);
}

/**
 * Get client user IDs for an agent
 */
export async function getAgentClientIds(agentId: number): Promise<any[]> {
	return runQuery<any[]>('SELECT client_user_id FROM agent_clients WHERE agent_id = @0', [agentId]);
}

/**
 * Get detailed agent-client relationships for an agent
 */
export async function getAgentClientDetails(agentId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT ac.id, ac.client_user_id, ac.client_name, ac.client_email, ac.client_phone,
		        ac.notes, ac.created_at, u.first_name, u.last_name, u.email as user_email
		 FROM agent_clients ac
		 LEFT JOIN users u ON u.id = ac.client_user_id
		 WHERE ac.agent_id = @0
		 ORDER BY ac.created_at DESC`,
		[agentId]
	);
}

/**
 * Get client user info for agent relationship creation
 */
export async function getUserForAgentClientRelationship(userId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, email, COALESCE(first_name + ' ' + last_name, email) as full_name, phone FROM users WHERE id = @0`,
		[userId]
	);
}

/**
 * Get user deletion history record for a deleted user (no restore yet, no hard delete)
 */
export async function getUserDeletionHistory(deletedUserId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT * FROM user_deletion_history
		 WHERE deleted_user_id = @0
		 AND restored_at IS NULL
		 AND hard_deleted_at IS NULL
		 ORDER BY deleted_at DESC`,
		[deletedUserId]
	);
}

/**
 * The agent's contact details (email, first_name, last_name) by application ID via created_by_agent_id
 */
export async function getAgentContactByApplicationId(applicationId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT u.email, u.first_name, u.last_name FROM applications a JOIN users u ON u.id = a.created_by_agent_id WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get the user's contact details (email, first_name, last_name) by application ID via user_id
 */
export async function getUserContactByApplicationId(applicationId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT u.email, u.first_name, u.last_name FROM applications a JOIN users u ON u.id = a.user_id WHERE a.id = @0`,
		[applicationId]
	);
}

export async function getExpiredUsersForHardDeletion(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT u.id, dh.id as deletion_history_id, dh.original_email
		 FROM users u
		 INNER JOIN user_deletion_history dh ON u.id = dh.deleted_user_id
		 WHERE u.deleted_at IS NOT NULL
		   AND dh.hard_deleted_at IS NULL
		   AND DATEDIFF(day, dh.deleted_at, GETUTCDATE()) >= 180`
	);
}

export async function hardDeleteUserById(userId: number | string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM users WHERE id = @0', [userId], runner);
}

export async function markUserHardDeleted(deletionHistoryId: number | string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE user_deletion_history SET hard_deleted_at = GETUTCDATE() WHERE id = @0`,
		[deletionHistoryId],
		runner
	);
}

export async function insertRestoredUser(
	email: string,
	roles: string,
	cellPhone: string | null,
	runner?: QueryRunner
): Promise<any[]> {
	return runQuery<any[]>(
		`DECLARE @OutputTable TABLE (id BIGINT);
		 INSERT INTO users (email, roles, email_verified_at, cell_phone, created_at)
		 OUTPUT INSERTED.id INTO @OutputTable
		 VALUES (@0, @1, NULL, @2, GETUTCDATE());
		 SELECT * FROM @OutputTable`,
		[email, roles, cellPhone],
		runner
	);
}

export async function insertUserRestorationToken(
	userId: number | string,
	token: string,
	expiresAt: Date,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`INSERT INTO user_restoration_tokens (user_id, token, expires_at) VALUES (@0, @1, @2)`,
		[userId, token, expiresAt],
		runner
	);
}

export async function updateDeletionHistoryRestored(
	id: number | string,
	restoredByUserId: number | string,
	newUserId: number | string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE user_deletion_history 
		 SET restored_at = GETUTCDATE(),
		     restored_by_user_id = @1,
		     new_user_id = @2
		 WHERE id = @0`,
		[id, restoredByUserId, newUserId],
		runner
	);
}

