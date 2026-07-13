import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import {
	loadCreditinfoConfig,
	getAccessToken,
	smartSearchIndividual,
	getCustomReport,
	getReportPdf,
	mapSexToGenderNumber,
} from '../services/creditinfoClient';
import { extractReportToken } from '../services/creditCheckExtraction';
import { CreditCheckSystemException, CreditCheckBusinessException } from '../services/creditCheckErrors';

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
	(req: Request, res: Response, next: NextFunction) =>
		fn(req, res, next).catch(next);

router.use(requireAuth, requireRole('admin'), requireCapability(ADMIN_CAPABILITIES.SYSTEM_SETTINGS));

/**
 * POST /admin/credit-check-api-test/run-full-check
 *
 * Runs all 4 Creditinfo bureau calls in sequence against the QA environment
 * using a manually-supplied identity. Zero database writes — no CreditCheck,
 * CreditReport, or ApplicationCreditCheck rows are created.
 *
 * PRODUCTION is hard-blocked: test enquiries create real paid hard-enquiries
 * on a subject's credit file and cost money, so they must never run from this
 * screen outside QA (mirrors the issuePolicy PRODUCTION block in admin.funeralApiTest.ts).
 */
router.post('/credit-check-api-test/run-full-check', wrap(async (req, res) => {
	const { environment = 'QA', identity } = req.body as {
		environment?: string;
		identity?: {
			idNumber?: string;
			firstName?: string;
			surname?: string;
			sex?: string;
			dateOfBirthIso?: string;
			mobile?: string;
			inquiryReason?: string;
		};
	};

	if (environment !== 'QA') {
		res.status(403).json({
			error: 'production_blocked',
			message: 'Credit bureau test calls are blocked against PRODUCTION to prevent real paid enquiries.',
		});
		return;
	}

	if (!identity) {
		res.status(400).json({ error: 'identity is required' });
		return;
	}

	const { idNumber, firstName, surname, sex, dateOfBirthIso, mobile, inquiryReason = 'CustomerInquiry' } = identity;

	const missing = ['idNumber', 'firstName', 'surname', 'sex', 'dateOfBirthIso', 'mobile'].filter(
		(f) => !(identity as any)[f]
	);
	if (missing.length > 0) {
		res.status(400).json({ error: 'missing_identity_fields', fields: missing });
		return;
	}

	const context = { actorUserId: String((req as any).user?.id ?? 'unknown') };

	type StepResult =
		| { success: true; durationMs: number; data?: unknown; pdfBase64?: string; byteSize?: number }
		| { success: false; durationMs: number; error: unknown }
		| { skipped: true };

	const steps: {
		token: StepResult;
		search: StepResult;
		report: StepResult;
		pdf: StepResult;
	} = {
		token: { skipped: true },
		search: { skipped: true },
		report: { skipped: true },
		pdf: { skipped: true },
	};

	let overallStatus: 'Complete' | 'NotFound' | 'Failed' = 'Failed';

	// Step 1 — Token
	let cfg: Awaited<ReturnType<typeof loadCreditinfoConfig>>;
	let accessToken: string;
	{
		const t0 = Date.now();
		try {
			cfg = await loadCreditinfoConfig('QA');
			accessToken = await getAccessToken(cfg, context);
			steps.token = { success: true, durationMs: Date.now() - t0 };
		} catch (err: any) {
			steps.token = { success: false, durationMs: Date.now() - t0, error: formatError(err) };
			res.json({ overallStatus: 'Failed', steps });
			return;
		}
	}

	// Step 2 — Smart Search
	let genderNumber: number;
	try {
		genderNumber = mapSexToGenderNumber(sex);
	} catch (err: any) {
		res.status(400).json({ error: 'invalid_sex', message: err.message });
		return;
	}

	{
		const t0 = Date.now();
		try {
			const searchResult = await smartSearchIndividual(cfg!, accessToken!, {
				idNumber: idNumber!,
				firstName: firstName!,
				surname: surname!,
				genderNumber,
				dateOfBirthIso: dateOfBirthIso!,
				mobile: mobile!,
				inquiryReason,
			}, context);

			steps.search = { success: true, durationMs: Date.now() - t0, data: searchResult };

			if (!(searchResult.callStatus === 'Success' && searchResult.subjectStatus === 'SubjectFound')) {
				overallStatus = 'NotFound';
				res.json({ overallStatus, steps });
				return;
			}

			if (!searchResult.subjectToken || !searchResult.creditinfoId) {
				steps.search = {
					success: false,
					durationMs: Date.now() - t0,
					error: 'SubjectFound but missing subjectToken/creditinfoId',
				};
				res.json({ overallStatus: 'Failed', steps });
				return;
			}

			// Step 3 — Custom Report
			{
				const t1 = Date.now();
				try {
					const reportBody = await getCustomReport(
						cfg!,
						accessToken!,
						searchResult.subjectToken,
						searchResult.creditinfoId,
						idNumber!,
						context
					);
					steps.report = { success: true, durationMs: Date.now() - t1, data: reportBody };

					const reportToken = extractReportToken(reportBody);

					// Step 4 — PDF (non-fatal: a failed PDF never discards a good paid report)
					{
						const t2 = Date.now();
						try {
							if (!reportToken) throw new Error('Report response missing reportToken');
							const pdfResult = await getReportPdf(cfg!, accessToken!, reportToken, context);
							steps.pdf = {
								success: true,
								durationMs: Date.now() - t2,
								pdfBase64: pdfResult.pdfBase64,
								byteSize: Math.round((pdfResult.pdfBase64.length * 3) / 4),
							};
						} catch (pdfErr: any) {
							steps.pdf = { success: false, durationMs: Date.now() - t2, error: formatError(pdfErr) };
						}
					}

					overallStatus = 'Complete';
				} catch (reportErr: any) {
					steps.report = { success: false, durationMs: Date.now() - t1, error: formatError(reportErr) };
				}
			}
		} catch (searchErr: any) {
			steps.search = { success: false, durationMs: Date.now() - t0, error: formatError(searchErr) };
		}
	}

	res.json({ overallStatus, steps });
}));

function formatError(err: any): unknown {
	if (err instanceof CreditCheckSystemException || err instanceof CreditCheckBusinessException) {
		return { type: err.name, message: err.message };
	}
	return { message: err?.message ?? String(err) };
}

export default router;
