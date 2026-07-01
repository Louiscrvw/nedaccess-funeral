import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function countActiveApplicationsByUserId(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT COUNT(*) as count FROM applications 
		 WHERE user_id = @0 AND status IN ('DRAFT', 'SUBMITTED', 'PENDING_CORRECTION', 'UNDER_REVIEW')`,
		[userId],
		runner
	);
}

export async function getUserEmailAndCellPhone(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT email, cell_phone FROM users WHERE id = @0', [userId], runner);
}

export async function insertUserDeletionHistory(
	userId: string | number,
	originalEmail: string,
	originalCellPhone: string | null,
	deletionReason: string,
	deletedByUserId: string | number,
	deletedByIp: string | null,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`INSERT INTO user_deletion_history 
		 (deleted_user_id, original_email, original_cell_phone, deletion_reason, deleted_by_user_id, deleted_by_ip)
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[userId, originalEmail, originalCellPhone, deletionReason, deletedByUserId, deletedByIp],
		runner
	);
}

export async function anonymizeUserById(userId: string | number, anonymizedEmail: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE users 
		 SET email = @1,
		     cell_phone = NULL,
		     deleted_at = GETUTCDATE()
		 WHERE id = @0`,
		[userId, anonymizedEmail],
		runner
	);
}

export async function anonymizeUserIdentity(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE identities 
		 SET id_number = NULL,
		     first_name = 'DELETED',
		     last_name = 'USER',
		     middle_name = NULL
		 WHERE user_id = @0`,
		[userId],
		runner
	);
}

export async function deleteContactDetailsByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM contact_details WHERE user_id = @0', [userId], runner);
}

export async function anonymizeAddressesByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE addresses 
		 SET address_line_1 = 'DELETED',
		     address_line_2 = NULL,
		     street_name = NULL,
		     street_number = NULL,
		     building_name = NULL,
		     unit_number = NULL
		 WHERE user_id = @0`,
		[userId],
		runner
	);
}

export async function anonymizeEmploymentDetailsByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE employment_details 
		 SET employer_name = NULL,
		     occupation = NULL,
		     total_monthly_income = NULL
		 WHERE user_id = @0`,
		[userId],
		runner
	);
}

export async function anonymizeKycSessionsByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE kyc_sessions 
		 SET id_front_doc_id = NULL,
		     id_back_doc_id = NULL,
		     selfie_doc_id = NULL,
		     id_hold_doc_id = NULL,
		     notes = 'User account deleted'
		 WHERE user_id = @0`,
		[userId],
		runner
	);
}

export async function getApplicationIdsByUserId(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT id FROM applications WHERE user_id = @0', [userId], runner);
}

export async function anonymizePiiAnswersByApplicationId(applicationId: number | string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE application_answers 
		 SET field_value = NULL 
		 WHERE application_id = @0 
		   AND (field_key LIKE '%email%' OR field_key LIKE '%phone%' OR field_key LIKE '%name%' OR field_key LIKE '%id_number%')`,
		[applicationId],
		runner
	);
}

export async function deleteUserConsentsByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM user_consents WHERE user_id = @0', [userId], runner);
}

export async function getKycDocumentsByUserId(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT id, file_path FROM kyc_documents WHERE user_id = @0', [userId], runner);
}

export async function deleteKycDocumentsByUserId(userId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM kyc_documents WHERE user_id = @0', [userId], runner);
}
