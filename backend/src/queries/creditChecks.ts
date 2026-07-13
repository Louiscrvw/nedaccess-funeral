import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export type CreditCheckStatus = 'InProgress' | 'Valid' | 'NotFound' | 'Failed';

export interface CreditCheckRow {
	CreditCheckId: number;
	UserId: number;
	NationalId: string;
	CreditinfoId: number | null;
	Status: CreditCheckStatus;
	ReportToken: string | null;
	FailureReason: string | null;
	CheckedUtc: string;
	ExpiresUtc: string;
	CreatedUtc: string;
}

/**
 * The 30-day reuse lookup. Both 'Valid' and 'NotFound' are reusable outcomes;
 * 'Failed' rows never occupy the window (see docs/credit info/00-overview.md).
 */
export async function findValidReuse(userId: number | string): Promise<CreditCheckRow[]> {
	return runQuery<CreditCheckRow[]>(
		`SELECT TOP 1 *
		 FROM CreditCheck
		 WHERE UserId = @0
		   AND Status IN ('Valid', 'NotFound')
		   AND CheckedUtc >= DATEADD(DAY, -30, SYSUTCDATETIME())
		 ORDER BY CheckedUtc DESC`,
		[userId]
	);
}

/**
 * A recent (non-stale) InProgress claim for this user, if any. Used by the
 * InProgress guard so a concurrent/retry attempt backs off instead of firing
 * a second bureau call (docs/credit info/03-queue-and-idempotency.md).
 */
export async function findRecentInProgress(userId: number | string, staleMinutes: number): Promise<CreditCheckRow[]> {
	return runQuery<CreditCheckRow[]>(
		`SELECT TOP 1 *
		 FROM CreditCheck
		 WHERE UserId = @0
		   AND Status = 'InProgress'
		   AND CheckedUtc >= DATEADD(MINUTE, -@1, SYSUTCDATETIME())
		 ORDER BY CheckedUtc DESC`,
		[userId, staleMinutes]
	);
}

/**
 * Write the InProgress intent row BEFORE the bureau call (claim), so a
 * mid-persist crash leaves a reclaimable row instead of a silent gap.
 */
export async function insertInProgressClaim(
	userId: number | string,
	nationalId: string,
	runner?: QueryRunner
): Promise<number> {
	const rows = await runQuery<Array<{ CreditCheckId: number }>>(
		`INSERT INTO CreditCheck (UserId, NationalId, Status)
		 OUTPUT INSERTED.CreditCheckId
		 VALUES (@0, @1, 'InProgress')`,
		[userId, nationalId],
		runner
	);
	return rows[0]!.CreditCheckId;
}

export async function getCreditCheckById(creditCheckId: number, runner?: QueryRunner): Promise<CreditCheckRow[]> {
	return runQuery<CreditCheckRow[]>(
		'SELECT TOP 1 * FROM CreditCheck WHERE CreditCheckId = @0',
		[creditCheckId],
		runner
	);
}

export async function markClaimValid(
	creditCheckId: number,
	reportToken: string,
	creditinfoId: number | null,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE CreditCheck SET Status = 'Valid', ReportToken = @1, CreditinfoId = @2 WHERE CreditCheckId = @0`,
		[creditCheckId, reportToken, creditinfoId],
		runner
	);
}

export async function markClaimNotFound(creditCheckId: number, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`UPDATE CreditCheck SET Status = 'NotFound' WHERE CreditCheckId = @0`,
		[creditCheckId],
		runner
	);
}

export async function markClaimFailed(
	creditCheckId: number,
	failureReason: string,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`UPDATE CreditCheck SET Status = 'Failed', FailureReason = @1 WHERE CreditCheckId = @0`,
		[creditCheckId, failureReason.substring(0, 400)],
		runner
	);
}

/**
 * Stale-InProgress reclaim sweep. Flips InProgress rows older than
 * `maxAgeMinutes` to Failed so a dead job doesn't block the user forever
 * (docs/credit info/03-queue-and-idempotency.md).
 */
export async function reclaimStaleInProgress(maxAgeMinutes: number): Promise<number> {
	const result = await runQuery<any>(
		`UPDATE CreditCheck
		 SET Status = 'Failed', FailureReason = 'stale-reclaimed'
		 WHERE Status = 'InProgress'
		   AND CheckedUtc < DATEADD(MINUTE, -@0, SYSUTCDATETIME())`,
		[maxAgeMinutes]
	);
	return result?.rowsAffected?.[0] ?? 0;
}
