import { applications as QApplications } from '../queries';
import { transitionWorkflow } from '../services/workflow';
import { logger } from '../utils/logger';

/**
 * Offer Expiry Worker
 *
 * Polls every 5 minutes for personal loan and overdraft applications stuck in OFFERED state
 * whose offer_details.expires_at has passed, then auto-transitions them to the
 * terminal OFFER_EXPIRED state.
 *
 * The worker is gated to personal_loan and overdraft. Other products that have an offer
 * flow keep the existing "block on respond, state never changes" behaviour until
 * explicitly opted in.
 *
 * Null / unparseable expires_at rows are skipped — they are a data defect and
 * must be fixed by credit/ops setting a real expiry on the offer, not silently
 * given an invented date here.
 */
export class OfferExpiryWorker {
  private intervalId: NodeJS.Timeout | null = null;
  private isProcessing = false;

  start(intervalMinutes = 5): void {
    if (this.intervalId) {
      logger.warn('[OfferExpiryWorker] Already running');
      return;
    }

    const intervalMs = intervalMinutes * 60 * 1000;
    logger.info(`[OfferExpiryWorker] Starting with interval: ${intervalMinutes} minute(s)`);

    this.intervalId = setInterval(() => {
      this.processExpiredOffers().catch((err) => {
        logger.error('[OfferExpiryWorker] Unhandled error in processExpiredOffers', { err });
      });
    }, intervalMs);

    // Run immediately on start so historical past-expiry rows are lapsed on deploy.
    this.processExpiredOffers().catch((err) => {
      logger.error('[OfferExpiryWorker] Unhandled error on initial run', { err });
    });
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info('[OfferExpiryWorker] Stopped');
    }
  }

  private async processExpiredOffers(): Promise<void> {
    if (this.isProcessing) {
      logger.debug('[OfferExpiryWorker] Already processing, skipping tick');
      return;
    }

    this.isProcessing = true;
    try {
      const rows = await QApplications.getOfferedPersonalLoanApplicationsWithExpiry();

      const now = new Date();
      const candidates: typeof rows = [];

      for (const row of rows) {
        const rawValue = row.expires_at_value;
        if (!rawValue) continue;

        let parsed: string | null = null;
        try {
          // field_value is stored as JSON — unwrap the surrounding quotes if present
          parsed = JSON.parse(rawValue);
        } catch {
          continue;
        }

        if (!parsed) continue;

        const expiresAt = new Date(parsed);
        if (isNaN(expiresAt.getTime())) continue;
        if (expiresAt >= now) continue;

        candidates.push(row);
      }

      logger.info(`[OfferExpiryWorker] Found ${candidates.length} expired offer(s) out of ${rows.length} OFFERED application(s)`);

      let lapsed = 0;
      let skipped = 0;

      for (const row of candidates) {
        try {
          await transitionWorkflow({
            productKey: row.product_key,
            applicationId: Number(row.id),
            actorId: 'system',
            actorRoles: ['system'],
            action: 'expire_offer',
            isAgentApplication: row.application_type === 'AGENT',
          });
          lapsed++;
          logger.info(`[OfferExpiryWorker] Lapsed application ${row.id} (${row.application_type})`);
        } catch (err: any) {
          const msg: string = err?.message ?? String(err);
          if (msg === 'invalid_transition') {
            // The client accepted or rejected between our query and the lock — expected race.
            logger.info(`[OfferExpiryWorker] Application ${row.id} already transitioned (invalid_transition), skipping`);
            skipped++;
          } else {
            logger.error(`[OfferExpiryWorker] Failed to lapse application ${row.id}`, { err });
          }
        }
      }

      if (candidates.length > 0) {
        logger.info(`[OfferExpiryWorker] Run complete: ${lapsed} lapsed, ${skipped} skipped (raced)`);
      }
    } finally {
      this.isProcessing = false;
    }
  }

  getStatus(): { running: boolean; processing: boolean } {
    return { running: this.intervalId !== null, processing: this.isProcessing };
  }
}

let workerInstance: OfferExpiryWorker | null = null;

export function getOfferExpiryWorker(): OfferExpiryWorker {
  if (!workerInstance) {
    workerInstance = new OfferExpiryWorker();
  }
  return workerInstance;
}
