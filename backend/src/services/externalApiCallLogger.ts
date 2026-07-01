import { LogsDataSource } from '../config/typeorm.logs';
import { ExternalApiCallLog } from '../entities/logs/ExternalApiCallLog';
import { isExternalApiLoggingEnabled } from './featureFlags';
import { maskPii, safeJsonStringify } from './piiMasking';

export type ExternalApiCallLogParams = {
  serviceKey: string;
  environment: string;
  operation: string;
  method: string;
  url: string;
  correlationId?: string | null;
  applicationId?: number | null;
  actorUserId?: string | null;
  /** Quote/policy tracking ID extracted from request or response before PII masking. */
  trackingId?: string | null;
  query?: unknown;
  requestHeaders?: unknown;
  requestBody?: unknown;
  statusCode?: number | null;
  durationMs?: number | null;
  responseHeaders?: unknown;
  responseBody?: unknown;
  error?: unknown;
};

export async function logExternalApiCall(params: ExternalApiCallLogParams): Promise<void> {
  try {
    if (!(await isExternalApiLoggingEnabled())) return;

    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }

    const repo = LogsDataSource.getRepository(ExternalApiCallLog);
    const row = repo.create({
      serviceKey: params.serviceKey,
      environment: params.environment,
      operation: params.operation,
      method: params.method,
      url: params.url,
      correlationId: params.correlationId ?? null,
      applicationId: params.applicationId ?? null,
      actorUserId: params.actorUserId ?? null,
      trackingId: params.trackingId ?? null,
      queryJson: safeJsonStringify(maskPii(params.query)) ?? null,
      requestHeadersJson: safeJsonStringify(maskPii(params.requestHeaders)) ?? null,
      requestBodyJson: safeJsonStringify(maskPii(params.requestBody)) ?? null,
      statusCode: params.statusCode ?? null,
      durationMs: params.durationMs ?? null,
      responseHeadersJson: safeJsonStringify(maskPii(params.responseHeaders)) ?? null,
      responseBodyJson: safeJsonStringify(maskPii(params.responseBody)) ?? null,
      errorJson: safeJsonStringify(maskPii(params.error)) ?? null,
    });

    await repo.save(row);
  } catch {
    // Non-blocking by design: logging should never break application flows.
  }
}

