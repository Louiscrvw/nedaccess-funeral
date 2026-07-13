/**
 * Credit Check Error Classes
 *
 * Distinguishes between system errors (retriable — bureau unreachable, timeouts,
 * 5xx) and business errors (non-retriable — no consent, bad identity data,
 * SubjectNotFound is NOT an error at all, it's handled as a normal outcome).
 */

/**
 * System exceptions - retriable errors.
 * Bureau network/5xx failures, DB write failures mid-persist, timeouts.
 */
export class CreditCheckSystemException extends Error {
	constructor(message: string, public cause?: Error) {
		super(message);
		this.name = 'CreditCheckSystemException';

		if (Error.captureStackTrace) {
			Error.captureStackTrace(this, CreditCheckSystemException);
		}
		if (cause && cause.stack) {
			this.stack = `${this.stack}\nCaused by: ${cause.stack}`;
		}
	}
}

/**
 * Business exceptions - non-retriable errors.
 * Missing consent, missing/invalid identity fields, bureau 4xx rejection.
 */
export class CreditCheckBusinessException extends Error {
	constructor(message: string, public code?: string, public details?: any) {
		super(message);
		this.name = 'CreditCheckBusinessException';

		if (Error.captureStackTrace) {
			Error.captureStackTrace(this, CreditCheckBusinessException);
		}
	}
}

/**
 * Determine if an error is a system exception (retriable).
 */
export function isSystemError(error: any): boolean {
	if (error instanceof CreditCheckSystemException) return true;
	if (error instanceof CreditCheckBusinessException) return false;

	// Network errors (retriable)
	if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT' || error.code === 'ENOTFOUND' || error.code === 'ECONNABORTED') {
		return true;
	}

	// Axios/HTTP errors
	const status = error.response?.status ?? error.status;
	if (status !== undefined) {
		if (status === 429 || status >= 500) return true; // throttled / bureau outage - retriable
		if (status >= 400) return false; // bad request / auth / not found - not retriable
	}

	if (error.name === 'TimeoutError' || (typeof error.message === 'string' && error.message.toLowerCase().includes('timeout'))) {
		return true;
	}

	// Default to business error (no retry) unless explicitly classified as system
	return false;
}
