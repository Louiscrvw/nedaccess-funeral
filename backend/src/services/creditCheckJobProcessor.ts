import { Job } from 'bull';
import { env } from '../config/env';
import {
	creditChecks as QCreditChecks,
	applicationCreditChecks as QAppCreditChecks,
	creditReports as QCreditReports,
	applications as QApplications,
	identities as QIdentities,
	contactDetails as QContactDetails,
} from '../queries';
import { withTransaction } from '../queries/base';
import {
	loadCreditinfoConfig,
	getAccessToken,
	smartSearchIndividual,
	getCustomReport,
	getReportPdf,
	mapSexToGenderNumber,
} from './creditinfoClient';
import {
	extractReportHeader,
	extractReportToken,
	extractContracts,
	extractPaymentCalendar,
	extractPaymentIncidents,
	extractJudgements,
	extractDisputes,
} from './creditCheckExtraction';
import { CreditCheckSystemException, CreditCheckBusinessException, isSystemError } from './creditCheckErrors';
import { isCreditCheckEnabled } from './featureFlags';

export interface CreditCheckJobData {
	applicationId: number;
	userId: number;
	productKey?: string;
	inquiryReason: string;
	consentGranted: boolean;
	consentSource: 'user' | 'agent_verbal' | null;
	/**
	 * Set once this attempt creates an InProgress claim, persisted via
	 * job.update() so a later retry/failure handler knows which CreditCheck
	 * row to mark Failed. Absent when the attempt backed off before claiming
	 * one (see the InProgress guard below) — in that case the failure
	 * handler has nothing of its own to update; the other attempt's claim
	 * self-heals via reuse or the stale-InProgress reclaim sweep.
	 */
	creditCheckId?: number;
}

type ResolvedIdentity = {
	idNumber: string;
	firstName: string;
	surname: string;
	genderNumber: number;
	dateOfBirthIso: string;
	mobile: string;
};

async function resolveIdentity(userId: number | string): Promise<ResolvedIdentity> {
	const [identityRows, contactRows] = await Promise.all([
		QIdentities.getIdentityForIntegration(userId),
		QContactDetails.getContactDetailsByUserId(userId),
	]);

	const identity = identityRows[0];
	const contact = contactRows[0];

	const idNumber = identity?.id_number ? String(identity.id_number).trim() : '';
	const firstName = identity?.first_names ? String(identity.first_names).trim() : '';
	const surname = identity?.surname ? String(identity.surname).trim() : '';
	const sex = identity?.gender ?? null;
	const dobRaw = identity?.dob ?? null;
	const mobileNumber = contact?.mobile_number ? String(contact.mobile_number).trim() : '';
	const mobileCountryCode = contact?.mobile_country_code ? String(contact.mobile_country_code).trim() : '';

	if (!idNumber || !firstName || !surname || !sex || !dobRaw || !mobileNumber) {
		throw new CreditCheckBusinessException('Missing required identity fields for credit check', 'identity', {
			hasIdNumber: !!idNumber, hasFirstName: !!firstName, hasSurname: !!surname,
			hasSex: !!sex, hasDob: !!dobRaw, hasMobile: !!mobileNumber,
		});
	}

	const dobDate = dobRaw instanceof Date ? dobRaw : new Date(String(dobRaw));
	if (Number.isNaN(dobDate.getTime())) {
		throw new CreditCheckBusinessException('Invalid date of birth for credit check', 'identity');
	}
	const dateOfBirthIso = dobDate.toISOString().slice(0, 10);

	const genderNumber = mapSexToGenderNumber(sex);

	const mobile = mobileNumber.startsWith('+') || mobileNumber.startsWith(mobileCountryCode)
		? mobileNumber
		: `${mobileCountryCode}${mobileNumber}`;

	return { idNumber, firstName, surname, genderNumber, dateOfBirthIso, mobile };
}

/**
 * Ordered processor logic. See docs/credit info/06-processor-flow.md.
 *
 * One deliberate reordering vs. that doc: identity is resolved and validated
 * BEFORE the InProgress claim is inserted (doc lists claim-insert as step 4,
 * identity as step 5). CreditCheck.NationalId is NOT NULL, so the claim
 * can't be written without a valid identity anyway, and resolving identity
 * first avoids leaving an orphaned InProgress row when identity data is bad.
 * The invariant the doc cares about — the claim exists before any bureau
 * call — is preserved.
 */
