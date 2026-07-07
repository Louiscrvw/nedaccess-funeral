import { LogsDataSource } from '../config/typeorm.logs';
import { getSystemSetting } from '../queries/systemSettings';

const BATCH_SIZE = 2000;
const BATCH_PAUSE_MS = 50;

export interface LogRetentionResult {
  externalApiCallLogs: number;
  apiKeyRequestLogs: number;
  auditLogs: number;
  errors: Array<{ table: string; error: string }>;
}

async function getRetentionDays(): Promise<{ operational: number; audit: number }> {
  const [opsSetting, auditSetting] = await Promise.all([
    getSystemSetting('log_retention_days_operational').catch(() => null),
    getSystemSetting('log_retention_days_audit').catch(() => null),
  ]);

  const operational = opsSetting?.setting_value ? Math.max(1, parseInt(opsSetting.setting_value, 10)) : 30;
  const audit = auditSetting?.setting_value ? Math.max(1, parseInt(auditSetting.setting_value, 10)) : 90;

  return {
    operational: isNaN(operational) ? 30 : operational,
    audit: isNaN(audit) ? 90 : audit,
  };
}

async function deleteBatched(table: string, dateColumn: string, cutoff: Date): Promise<number> {
  if (!LogsDataSource.isInitialized) {
    await LogsDataSource.initialize();
  }

  let totalDeleted = 0;

  while (true) {
    const result = await LogsDataSource.query(
      `DELETE TOP (${BATCH_SIZE}) FROM ${table} WHERE ${dateColumn} < @0`,
      [cutoff]
    );

    const rowsDeleted: number =
      typeof result === 'number'
        ? result
        : (result?.affected ?? result?.rowsAffected ?? 0);

    totalDeleted += rowsDeleted;

    if (rowsDeleted < BATCH_SIZE) break;

    await new Promise<void>((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
  }

  return totalDeleted;
}

export async function runLogRetentionCleanup(): Promise<LogRetentionResult> {
  const result: LogRetentionResult = {
    externalApiCallLogs: 0,
    apiKeyRequestLogs: 0,
    auditLogs: 0,
    errors: [],
  };

  const { operational, audit } = await getRetentionDays();

  const now = Date.now();
  const operationalCutoff = new Date(now - operational * 24 * 60 * 60 * 1000);
  const auditCutoff = new Date(now - audit * 24 * 60 * 60 * 1000);

  console.log(
    `[LOG_RETENTION] Starting cleanup — operational cutoff: ${operationalCutoff.toISOString()} (${operational}d), audit cutoff: ${auditCutoff.toISOString()} (${audit}d)`
  );

  try {
    result.externalApiCallLogs = await deleteBatched('external_api_call_logs', 'created_at', operationalCutoff);
    console.log(`[LOG_RETENTION] external_api_call_logs: deleted ${result.externalApiCallLogs} rows`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    result.errors.push({ table: 'external_api_call_logs', error: msg });
    console.error('[LOG_RETENTION] Failed to purge external_api_call_logs:', error);
  }

  try {
    result.apiKeyRequestLogs = await deleteBatched('api_key_request_logs', 'timestamp', operationalCutoff);
    console.log(`[LOG_RETENTION] api_key_request_logs: deleted ${result.apiKeyRequestLogs} rows`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    result.errors.push({ table: 'api_key_request_logs', error: msg });
    console.error('[LOG_RETENTION] Failed to purge api_key_request_logs:', error);
  }

  try {
    result.auditLogs = await deleteBatched('audit_log', 'created_at', auditCutoff);
    console.log(`[LOG_RETENTION] audit_log: deleted ${result.auditLogs} rows`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    result.errors.push({ table: 'audit_log', error: msg });
    console.error('[LOG_RETENTION] Failed to purge audit_log:', error);
  }

  console.log(
    `[LOG_RETENTION] Cleanup complete — external_api: ${result.externalApiCallLogs}, api_keys: ${result.apiKeyRequestLogs}, audit: ${result.auditLogs}, errors: ${result.errors.length}`
  );

  return result;
}

export function scheduleLogRetentionCleanup(intervalHours = 24): NodeJS.Timeout {
  console.log(`[LOG_RETENTION] Scheduling log retention cleanup every ${intervalHours} hours`);

  // Stagger startup by 5 minutes so it doesn't overlap with other cleanup jobs
  setTimeout(() => {
    runLogRetentionCleanup().catch((error) => {
      console.error('[LOG_RETENTION] Initial log retention cleanup failed:', error);
    });
  }, 5 * 60 * 1000);

  const interval = setInterval(() => {
    runLogRetentionCleanup().catch((error) => {
      console.error('[LOG_RETENTION] Scheduled log retention cleanup failed:', error);
    });
  }, intervalHours * 60 * 60 * 1000);

  return interval;
}

export function stopLogRetentionCleanup(interval: NodeJS.Timeout): void {
  clearInterval(interval);
  console.log('[LOG_RETENTION] Stopped log retention cleanup scheduler');
}
