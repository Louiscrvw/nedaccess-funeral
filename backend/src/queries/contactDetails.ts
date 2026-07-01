import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get contact details by user ID
 */
export async function getContactDetailsByUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 
			id, 
			mobile_country_code, 
			mobile_number, 
			email,
			allow_email, 
			allow_sms, 
			allow_phone, 
			allow_direct_mail,
			created_at, 
			updated_at
		FROM contact_details 
		WHERE user_id = @0
		ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Get contact details for integration (with all fields)
 */
export async function getContactDetailsForIntegration(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 * FROM contact_details WHERE user_id = @0 ORDER BY created_at DESC`,
		[userId]
	);
}

/**
 * Partial update of contact_details fields using dynamic SET clause
 */
export async function updateContactDetailsPartialFields(
	userId: string | number,
	setClause: string,
	params: any[],
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(`UPDATE contact_details SET ${setClause} WHERE user_id = @0`, params, runner);
}

/**
 * Check if contact details exist for a user
 */
export async function checkContactDetailsExists(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 id FROM contact_details WHERE user_id=@0', [userId], runner);
}

export interface ContactDetailsData {
	mobileCountryCode?: string | null;
	mobileNumber?: string | null;
	email?: string | null;
	allowEmail?: boolean;
	allowSms?: boolean;
	allowPhone?: boolean;
	allowDirectMail?: boolean;
}

/**
 * Update contact details for a user
 */
export async function updateContactDetails(userId: string | number, data: ContactDetailsData, runner?: QueryRunner): Promise<void> {
	const now = new Date();
	await runQuery<any>(
		`UPDATE contact_details 
		 SET mobile_country_code = @1,
		     mobile_number = @2,
		     email = @3,
		     allow_email = @4,
		     allow_sms = @5,
		     allow_phone = @6,
		     allow_direct_mail = @7,
		     updated_at = @8
		 WHERE user_id = @0`,
		[
			userId,
			data.mobileCountryCode ?? null,
			data.mobileNumber ?? null,
			data.email ?? null,
			data.allowEmail ? 1 : 0,
			data.allowSms ? 1 : 0,
			data.allowPhone ? 1 : 0,
			data.allowDirectMail ? 1 : 0,
			now,
		],
		runner
	);
}

/**
 * Insert contact details for a user
 */
export async function insertContactDetails(userId: string | number, data: ContactDetailsData, runner?: QueryRunner): Promise<void> {
	const now = new Date();
	await runQuery<any>(
		`INSERT INTO contact_details (
		   user_id, mobile_country_code, mobile_number, email,
		   allow_email, allow_sms, allow_phone, allow_direct_mail,
		   created_at, updated_at
		 ) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9)`,
		[
			userId,
			data.mobileCountryCode ?? null,
			data.mobileNumber ?? null,
			data.email ?? null,
			data.allowEmail ? 1 : 0,
			data.allowSms ? 1 : 0,
			data.allowPhone ? 1 : 0,
			data.allowDirectMail ? 1 : 0,
			now,
			now,
		],
		runner
	);
}

/**
 * Update communication preferences (dynamic update by provided fields)
 */
export async function updateCommunicationPreferences(
	userId: string | number,
	preferences: {
		allowEmail?: boolean;
		allowSms?: boolean;
		allowPhone?: boolean;
		allowDirectMail?: boolean;
	},
	runner?: QueryRunner
): Promise<void> {
	const updates: string[] = [];
	const params: any[] = [userId];
	let paramIdx = 1;

	if (preferences.allowEmail !== undefined) {
		updates.push(`allow_email = @${paramIdx++}`);
		params.push(preferences.allowEmail ? 1 : 0);
	}
	if (preferences.allowSms !== undefined) {
		updates.push(`allow_sms = @${paramIdx++}`);
		params.push(preferences.allowSms ? 1 : 0);
	}
	if (preferences.allowPhone !== undefined) {
		updates.push(`allow_phone = @${paramIdx++}`);
		params.push(preferences.allowPhone ? 1 : 0);
	}
	if (preferences.allowDirectMail !== undefined) {
		updates.push(`allow_direct_mail = @${paramIdx++}`);
		params.push(preferences.allowDirectMail ? 1 : 0);
	}

	if (updates.length > 0) {
		updates.push(`updated_at = @${paramIdx}`);
		params.push(new Date());
		await runQuery<any>(
			`UPDATE contact_details SET ${updates.join(', ')} WHERE user_id = @0`,
			params,
			runner
		);
	}
}

/**
 * Get contact details for KYC prefill (specific fields)
 */
export async function getContactDetailsForPrefill(userId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT mobile_country_code, mobile_number, email,
		        allow_email, allow_sms, allow_phone, allow_direct_mail
		 FROM contact_details WHERE user_id = @0`,
		[userId]
	);
}
