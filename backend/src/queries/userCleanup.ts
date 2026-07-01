import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export async function getUnverifiedUsersOlderThan(cutoffDate: Date): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, email, created_at, roles
		 FROM users
		 WHERE email_verified_at IS NULL
		   AND created_at < @0
		   AND roles NOT LIKE '%agent%'
		 ORDER BY created_at ASC`,
		[cutoffDate]
	);
}

export async function deleteUserProfileByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM user_profiles WHERE user_id = @0', [userId], runner);
}

export async function getKycSessionIdsByUserId(userId: string, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT id FROM kyc_sessions WHERE user_id = @0', [userId], runner);
}

export async function nullifyKycSessionDocRefs(sessionId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE kyc_sessions 
		 SET id_front_doc_id = NULL, 
		     id_back_doc_id = NULL, 
		     selfie_doc_id = NULL,
		     id_hold_doc_id = NULL
		 WHERE id = @0`,
		[sessionId],
		runner
	);
}

export async function deleteKycDocumentsBySessionId(sessionId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM kyc_documents WHERE kyc_session_id = @0', [sessionId], runner);
}

export async function deleteIdentitiesBySessionId(sessionId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM identities WHERE kyc_session_id = @0', [sessionId], runner);
}

export async function deleteSelfieComparisonsBySessionId(sessionId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM selfie_comparisons WHERE kyc_session_id = @0', [sessionId], runner);
}

export async function deleteKycReviewsBySessionId(sessionId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM kyc_reviews WHERE kyc_session_id = @0', [sessionId], runner);
}

export async function deleteKycSessionsByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM kyc_sessions WHERE user_id = @0', [userId], runner);
}

export async function deleteApplicationAnswersByAppId(appId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM application_answers WHERE application_id = @0', [appId], runner);
}

export async function deleteApplicationAnswerEditsByAppId(appId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM application_answer_edits WHERE application_id = @0', [appId], runner);
}

export async function deleteApplicationSectionAnswersByAppId(appId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM application_section_answers WHERE application_id = @0', [appId], runner);
}

export async function deleteApplicationSectionEditsByAppId(appId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM application_section_edits WHERE application_id = @0', [appId], runner);
}

export async function deleteApplicationDocumentsByAppId(appId: string | number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM application_documents WHERE application_id = @0', [appId], runner);
}

export async function deleteApplicationsByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM applications WHERE user_id = @0', [userId], runner);
}

export async function deleteNotificationDeliveriesByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		'DELETE FROM notification_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE user_id = @0)',
		[userId],
		runner
	);
}

export async function deleteNotificationsByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM notifications WHERE user_id = @0', [userId], runner);
}

export async function deleteRiskEventsByUserId(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		'DELETE FROM risk_events WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)',
		[userId],
		runner
	);
}

export async function deleteUserById(userId: string, runner?: QueryRunner): Promise<void> {
	await runQuery<any>('DELETE FROM users WHERE id = @0', [userId], runner);
}

export async function countTotalUnverifiedUsers(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT COUNT(*) as count FROM users WHERE email_verified_at IS NULL AND roles NOT LIKE '%agent%'`
	);
}

export async function countEligibleUnverifiedUsers(cutoffDate: Date): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT COUNT(*) as count FROM users
		 WHERE email_verified_at IS NULL AND created_at < @0 AND roles NOT LIKE '%agent%'`,
		[cutoffDate]
	);
}

export async function getUnverifiedUsersByAge(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
		   CASE 
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 1 THEN 1
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 6 THEN 6
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 12 THEN 12
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 24 THEN 24
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 48 THEN 48
		     ELSE 72
		   END as age_hours,
		   COUNT(*) as count
		 FROM users
		 WHERE email_verified_at IS NULL AND roles NOT LIKE '%agent%'
		 GROUP BY 
		   CASE 
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 1 THEN 1
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 6 THEN 6
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 12 THEN 12
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 24 THEN 24
		     WHEN DATEDIFF(HOUR, created_at, GETUTCDATE()) < 48 THEN 48
		     ELSE 72
		   END
		 ORDER BY age_hours`
	);
}
