import { runQuery } from './base';

export interface ClientSearchRow {
	user_id: string;
	email: string;
	first_name: string | null;
	last_name: string | null;
	id_number_masked: string | null;
	kyc_status: string | null;
	kyc_valid_until: string | null;
	total: number;
}

export interface ClientUserRow {
	id: string;
	email: string;
	cell_phone: string | null;
	roles: string | null;
	created_at: string;
	disabled_at: string | null;
}

/**
 * Search clients by email, first name, last name, or ID number.
 * Returns a paginated list with masked ID numbers.
 */
export async function searchClients(
	q: string,
	offset: number,
	limit: number
): Promise<ClientSearchRow[]> {
	const search = `%${q.trim()}%`;
	return runQuery<ClientSearchRow[]>(
		`SELECT
			u.id AS user_id,
			u.email,
			i.first_name,
			i.last_name,
			CASE WHEN i.id_number IS NOT NULL
				THEN CONCAT(LEFT(i.id_number, 6), N'*****')
				ELSE NULL
			END AS id_number_masked,
			ks.status AS kyc_status,
			ks.expires_at AS kyc_valid_until,
			COUNT(*) OVER() AS total
		FROM users u
		LEFT JOIN identities i ON i.user_id = u.id
		LEFT JOIN (
			SELECT user_id, status, expires_at,
				ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC) AS rn
			FROM kyc_sessions
		) ks ON ks.user_id = u.id AND ks.rn = 1
		WHERE
			u.deleted_at IS NULL
			AND (
				u.email LIKE @0
				OR i.first_name LIKE @0
				OR i.last_name LIKE @0
				OR i.id_number LIKE @0
			)
		ORDER BY u.created_at DESC
		OFFSET @1 ROWS FETCH NEXT @2 ROWS ONLY`,
		[search, offset, limit]
	);
}

/**
 * Get basic user account info for a client.
 */
export async function getClientUser(userId: string | number): Promise<ClientUserRow[]> {
	return runQuery<ClientUserRow[]>(
		`SELECT id, email, cell_phone, roles, created_at, disabled_at
		FROM users
		WHERE id = @0`,
		[userId]
	);
}

/**
 * Get all KYC sessions for a user, ordered most-recent first.
 */
export async function getClientKycSessions(userId: string | number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT
			ks.id,
			ks.session_id,
			ks.kind,
			ks.document_type,
			ks.status,
			ks.selfie_doc_id,
			ks.id_front_doc_id,
			ks.id_back_doc_id,
			ks.id_hold_doc_id,
			ks.verification_method,
			ks.agent_verified_by,
			ks.expires_at,
			ks.processed_at,
			ks.notes,
			ks.created_at,
			ks.updated_at
		FROM kyc_sessions ks
		WHERE ks.user_id = @0
		ORDER BY ks.created_at DESC`,
		[userId]
	);
}

/**
 * Get a single KYC session by ID (to retrieve document IDs).
 */
export async function getKycSessionById(sessionId: string | number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT
			id,
			user_id,
			status,
			selfie_doc_id,
			id_front_doc_id,
			id_back_doc_id,
			id_hold_doc_id
		FROM kyc_sessions
		WHERE id = @0`,
		[sessionId]
	);
}
