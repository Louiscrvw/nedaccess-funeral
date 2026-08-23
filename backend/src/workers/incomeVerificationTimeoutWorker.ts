import { applications as QApplications, incomeVerifications as QIncomeVerifications } from '../queries';
import { bounceForFailure } from '../services/incomeVerificationRouting';
import { getAwsConfig } from '../services/awsConfig';
import { logger } from '../utils/logger';

/**
 * Income Verification Timeout Worker
 *
 * Polls every 30 minutes for personal loan applications stuck in SUBMITTED
 * whose income verification never completed (no result row saved, or only
 * one still 'PENDING') within AWS_TEXTRACT_MAX_JOB_AGE_HOURS plus a 1-hour
 * grace window. Records an ERROR verification row and bounces them to
 * PENDING_CORRECTION so they don't sit invisible to both the client and RPA
 * forever.
 *
 * This is deliberately the ONLY timeout clock for verification — it reads
 * the same AWS_TEXTRACT_MAX_JOB_AGE_HOURS config as the Textract job-age
 * poller (see textractPollingWorker.ts) so it never races the poller's own
 * OCR-FAILED handling with a shorter, independent business timeout.
 */
const DEFAULT_MAX_JOB_AGE_HOURS = 24;
const GRACE_HOURS = 1;
const TIMEOUT_REASON = 'Income verification did not complete within the allowed time — please re-upload the bank statement';

export class IncomeVerificationTimeoutWorker {
  private intervalId: NodeJS.Timeout | null = null;
  private isProcessing = false;

  start(intervalMinutes = 30): void {
    if (this.intervalId) {
      logger.warn('[IncomeVerificationTimeoutWorker] Already running');
      return;
    }

    const intervalMs = intervalMinutes * 60 * 1000;
    logger.info(`[IncomeVerificationTimeoutWorker] Starting with interval: ${intervalMinutes} minute(s)`);

    this.intervalId = setInterval(() => {
      this.processTimedOutVerifications().catch((err) => {
        logger.error('[IncomeVerificationTimeoutWorker] Unhandled error in processTimedOutVerifications', { err });
      });
    }, intervalMs);

    // Run immediately on start so historical stalled rows are bounced on deploy.
    this.processTimedOutVerifications().catch((err) => {
      logger.error('[IncomeVerificationTimeoutWorker] Unhandled error on initial run', { err });
    });
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info('[IncomeVerificationTimeoutWorker] Stopped');
    }
  }

  private async processTimedOutVerifications(): Promise<void> {
    if (this.isProcessing) {
      logger.debug('[IncomeVerificationTimeoutWorker] Already processing, skipping tick');
      return;
    }

    this.isProcessing = true;
    try {
      const maxJobAgeHours = await getAwsConfig('AWS_TEXTRACT_MAX_JOB_AGE_HOURS', DEFAULT_MAX_JOB_AGE_HOURS);
      const cutoffHours = maxJobAgeHours + GRACE_HOURS;
      const candidates = await QApplications.getSubmittedPersonalLoanApplicationsAwaitingVerification(cutoffHours);

      if (candidates.length === 0) return;

      logger.info(`[IncomeVerificationTimeoutWorker] Found ${candidates.length} personal loan application(s) with no completed verification after ${cutoffHours}h`);

      let bounced = 0;
      let failed = 0;

      for (const row of candidates) {
        try {
          await recordTimeoutVerification(Number(row.id));
          await bounceForFailure({
            applicationId: Number(row.id),
            productKey: 'personal_loan',
            isAgentApplication: row.application_type === 'AGENT',
            reason: TIMEOUT_REASON,
          });
          bounced++;
          logger.info(`[IncomeVerificationTimeoutWorker] Bounced application ${row.id} (${row.application_type}) on verification timeout`);
        } catch (err) {
          failed++;
          logger.error(`[IncomeVerificationTimeoutWorker] Failed to bounce application ${row.id}`, { err });
        }
      }

      logger.info(`[IncomeVerificationTimeoutWorker] Run complete: ${bounced} bounced, ${failed} failed`);
    } finally {
      this.isProcessing = false;
    }
  }

  getStatus(): { running: boolean; processing: boolean } {
    return { running: this.intervalId !== null, processing: this.isProcessing };
  }
}

/**
 * Persist an ERROR/BOUNCE verification row for the timed-out application.
 *
 * This is what stops the application being picked up on every subsequent tick:
 * the candidate query only returns applications with no resolved verification,
 * so without this row a bounce that could not transition (corrections limit
 * reached, or the app already moved on) would re-notify every 30 minutes. It
 * also gives ops a visible reason in the verifications panel and keeps the
 * application out of the RPA `income_verification=complete` feed.
 */
async function recordTimeoutVerification(applicationId: number): Promise<void> {
  await QIncomeVerifications.insertIncomeVerification(applicationId, null, {
    incomeType: 'unknown',
    declaredIncome: 0,
    extractedAverage: 0,
    variancePercent: 0,
    monthlyCredits: '[]',
    detectedBank: null,
    nameMatchStatus: 'MISMATCH',
    declaredName: '',
    extractedName: '',
    status: 'ERROR',
    flags: JSON.stringify([TIMEOUT_REASON]),
    rawTableData: null,
    allTransactions: '[]',
    outcome: 'ERROR',
  });
}

let workerInstance: IncomeVerificationTimeoutWorker | null = null;

export function getIncomeVerificationTimeoutWorker(): IncomeVerificationTimeoutWorker {
  if (!workerInstance) {
    workerInstance = new IncomeVerificationTimeoutWorker();
  }
  return workerInstance;
}
