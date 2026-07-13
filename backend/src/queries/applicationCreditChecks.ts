import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Record which application used which credit check, plus the consent stamp
 * for THIS application — recorded even when the report is reused
 * (docs/credit info/01-data-model.md).
 */
export async function insertApplicationCreditCheck(
	applicationId: number | string,
	creditCheckId: number,
	consentGranted: boolean,
	consentSource: 'user' | 'agent_verbal' | null,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`INSERT INTO ApplicationCreditCheck (ApplicationId, CreditCheckId, ConsentGranted, ConsentSource)
		 VALUES (@0, @1, @2, @3)`,
		[applicationId, creditCheckId, consentGranted, consentSource],
		runner
	);
}

export async function getApplicationCreditChecks(applicationId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT acc.*, cc.Status AS CreditCheckStatus, cc.ReportToken, cc.CheckedUtc
		 FROM ApplicationCreditCheck acc
		 JOIN CreditCheck cc ON cc.CreditCheckId = acc.CreditCheckId
		 WHERE acc.ApplicationId = @0
		 ORDER BY acc.LinkedUtc DESC`,
		[applicationId]
	);
}
