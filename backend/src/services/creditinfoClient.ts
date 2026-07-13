import axios from 'axios';
import { env } from '../config/env';
import { getServiceConfig } from '../queries/apiConfigurations';
import { CreditCheckSystemException, CreditCheckBusinessException } from './creditCheckErrors';
import { logExternalApiCall } from './externalApiCallLogger';
import { maskPii, safeJsonStringify } from './piiMasking';

const SERVICE_KEY = 'CREDITINFO';
const TIMEOUT_MS = 30_000;

export interface CreditinfoConfig {
	authHost: string;
	dataHost: string;
	clientId: string;
	clientSecret: string;
	scope: string;
	environment: string;
}

/**
 * Optional logging context forwarded from call sites (worker job or test route).
 * Never required — all fields optional so call sites can omit what they don't have.
 */
export interface CreditinfoCallContext {
	applicationId?: number | null;
	actorUserId?: string | null;
	correlationId?: string | null;
}

/**
 * Load config for a specific environment.
 * Defaults to env.CREDITINFO_ENVIRONMENT (the server's fixed env-var) so that
 * existing call sites (the worker) keep working without any argument.
 */
async function loadConfig(environment: string = env.CREDITINFO_ENVIRONMENT): Promise<CreditinfoConfig> {
	const cfg = await getServiceConfig(SERVICE_KEY, environment);
	const authHost = cfg['AUTH_HOST'];
	const dataHost = cfg['DATA_HOST'];
	if (!authHost || !dataHost) {
		throw new CreditCheckSystemException(
			`Creditinfo config missing AUTH_HOST/DATA_HOST for environment ${environment}. Configure via Admin > Credit Bureau Testing > Configuration (service_key=CREDITINFO).`
		);
	}
	return {
		authHost,
		dataHost,
		clientId: cfg['CLIENT_ID'] || '',
		clientSecret: cfg['CLIENT_SECRET'] || '',
		scope: cfg['SCOPE'] || '',
		environment,
	};
}

// ---------------------------------------------------------------------------
// Call 1 — token.  Reused across subjects in a batch until near expiry
// (docs/credit info/04-bureau-calls.md). Cached per auth-host so QA and
// PRODUCTION tokens can never bleed across environments.
// ---------------------------------------------------------------------------
const tokenCache = new Map<string, { accessToken: string; expiresAtMs: number }>();
const TOKEN_EXPIRY_SAFETY_MS = 60_000;

async function fetchAccessToken(cfg: CreditinfoConfig, context?: CreditinfoCallContext): Promise<string> {
	const body = new URLSearchParams();
	body.set('client_id', cfg.clientId);
	body.set('client_secret', cfg.clientSecret);
	body.set('scope', cfg.scope);
	body.set('grant_type', 'client_credentials');

	const url = `${cfg.authHost}/connect/token`;
	const start = Date.now();
	let statusCode: number | undefined;

	try {
		const resp = await axios.post(url, body.toString(), {
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			timeout: TIMEOUT_MS,
		});
		statusCode = resp.status;
		const accessToken = resp.data?.access_token;
		const expiresIn = Number(resp.data?.expires_in) || 3600;
		if (!accessToken) {
			throw new CreditCheckSystemException('Creditinfo token response missing access_token');
		}
		tokenCache.set(cfg.authHost, { accessToken, expiresAtMs: Date.now() + expiresIn * 1000 });

		await logExternalApiCall({
			serviceKey: SERVICE_KEY,
			environment: cfg.environment,
			operation: 'token',
			method: 'POST',
			url,
			durationMs: Date.now() - start,
			statusCode: statusCode ?? null,
			requestBody: { grant_type: 'client_credentials', client_id: cfg.clientId, scope: cfg.scope, client_secret: '***' },
			responseBody: { token_type: resp.data?.token_type, expires_in: resp.data?.expires_in, access_token: '***' },
			applicationId: context?.applicationId ?? null,
			actorUserId: context?.actorUserId ?? null,
			correlationId: context?.correlationId ?? null,
		});

		return accessToken;
	} catch (err: any) {
		const durationMs = Date.now() - start;
		if (!(err instanceof CreditCheckSystemException)) {
			await logExternalApiCall({
				serviceKey: SERVICE_KEY,
				environment: cfg.environment,
				operation: 'token',
				method: 'POST',
				url,
				durationMs,
				statusCode: statusCode ?? err.response?.status ?? null,
				requestBody: { grant_type: 'client_credentials', client_id: cfg.clientId, scope: cfg.scope, client_secret: '***' },
				error: maskPii({ message: err.message, code: err.code }),
				applicationId: context?.applicationId ?? null,
				actorUserId: context?.actorUserId ?? null,
				correlationId: context?.correlationId ?? null,
			});
		}
		if (err instanceof CreditCheckSystemException) throw err;
		throw new CreditCheckSystemException(`Creditinfo token request failed: ${err.message || err}`, err);
	}
}

