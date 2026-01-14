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