export async function processCreditCheckJob(job: Job<CreditCheckJobData>) {
	const { applicationId, userId, inquiryReason, consentGranted, consentSource } = job.data;

	console.log(`[Credit Check Job] Processing application ${applicationId} for user ${userId}`);

	// DEFENSE IN DEPTH — the trigger already gates on this flag before
	// enqueueing, but a job may sit queued across a flag flip. Return
	// normally (don't throw) so Bull marks it completed and removes it
	// (removeOnComplete) rather than burning a retry/blocking the userId
	// jobId with a permanent failure. No claim exists yet, so nothing to
	// undo; the application's credit_check_status is left as-is (Pending)
	// for a future submission or manual retry to pick up once re-enabled.
	const creditCheckEnabled = await isCreditCheckEnabled();
	if (!creditCheckEnabled) {
		console.log(`[Credit Check Job] Credit check disabled via system settings - skipping application ${applicationId} without calling the bureau`);
		return { status: 'Pending', reason: 'credit-check-disabled' };
	}

	// 2. CONSENT GUARD — never call the bureau without consent.
	if (!consentGranted) {
		console.log(`[Credit Check Job] No consent for application ${applicationId}, failing immediately`);
		await QApplications.updateApplicationCreditCheckStatus(applicationId, 'Failed');
		return { status: 'Failed', reason: 'no-consent' };
	}

	// 3. REUSE CHECK (cache first, every attempt) — no bureau call if a valid
	// check exists within the last 30 days.
	const reuse = await QCreditChecks.findValidReuse(userId);
	if (reuse.length > 0) {
		const existing = reuse[0]!;
		await QAppCreditChecks.insertApplicationCreditCheck(applicationId, existing.CreditCheckId, consentGranted, consentSource);
		const status = existing.Status === 'NotFound' ? 'NotFound' : 'Complete';
		await QApplications.updateApplicationCreditCheckStatus(applicationId, status);
		console.log(`[Credit Check Job] Reused check ${existing.CreditCheckId} (${existing.Status}) for user ${userId}, application ${applicationId}`);
		return { status, reused: true, creditCheckId: existing.CreditCheckId };
	}

	// 4. INPROGRESS GUARD — a concurrent/retry attempt backs off instead of
	// racing a second bureau call.
	const inProgress = await QCreditChecks.findRecentInProgress(userId, env.CREDIT_CHECK_STALE_INPROGRESS_MINUTES);
	if (inProgress.length > 0) {
		console.log(`[Credit Check Job] Recent InProgress claim exists for user ${userId}, backing off (attempt ${job.attemptsMade + 1})`);
		throw new CreditCheckSystemException('credit-check-in-progress-backoff');
	}

	// 5. RESOLVE IDENTITY
	let identity: ResolvedIdentity;
	try {
		identity = await resolveIdentity(userId);
	} catch (err) {
		if (err instanceof CreditCheckBusinessException) {
			console.log(`[Credit Check Job] Identity resolution failed for user ${userId}: ${err.message}`);
			await QApplications.updateApplicationCreditCheckStatus(applicationId, 'Failed');
			return { status: 'Failed', reason: 'identity' };
		}
		throw err;
	}

	// Claim (InProgress row) — written before any bureau call.
	const creditCheckId = await QCreditChecks.insertInProgressClaim(userId, identity.idNumber);
	await job.update({ ...job.data, creditCheckId });

	try {
		// 6. BUREAU CALLS
		const jobContext = { applicationId };
		const cfg = await loadCreditinfoConfig();
		const accessToken = await getAccessToken(cfg, jobContext);

		const search = await smartSearchIndividual(cfg, accessToken, {
			idNumber: identity.idNumber,
			firstName: identity.firstName,
			surname: identity.surname,
			genderNumber: identity.genderNumber,
			dateOfBirthIso: identity.dateOfBirthIso,
			mobile: identity.mobile,
			inquiryReason,
		}, jobContext);

		if (!(search.callStatus === 'Success' && search.subjectStatus === 'SubjectFound')) {
			await QCreditChecks.markClaimNotFound(creditCheckId);
			await QAppCreditChecks.insertApplicationCreditCheck(applicationId, creditCheckId, consentGranted, consentSource);
			await QApplications.updateApplicationCreditCheckStatus(applicationId, 'NotFound');
			console.log(`[Credit Check Job] Subject not found for user ${userId} (application ${applicationId})`);
			return { status: 'NotFound', creditCheckId };
		}

		if (!search.subjectToken || !search.creditinfoId) {
			throw new CreditCheckSystemException('Smart search returned SubjectFound but missing subjectToken/creditinfoId');
		}

		const reportBody = await getCustomReport(cfg, accessToken, search.subjectToken, search.creditinfoId, identity.idNumber, jobContext);
		const reportToken = extractReportToken(reportBody);
		if (!reportToken) {
			throw new CreditCheckSystemException('Custom report response missing reportToken');
		}

		// Call 4 — PDF (non-fatal). A failure here must not discard an
		// already-paid-for structured report.
		let pdfBytes: Buffer | null = null;
		try {
			const pdf = await getReportPdf(cfg, accessToken, reportToken, jobContext);
			pdfBytes = Buffer.from(pdf.pdfBase64, 'base64');
		} catch (pdfErr: any) {
			console.warn(`[Credit Check Job] PDF fetch failed for report ${reportToken}, continuing without it: ${pdfErr.message || pdfErr}`);
		}

		// 7. EXTRACT
		const header = extractReportHeader(reportToken, reportBody);
		const contracts = extractContracts(reportBody);
		const paymentCalendar = extractPaymentCalendar(reportBody);
		const paymentIncidents = extractPaymentIncidents(reportBody);
		const judgements = extractJudgements(reportBody);
		const disputes = extractDisputes(reportBody);

		// 8. PERSIST (one transaction)
		await withTransaction(async (qr) => {
			await QCreditReports.insertCreditReportHeader(header, qr);
			for (const c of contracts) {
				await QCreditReports.insertCreditContract(reportToken, c, qr);
			}
			for (const item of paymentCalendar) {
				await QCreditReports.insertCreditPaymentCalendar(reportToken, item, qr);
			}
			for (const item of paymentIncidents) {
				await QCreditReports.insertCreditPaymentIncident(reportToken, item, qr);
			}
			for (const item of judgements) {
				await QCreditReports.insertCreditJudgement(reportToken, item, qr);
			}
			for (const item of disputes) {
				await QCreditReports.insertCreditDispute(reportToken, item, qr);
			}
			if (pdfBytes) {
				await QCreditReports.insertCreditReportPdf(reportToken, header.reportReference, pdfBytes, qr);
			}
			await QCreditChecks.markClaimValid(creditCheckId, reportToken, header.creditinfoId, qr);
			await QAppCreditChecks.insertApplicationCreditCheck(applicationId, creditCheckId, consentGranted, consentSource, qr);
		});

		// 9. ENRICH (no workflow transition, no credit decision)
		await QApplications.updateApplicationCreditCheckStatus(applicationId, 'Complete');

		console.log(`[Credit Check Job] Completed for application ${applicationId} (report ${reportToken}, pdf=${pdfBytes ? 'stored' : 'missing'})`);
		return { status: 'Complete', creditCheckId, reportToken };
	} catch (err: any) {
		if (err instanceof CreditCheckBusinessException) {
			console.log(`[Credit Check Job] Business exception for application ${applicationId}, failing immediately: ${err.message}`);
			await QCreditChecks.markClaimFailed(creditCheckId, err.message);
			await QApplications.updateApplicationCreditCheckStatus(applicationId, 'Failed');
			return { status: 'Failed', reason: err.message };
		}

		if (err instanceof CreditCheckSystemException) {
			console.log(`[Credit Check Job] System exception for application ${applicationId}, will retry (attempt ${job.attemptsMade + 1}/${job.opts.attempts ?? 3}): ${err.message}`);
			throw err;
		}

		if (isSystemError(err)) {
			console.log(`[Credit Check Job] Classified as system error for application ${applicationId}, will retry`);
			throw new CreditCheckSystemException(err.message || 'Unexpected system error', err);
		}

		console.log(`[Credit Check Job] Classified as business error for application ${applicationId}, failing immediately`);
		await QCreditChecks.markClaimFailed(creditCheckId, err.message || 'Unknown error');
		await QApplications.updateApplicationCreditCheckStatus(applicationId, 'Failed');
		return { status: 'Failed', reason: err.message || 'unknown' };
	}
}

export function onJobCompleted(job: Job<CreditCheckJobData>, result: any) {
	console.log(`[Credit Check Job] Job ${job.id} completed:`, {
		applicationId: job.data.applicationId,
		status: result?.status,
		attempts: job.attemptsMade,
	});
}

/**
 * Handle job failure after all retry attempts are exhausted. Only touches
 * the CreditCheck row this specific attempt claimed (job.data.creditCheckId);
 * a row created by a different attempt is left for the stale-InProgress
 * reclaim sweep to resolve.
 */
export async function onJobFailed(job: Job<CreditCheckJobData>, err: Error) {
	console.error(`[Credit Check Job] Job ${job.id} failed after ${job.attemptsMade} attempts:`, {
		applicationId: job.data.applicationId,
		error: err.message,
	});

	try {
		if (job.data.creditCheckId) {
			await QCreditChecks.markClaimFailed(
				job.data.creditCheckId,
				`Processing failed after ${job.attemptsMade} attempts: ${err.message}`
			);
		}
		await QApplications.updateApplicationCreditCheckStatus(job.data.applicationId, 'Failed');
	} catch (updateError) {
		console.error('[Credit Check Job] Failed to update application after job failure:', updateError);
	}
}
