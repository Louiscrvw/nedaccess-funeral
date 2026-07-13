import type { CreditReportHeaderInput, CreditContractInput } from '../queries/creditReports';

/**
 * Extraction from the Call 3 (custom report) bureau response into DB-ready
 * shapes. See docs/credit info/05-extraction-and-persistence.md.
 *
 * Critical rules encoded here:
 * 1. Always read `.value`, never `.localValue`.
 * 2. A missing branch means "no data" -> null/undefined, NOT zero. Every
 *    getter below is guarded per-field and returns null on any missing hop.
 * 3. Every header/contract object built here is a fresh object per call —
 *    there is no shared mutable state, so there is no stale-value carryover
 *    between subjects (satisfies the "clear before extraction" rule by
 *    construction rather than by explicit reset).
 * 4. Collections are always mapped with .map()/for-of over whatever length
 *    the bureau returns (0..n), never assuming exactly one row.
 */

function get(obj: any, path: string): any {
	if (obj == null) return undefined;
	const parts = path.split('.');
	let cur = obj;
	for (const p of parts) {
		if (cur == null) return undefined;
		cur = cur[p];
	}
	return cur;
}

function num(obj: any, path: string): number | null {
	const v = get(obj, path);
	if (v === undefined || v === null || v === '') return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}

function str(obj: any, path: string): string | null {
	const v = get(obj, path);
	if (v === undefined || v === null) return null;
	return String(v);
}

/** Amount nodes look like { value, localValue }. Always read .value. */
function amount(obj: any, path: string): number | null {
	return num(obj, `${path}.value`);
}

/**
 * Bureau timestamps arrive as bare ISO strings with no timezone suffix.
 * Treat them as UTC explicitly (append Z) rather than letting the runtime
 * guess local time, then hand back a Date for the DATETIME2/DATE column.
 */
