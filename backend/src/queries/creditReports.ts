import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

export interface CreditReportHeaderInput {
	reportToken: string;
	reportReference: string | null;
	creditinfoId: number | null;
	subjectToken: string | null;
	requestStatus: string;
	reportCreatedUtc: Date | null;
	subscriber: string | null;
	cipScore: number | null;
	cipGrade: string | null;
	cipTrend: string | null;
	pastDueAmount: number | null;
	installmentAmount: number | null;
	outstandingAmount: number | null;
	totalOpenAmount: number | null;
	worstPastDueDaysCurrent: number | null;
	worstPastDueDays12m: number | null;
	openContracts: number | null;
	closedContracts: number | null;
	numberOfJudgements: number | null;
	judgementsTotal: number | null;
	publicDefaults: number | null;
	publicDefaultsAmount: number | null;
	activeContractDisputes: number | null;
	courtRegisteredDisputes: number | null;
	inquiries1m: number | null;
	inquiries3m: number | null;
	inquiries6m: number | null;
	inquiries12m: number | null;
}

/**
 * Insert the CreditReport header row. Every optional column is NULL-safe by
 * construction — the extraction step (creditCheckExtraction.ts) is responsible
 * for turning "missing branch" into NULL rather than 0 (see
 * docs/credit info/05-extraction-and-persistence.md rule #2).
 */
export async function insertCreditReportHeader(h: CreditReportHeaderInput, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`INSERT INTO CreditReport (
		   ReportToken, ReportReference, CreditinfoId, SubjectToken, RequestStatus, ReportCreatedUtc,
		   Subscriber, CipScore, CipGrade, CipTrend, PastDueAmount, InstallmentAmount, OutstandingAmount,
		   TotalOpenAmount, WorstPastDueDaysCurrent, WorstPastDueDays12m, OpenContracts, ClosedContracts,
		   NumberOfJudgements, JudgementsTotal, PublicDefaults, PublicDefaultsAmount, ActiveContractDisputes,
		   CourtRegisteredDisputes, Inquiries1m, Inquiries3m, Inquiries6m, Inquiries12m
		 ) VALUES (
		   @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12,
		   @13, @14, @15, @16, @17, @18, @19, @20, @21, @22, @23, @24, @25, @26
		 )`,
		[
			h.reportToken, h.reportReference, h.creditinfoId, h.subjectToken, h.requestStatus, h.reportCreatedUtc,
			h.subscriber, h.cipScore, h.cipGrade, h.cipTrend, h.pastDueAmount, h.installmentAmount, h.outstandingAmount,
			h.totalOpenAmount, h.worstPastDueDaysCurrent, h.worstPastDueDays12m, h.openContracts, h.closedContracts,
			h.numberOfJudgements, h.judgementsTotal, h.publicDefaults, h.publicDefaultsAmount, h.activeContractDisputes,
			h.courtRegisteredDisputes, h.inquiries1m, h.inquiries3m, h.inquiries6m, h.inquiries12m,
		],
		runner
	);
}

export interface CreditContractInput {
	artificialCode: string | null;
	subscriber: string | null;
	contractCode: string | null;
	typeOfContract: string | null;
	contractSubtype: string | null;
	contractStatus: string | null;
	phaseOfContract: string | null;
	purposeOfFinancing: string | null;
	roleOfClient: string | null;
	totalAmount: number | null;
	currentBalance: number | null;
	pastDueAmount: number | null;
	pastDueDays: number | null;
	installmentAmount: number | null;
	startDate: Date | null;
	dateOfLastPayment: Date | null;
	accountClosureDate: Date | null;
	lastUpdate: Date | null;
}

export async function insertCreditContract(
	reportToken: string,
	c: CreditContractInput,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`INSERT INTO CreditContract (
		   ReportToken, ArtificialCode, Subscriber, ContractCode, TypeOfContract, ContractSubtype, ContractStatus,
		   PhaseOfContract, PurposeOfFinancing, RoleOfClient, TotalAmount, CurrentBalance, PastDueAmount,
		   PastDueDays, InstallmentAmount, StartDate, DateOfLastPayment, AccountClosureDate, LastUpdate
		 ) VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16, @17, @18)`,
		[
			reportToken, c.artificialCode, c.subscriber, c.contractCode, c.typeOfContract, c.contractSubtype, c.contractStatus,
			c.phaseOfContract, c.purposeOfFinancing, c.roleOfClient, c.totalAmount, c.currentBalance, c.pastDueAmount,
			c.pastDueDays, c.installmentAmount, c.startDate, c.dateOfLastPayment, c.accountClosureDate, c.lastUpdate,
		],
		runner
	);
}

/**
 * The four remaining collections (payment calendar, payment incidents,
 * judgements, disputes) don't have a confirmed bureau field schema yet
 * (only CreditContract's columns are specified in docs/credit info/01-data-model.md).
 * Each row is stored as-is so no data is lost; add typed columns once the
 * real Creditinfo response shape for these branches is confirmed.
 */
async function insertRawChildRow(table: string, reportToken: string, item: unknown, runner?: QueryRunner): Promise<void> {
	await runQuery<any>(
		`INSERT INTO ${table} (ReportToken, RawJson) VALUES (@0, @1)`,
		[reportToken, JSON.stringify(item)],
		runner
	);
}

export const insertCreditPaymentCalendar = (reportToken: string, item: unknown, runner?: QueryRunner) =>
	insertRawChildRow('CreditPaymentCalendar', reportToken, item, runner);

export const insertCreditPaymentIncident = (reportToken: string, item: unknown, runner?: QueryRunner) =>
	insertRawChildRow('CreditPaymentIncident', reportToken, item, runner);

export const insertCreditJudgement = (reportToken: string, item: unknown, runner?: QueryRunner) =>
	insertRawChildRow('CreditJudgement', reportToken, item, runner);

export const insertCreditDispute = (reportToken: string, item: unknown, runner?: QueryRunner) =>
	insertRawChildRow('CreditDispute', reportToken, item, runner);

/**
 * Decoded PDF bytes only — never the Base64 string (see log-hygiene rule in
 * docs/credit info/05-extraction-and-persistence.md).
 */
export async function insertCreditReportPdf(
	reportToken: string,
	fileName: string | null,
	pdfBytes: Buffer,
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(
		`INSERT INTO CreditReportPdf (ReportToken, FileName, ContentType, PdfBytes, ByteSize)
		 VALUES (@0, @1, 'application/pdf', @2, @3)`,
		[reportToken, fileName, pdfBytes as any, pdfBytes.length],
		runner
	);
}

export async function getCreditReportPdfByToken(reportToken: string): Promise<any[]> {
	return runQuery<any[]>(
		'SELECT TOP 1 Id, ReportToken, FileName, ContentType, PdfBytes, ByteSize FROM CreditReportPdf WHERE ReportToken = @0',
		[reportToken]
	);
}

export async function getCreditReportByToken(reportToken: string): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 * FROM CreditReport WHERE ReportToken = @0', [reportToken]);
}
