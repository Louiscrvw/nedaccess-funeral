import { systemSettings as QSystemSettings } from '../queries';
import { sendNedbankApiAlert } from './notificationsService';
import { logger } from '../utils/logger';

const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes

/**
 * Result codes that are normal business outcomes — never alert.
 * R00 = success, R01 = record not found / service failure (expected),
 * R12–R25 = data validation errors handled by the application.
 */
const BENIGN_RESULT_CODES = new Set([
  'R00',
  'R01',
  'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18',
  'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25',
]);

/**
 * In-memory cooldown store: key = `${operation}:${resultCode}` → last alerted timestamp.
 * Resets on process restart (acceptable — worst case is one extra alert).
 */
const cooldownMap = new Map<string, number>();

function isCoolingDown(operation: string, resultCode: string): boolean {
  const key = `${operation}:${resultCode}`;
  const lastAlerted = cooldownMap.get(key);
  if (!lastAlerted) return false;
  return Date.now() - lastAlerted < COOLDOWN_MS;
}

function markAlerted(operation: string, resultCode: string): void {
  cooldownMap.set(`${operation}:${resultCode}`, Date.now());
}

/**
 * Returns true when the resultCode signals a real infrastructure or integration
 * failure that ops needs to know about (as opposed to a normal business outcome).
 */
export function isAlertableResultCode(resultCode: string | undefined | null): boolean {
  if (!resultCode) return false;
  return !BENIGN_RESULT_CODES.has(resultCode.toUpperCase());
}

/**
 * Inspect a Nedbank API response body for a resultCode. If the code is
 * alertable and no alert has been sent in the last 30 minutes for this
 * operation+code combination, fire an email alert to all configured recipients.
 *
 * Safe to call fire-and-forget — errors are logged but never rethrown.
 */
export async function maybeFireNedbankApiAlert(params: {
  operation: string;
  responseBody: unknown;
  correlationId: string;
  environment: string;
}): Promise<void> {
  try {
    const body = params.responseBody as any;
    const resultCode = body?.resultSet?.resultCode as string | undefined;

    if (!isAlertableResultCode(resultCode)) return;
    if (isCoolingDown(params.operation, resultCode!)) return;

    const resultDescription = body?.resultSet?.resultDescription ?? 'Unknown error';
    const occurredAt = new Date().toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' });

    const setting = await QSystemSettings.getSystemSetting('nedbank_api_alert_emails');
    if (!setting) {
      logger.warn('[NEDBANK_ALERT] nedbank_api_alert_emails setting not configured — skipping alert', {
        operation: params.operation,
        resultCode,
      } as any);
      return;
    }

    let emails: string[];
    try {
      emails = JSON.parse(setting.setting_value);
    } catch {
      logger.error('[NEDBANK_ALERT] Invalid JSON in nedbank_api_alert_emails setting');
      return;
    }

    if (!Array.isArray(emails) || emails.length === 0) {
      logger.warn('[NEDBANK_ALERT] nedbank_api_alert_emails list is empty — skipping alert');
      return;
    }

    markAlerted(params.operation, resultCode!);

    for (const email of emails) {
      try {
        await sendNedbankApiAlert({
          email,
          operation: params.operation,
          resultCode: resultCode!,
          resultDescription,
          correlationId: params.correlationId,
          environment: params.environment,
          occurredAt,
        });
        logger.info(`[NEDBANK_ALERT] Alert sent to ${email}`, { operation: params.operation } as any);
      } catch (err: any) {
        logger.error(`[NEDBANK_ALERT] Failed to send alert to ${email}: ${err?.message}`);
      }
    }
  } catch (err: any) {
    logger.error(`[NEDBANK_ALERT] Unexpected error in maybeFireNedbankApiAlert: ${err?.message}`);
  }
}