function parseBureauDate(obj: any, path: string): Date | null {
	const raw = get(obj, path);
	if (!raw || typeof raw !== 'string') return null;
	const hasTz = /[zZ]$|[+\-]\d{2}:\d{2}$/.test(raw);
	const iso = hasTz ? raw : `${raw}Z`;
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Extract the CreditReport header scalars from the full call-3 response body
 * (the parsed JSON, i.e. what axios put in `resp.data`).
 */
export function extractReportHeader(reportToken: string, body: any): CreditReportHeaderInput {
	return {
		reportToken,
		reportReference: str(body, 'data.report.reportInfo.reportReferenceNumber'),
		creditinfoId: num(body, 'data.creditinfoId'),
		subjectToken: str(body, 'data.report.reportInfo.subjectToken'),
		requestStatus: str(body, 'data.requestStatus') || 'Unknown',
		reportCreatedUtc: parseBureauDate(body, 'data.report.reportInfo.reportCreatedDate'),
		subscriber: str(body, 'data.report.reportInfo.subscriber'),
		cipScore: num(body, 'data.report.dashboard.cip.score'),
		cipGrade: str(body, 'data.report.dashboard.cip.grade'),
		cipTrend: str(body, 'data.report.dashboard.cip.trend'),
		pastDueAmount: amount(body, 'data.report.dashboard.paymentsProfile.pastDueAmountSum'),
		installmentAmount: amount(body, 'data.report.dashboard.paymentsProfile.installmentAmountSum'),
		outstandingAmount: amount(body, 'data.report.dashboard.paymentsProfile.outstandingAmountSum'),
		totalOpenAmount: amount(body, 'data.report.dashboard.paymentsProfile.totalAmountSumOpen'),
		worstPastDueDaysCurrent: num(body, 'data.report.dashboard.paymentsProfile.worstPastDueDaysCurrent'),
		worstPastDueDays12m: num(body, 'data.report.dashboard.paymentsProfile.worstPastDueDaysForLast12Months'),
		openContracts: num(body, 'data.report.dashboard.paymentsProfile.openContracts'),
		closedContracts: num(body, 'data.report.dashboard.paymentsProfile.closedContracts'),
		numberOfJudgements: num(body, 'data.report.dashboard.economicData.numberOfJudgements'),
		judgementsTotal: amount(body, 'data.report.dashboard.economicData.totalAmountOfJudgements'),
		publicDefaults: num(body, 'data.report.dashboard.paymentIncidents.publicDefaults'),
		publicDefaultsAmount: amount(body, 'data.report.dashboard.paymentIncidents.publicDefaultsTotalAmount'),
		activeContractDisputes: num(body, 'data.report.dashboard.disputes.activeContractDisputes'),
		courtRegisteredDisputes: num(body, 'data.report.dashboard.disputes.numberOfCourtRegisteredDisputes'),
		inquiries1m: num(body, 'data.report.inquiries.summary.numberOfInquiriesLast1Month'),
		inquiries3m: num(body, 'data.report.inquiries.summary.numberOfInquiriesLast3Months'),
		inquiries6m: num(body, 'data.report.inquiries.summary.numberOfInquiriesLast6Months'),
		inquiries12m: num(body, 'data.report.dashboard.inquiries.inquiriesForLast12Months'),
	};
}

/** `$.data.report.contracts.contractList[]` -> CreditContract rows. */
export function extractContracts(body: any): CreditContractInput[] {
	const list = get(body, 'data.report.contracts.contractList');
	if (!Array.isArray(list)) return [];
	return list.map((c: any) => ({
		artificialCode: str(c, 'artificialCode'),
		subscriber: str(c, 'subscriber'),
		contractCode: str(c, 'contractCode'),
		typeOfContract: str(c, 'typeOfContract'),
		contractSubtype: str(c, 'contractSubtype'),
		contractStatus: str(c, 'contractStatus'),
		phaseOfContract: str(c, 'phaseOfContract'),
		purposeOfFinancing: str(c, 'purposeOfFinancing'),
		roleOfClient: str(c, 'roleOfClient'),
		totalAmount: amount(c, 'totalAmount'),
		currentBalance: amount(c, 'currentBalance'),
		pastDueAmount: amount(c, 'pastDueAmount'),
		pastDueDays: num(c, 'pastDueDays'),
		installmentAmount: amount(c, 'installmentAmount'),
		startDate: parseBureauDate(c, 'startDate'),
		dateOfLastPayment: parseBureauDate(c, 'dateOfLastPayment'),
		accountClosureDate: parseBureauDate(c, 'accountClosureDate'),
		lastUpdate: parseBureauDate(c, 'lastUpdate'),
	}));
}

/** `$.data.report.contractSummary.paymentCalendarList[]` -> raw rows (see creditReports.ts). */
export function extractPaymentCalendar(body: any): unknown[] {
	const list = get(body, 'data.report.contractSummary.paymentCalendarList');
	return Array.isArray(list) ? list : [];
}

/** `$.data.report.paymentIncidentList.paymentIncidentList[]` -> raw rows. */
export function extractPaymentIncidents(body: any): unknown[] {
	const list = get(body, 'data.report.paymentIncidentList.paymentIncidentList');
	return Array.isArray(list) ? list : [];
}

/** `$.data.report.judgements.reportJudgementList[]` -> raw rows. */
export function extractJudgements(body: any): unknown[] {
	const list = get(body, 'data.report.judgements.reportJudgementList');
	return Array.isArray(list) ? list : [];
}

/** `$.data.report.disputes.disputeList[]` -> raw rows. */
export function extractDisputes(body: any): unknown[] {
	const list = get(body, 'data.report.disputes.disputeList');
	return Array.isArray(list) ? list : [];
}

/** `$.data.report.reportInfo.reportToken` — the join key for calls 3 -> 4 and all child tables. */
export function extractReportToken(body: any): string | null {
	return str(body, 'data.report.reportInfo.reportToken');
}
