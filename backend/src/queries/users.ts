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