export async function getAccessToken(cfg: CreditinfoConfig, context?: CreditinfoCallContext): Promise<string> {
	const cached = tokenCache.get(cfg.authHost);
	if (cached && cached.expiresAtMs - TOKEN_EXPIRY_SAFETY_MS > Date.now()) {
		return cached.accessToken;
	}
	return fetchAccessToken(cfg, context);
}

function authHeaders(accessToken: string) {
	return { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
}

// ---------------------------------------------------------------------------
// Call 2 — Smart Search Individual
// ---------------------------------------------------------------------------
export interface SmartSearchIdentity {
	idNumber: string;
	firstName: string;
	surname: string;
	genderNumber: number;
	dateOfBirthIso: string; // yyyy-MM-dd
	mobile: string;
	inquiryReason: string;
}

export interface SmartSearchResult {
	callStatus: string;
	subjectStatus: string; // 'SubjectFound' | 'SubjectNotFound'
	creditinfoId: number | null;
	subjectToken: string | null;
	referenceNumber: string | null;
}

export async function smartSearchIndividual(
	cfg: CreditinfoConfig,
	accessToken: string,
	identity: SmartSearchIdentity,
	context?: CreditinfoCallContext
): Promise<SmartSearchResult> {
	// dateOfBirth must be yyyy-MM-ddT00:00:00 with NO trailing Z (docs/credit info/04-bureau-calls.md)
	const dateOfBirth = `${identity.dateOfBirthIso}T00:00:00`;

	const payload = {
		consent: true,
		inquiryReasonText: null,
		inquiryReason: identity.inquiryReason,
		parameters: {
			idNumbersList: [{ idNumberType: 'NationalID', idNumber: identity.idNumber }],
			firstName: identity.firstName,
			presentSurname: identity.surname,
			gender: identity.genderNumber,
			dateOfBirth,
			mobilePhone: identity.mobile,
		},
		timeOut: 5,
		interactiveSearch: false,
	};

	const url = `${cfg.dataHost}/api/5.53/search/smart/individual`;
	const start = Date.now();
	let statusCode: number | undefined;

	try {
		const resp = await axios.post(url, payload, {
			headers: authHeaders(accessToken),
			timeout: TIMEOUT_MS,
		});
		statusCode = resp.status;
		const data = resp.data;

		await logExternalApiCall({
			serviceKey: SERVICE_KEY,
			environment: cfg.environment,
			operation: 'smartSearchIndividual',
			method: 'POST',
			url,
			durationMs: Date.now() - start,
			statusCode: statusCode ?? null,
			requestBody: maskPii(payload),
			responseBody: maskPii(data),
			applicationId: context?.applicationId ?? null,
			actorUserId: context?.actorUserId ?? null,
			correlationId: context?.correlationId ?? null,
		});

		return {
			callStatus: data?.status,
			subjectStatus: data?.data?.status,
			creditinfoId: data?.data?.creditinfoId ?? null,
			subjectToken: data?.data?.individualRecords?.[0]?.subjectToken ?? null,
			referenceNumber: data?.data?.referenceNumber ?? null,
		};
	} catch (err: any) {
		const durationMs = Date.now() - start;
		await logExternalApiCall({
			serviceKey: SERVICE_KEY,
			environment: cfg.environment,
			operation: 'smartSearchIndividual',
			method: 'POST',
			url,
			durationMs,
			statusCode: statusCode ?? err.response?.status ?? null,
			requestBody: maskPii(payload),
			error: maskPii({ message: err.message, code: err.code, status: err.response?.status }),
			applicationId: context?.applicationId ?? null,
			actorUserId: context?.actorUserId ?? null,
			correlationId: context?.correlationId ?? null,
		});
		if (err.response) {
			throw new CreditCheckSystemException(
				`Creditinfo smart search failed with HTTP ${err.response.status}`,
				err
			);
		}
		throw new CreditCheckSystemException(`Creditinfo smart search request failed: ${err.message || err}`, err);
	}
}

// ---------------------------------------------------------------------------
// Call 3 — Get Custom Report (with NationalID fallback on subject-not-found)
// ---------------------------------------------------------------------------
export async function getCustomReport(
	cfg: CreditinfoConfig,
	accessToken: string,
	subjectToken: string,
	creditinfoId: number,
	nationalId: string,
	context?: CreditinfoCallContext
): Promise<any> {
	const makePayload = (idNumber: number | string, idNumberType: 'CreditinfoId' | 'NationalID') => ({
		subjectToken,
		timeout: 5,
		sectionsList: ['CreditinfoReportPlus'],
		idNumber,
		idNumberType,
		inquiryReason: 36,
		subjectType: 'individual',
	});

	const url = `${cfg.dataHost}/api/5.53/reports/custom`;

	const callOnce = async (idNumber: number | string, idNumberType: 'CreditinfoId' | 'NationalID') => {
		const payload = makePayload(idNumber, idNumberType);
		const start = Date.now();
		let statusCode: number | undefined;
		try {
			const resp = await axios.post(url, payload, {
				headers: authHeaders(accessToken),
				timeout: TIMEOUT_MS,
			});
			statusCode = resp.status;
			await logExternalApiCall({
				serviceKey: SERVICE_KEY,
				environment: cfg.environment,
				operation: 'customReport',
				method: 'POST',
				url,
				durationMs: Date.now() - start,
				statusCode: statusCode ?? null,
				requestBody: maskPii(payload),
				responseBody: maskPii(resp.data),
				applicationId: context?.applicationId ?? null,
				actorUserId: context?.actorUserId ?? null,
				correlationId: context?.correlationId ?? null,
			});
			return resp;
		} catch (err: any) {
			await logExternalApiCall({
				serviceKey: SERVICE_KEY,
				environment: cfg.environment,
				operation: 'customReport',
				method: 'POST',
				url,
				durationMs: Date.now() - start,
				statusCode: statusCode ?? err.response?.status ?? null,
				requestBody: maskPii(payload),
				error: maskPii({ message: err.message, code: err.code, status: err.response?.status }),
				applicationId: context?.applicationId ?? null,
				actorUserId: context?.actorUserId ?? null,
				correlationId: context?.correlationId ?? null,
			});
			throw err;
		}
	};

	try {
		let resp = await callOnce(creditinfoId, 'CreditinfoId');

		const isSubjectNotFound = (r: any) =>
			String(r.data?.status || r.data?.data?.status || '').toLowerCase().includes('notfound');

		if (isSubjectNotFound(resp)) {
			// Fallback: retry once with NationalID (docs/credit info/04-bureau-calls.md)
			resp = await callOnce(nationalId, 'NationalID');
		}

		return resp.data;
	} catch (err: any) {
		if (err.response) {
			throw new CreditCheckSystemException(`Creditinfo custom report failed with HTTP ${err.response.status}`, err);
		}
		throw new CreditCheckSystemException(`Creditinfo custom report request failed: ${err.message || err}`, err);
	}
}

// ---------------------------------------------------------------------------
// Call 4 — Get Report PDF (non-fatal on failure — caller decides)
// ---------------------------------------------------------------------------
export interface ReportPdfResult {
	pdfBase64: string;
	requestStatus: string;
}

export async function getReportPdf(
	cfg: CreditinfoConfig,
	accessToken: string,
	reportToken: string,
	context?: CreditinfoCallContext
): Promise<ReportPdfResult> {
	const url = `${cfg.dataHost}/api/5.53/reports/pdf`;
	const start = Date.now();
	let statusCode: number | undefined;

	try {
		const resp = await axios.post(
			url,
			{ languageCode: 'en-GB', reportToken },
			{ headers: authHeaders(accessToken), timeout: TIMEOUT_MS }
		);
		statusCode = resp.status;
		const pdfBase64 = resp.data?.data?.report;
		const requestStatus = resp.data?.data?.requestStatus;
		if (!pdfBase64 || typeof pdfBase64 !== 'string' || !pdfBase64.startsWith('JVBERi0')) {
			throw new Error('PDF response missing or not a valid %PDF- payload');
		}
		const byteLength = Math.round((pdfBase64.length * 3) / 4);

		// Never log the Base64 PDF body — log metadata only (docs/credit info/05-extraction-and-persistence.md log hygiene)
		await logExternalApiCall({
			serviceKey: SERVICE_KEY,
			environment: cfg.environment,
			operation: 'reportPdf',
			method: 'POST',
			url,
			durationMs: Date.now() - start,
			statusCode: statusCode ?? null,
			requestBody: { languageCode: 'en-GB', reportToken },
			responseBody: { pdfOmitted: true, byteLength, requestStatus },
			applicationId: context?.applicationId ?? null,
			actorUserId: context?.actorUserId ?? null,
			correlationId: context?.correlationId ?? null,
		});

		return { pdfBase64, requestStatus };
	} catch (err: any) {
		await logExternalApiCall({
			serviceKey: SERVICE_KEY,
			environment: cfg.environment,
			operation: 'reportPdf',
			method: 'POST',
			url,
			durationMs: Date.now() - start,
			statusCode: statusCode ?? err.response?.status ?? null,
			requestBody: { languageCode: 'en-GB', reportToken },
			error: maskPii({ message: err.message, code: err.code }),
			applicationId: context?.applicationId ?? null,
			actorUserId: context?.actorUserId ?? null,
			correlationId: context?.correlationId ?? null,
		});
		// Never log the response body here (may contain the Base64 PDF).
		throw new CreditCheckSystemException(`Creditinfo PDF request failed: ${err.message || 'unknown error'}`);
	}
}

export { loadConfig as loadCreditinfoConfig };

/**
 * Map identity `sex` ('M' | 'F', see services/normalizeIdentity.ts) to the
 * numeric gender code the Creditinfo API expects. Mapping convention:
 * 1 = Male, 2 = Female (unquoted number in the request body).
 */
export function mapSexToGenderNumber(sex: string | null | undefined): number {
	const s = String(sex || '').trim().toUpperCase();
	if (s === 'M' || s === 'MALE') return 1;
	if (s === 'F' || s === 'FEMALE') return 2;
	throw new CreditCheckBusinessException(`Unrecognised sex/gender value for credit check: ${sex}`, 'identity');
}
