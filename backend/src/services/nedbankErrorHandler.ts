import { AxiosError } from 'axios';
import { logger } from '../utils/logger';
import type { NedAccessApiError } from '../types/nedbank/funeral.types';

const SENSITIVE_HEADERS = ['x-ibm-client-id', 'x-ibm-client-secret'];

/**
 * Normalise an error from a Nedbank upstream call into a consistent
 * NedAccessApiError shape suitable for returning to the frontend.
 */
export function handleNedbankError(error: unknown): NedAccessApiError {
  if (error instanceof AxiosError) {
    const status = error.response?.status ?? 500;
    const body = error.response?.data;

    // Mask sensitive headers before logging
    const safeHeaders = { ...(error.config?.headers ?? {}) };
    for (const h of SENSITIVE_HEADERS) {
      if (safeHeaders[h]) safeHeaders[h] = '***';
    }

    logger.error('[Nedbank upstream] API error', {
      status,
      url: error.config?.url,
      method: error.config?.method?.toUpperCase(),
      headers: safeHeaders,
      responseBody: typeof body === 'object' ? body : String(body).substring(0, 500),
    });

    const txId = error.config?.headers?.['x-ned-transaction-id'] as string | undefined;
    const result: NedAccessApiError = {
      statusCode: status,
      resultCode: body?.resultCode ?? 'UPSTREAM_ERROR',
      resultDescription: body?.resultDescription ?? error.message,
    };
    if (txId) result.transactionId = txId;
    if (body !== undefined) result.upstream = body;
    return result;
  }

  // Non-Axios error (unexpected)
  const msg = error instanceof Error ? error.message : String(error);
  logger.error('[Nedbank upstream] Unexpected error', { message: msg });

  return {
    statusCode: 500,
    resultCode: 'INTERNAL_ERROR',
    resultDescription: msg,
  };
}
