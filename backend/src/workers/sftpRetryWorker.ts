import { sftpExports as QSftpExports } from '../queries';
import { ApplicationExportService } from '../services/applicationExportService';
import { logger } from '../utils/logger';
import { sendSftpExportFailureEmail } from '../services/email';
import { env } from '../config/env';

/**
 * SFTP Retry Worker
 * 
 * Runs periodically to check for failed SFTP exports and retry them
 * Also sends notifications for exports that have exceeded max retries
 */
export class SftpRetryWorker {
  private intervalId: NodeJS.Timeout | null = null;
  private exportService: ApplicationExportService;
  private isProcessing: boolean = false;

  constructor() {
    this.exportService = new ApplicationExportService();
  }

  /**
   * Start the retry worker
   * Runs every minute by default
   */
  start(intervalMinutes: number = 1): void {
    if (this.intervalId) {
      logger.warn('[SFTP Retry Worker] Already running');
      return;
    }

    const intervalMs = intervalMinutes * 60 * 1000;
    logger.info(`[SFTP Retry Worker] Starting with interval: ${intervalMinutes} minute(s)`);

    this.intervalId = setInterval(() => {
      this.processRetries().catch((error) => {
        logger.error('[SFTP Retry Worker] Error in processRetries', { error });
      });
    }, intervalMs);

    // Run immediately on start
    this.processRetries().catch((error) => {
      logger.error('[SFTP Retry Worker] Error in initial processRetries', { error });
    });
  }

  /**
   * Stop the retry worker
   */
  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info('[SFTP Retry Worker] Stopped');
    }
  }

  /**
   * Process pending retries
   */
  private async processRetries(): Promise<void> {
    if (this.isProcessing) {
      logger.debug('[SFTP Retry Worker] Already processing, skipping this run');
      return;
    }

    this.isProcessing = true;

    try {
      // Recover any per-application exports that are stuck in UPLOADING due to a
      // server restart mid-upload. Batch exports (application_id IS NULL) stuck
      // at UPLOADING are handled separately below.
      await QSftpExports.recoverOrphanedUploadingExports();

      // Mark orphaned batch UPLOADING records as FAILED so they stop cluttering
      // the exports list. Batch export retries are re-triggered via the schedule
      // "Run Now" action, not via this worker.
      await QSftpExports.markOrphanedBatchUploadingFailed();

      // Also clean up any batch exports stuck in RETRYING - the retry worker
      // cannot process them (it only handles per-application exports). These
      // were created before this fix was deployed. Mark them FAILED so admins
      // can see the outcome clearly and re-run via the schedule "Run Now" action.
      await QSftpExports.markOrphanedBatchRetryingFailed();

      // Find per-application exports ready for retry (batch exports are excluded:
      // they have application_id IS NULL and cannot be retried via exportApplicationToSftp)
      const pendingRetries = await QSftpExports.getPendingRetryExports();

      if (pendingRetries.length === 0) {
        logger.debug('[SFTP Retry Worker] No pending retries found');
        return;
      }

      logger.info(`[SFTP Retry Worker] Found ${pendingRetries.length} export(s) ready for retry`);

      for (const exportRecord of pendingRetries) {
        await this.retryExport(exportRecord);
      }

      // Check for failed exports that need notification
      await this.sendFailureNotifications();
    } catch (error) {
      logger.error('[SFTP Retry Worker] Error processing retries', { error });
    } finally {
      this.isProcessing = false;
    }
  }

  /**
   * Retry a single export
   */
  private async retryExport(exportRecord: any): Promise<void> {
    const { id, application_id } = exportRecord;

    try {
      logger.info(`[SFTP Retry Worker] Retrying export ${id} for application ${application_id}`);

      // Update status to UPLOADING
      await QSftpExports.markSftpExportAsUploading(id);

      // Attempt export
      await this.exportService.exportApplicationToSftp(application_id);

      logger.info(`[SFTP Retry Worker] Successfully retried export ${id}`);
    } catch (error: any) {
      logger.error(`[SFTP Retry Worker] Failed to retry export ${id}`, { error });
      // exportApplicationToSftp calls handleExportFailure internally when exportId
      // is set. However if it threw before creating the export record (e.g. app not
      // found), the record is still at UPLOADING. Reset it explicitly so the
      // orphan-recovery logic above can pick it up on the next tick.
      try {
        await QSftpExports.resetStuckUploadingToRetrying(id, error?.message || String(error));
      } catch (updateErr: any) {
        logger.error(`[SFTP Retry Worker] Failed to reset stuck UPLOADING record ${id}`, { updateErr });
      }
    }
  }

  /**
   * Send email notifications for failed exports
   */
  private async sendFailureNotifications(): Promise<void> {
    const failedExports = await QSftpExports.getFailedExportsForNotification();

    for (const exportRecord of failedExports) {
      try {
        const notificationEmail = exportRecord.failure_notification_email || env.SFTP_FAILURE_NOTIFICATION_EMAIL;

        if (!notificationEmail) {
          logger.warn(`[SFTP Retry Worker] No notification email configured for failed export ${exportRecord.id}`);
          await QSftpExports.markSftpExportNotificationSentById(exportRecord.id);
          continue;
        }

        logger.info(`[SFTP Retry Worker] Sending failure notification for export ${exportRecord.id} to ${notificationEmail}`);

        await sendSftpExportFailureEmail({
          to: notificationEmail,
          exportId: exportRecord.id,
          applicationId: exportRecord.application_id,
          productKey: exportRecord.product_key,
          errorMessage: exportRecord.error_message || 'Unknown error',
          attemptCount: exportRecord.attempt_count,
          lastAttemptAt: exportRecord.last_attempt_at
        });

        await QSftpExports.markSftpExportNotificationSentById(exportRecord.id);

        logger.info(`[SFTP Retry Worker] Sent failure notification for export ${exportRecord.id}`);
      } catch (error) {
        logger.error(`[SFTP Retry Worker] Failed to send notification for export ${exportRecord.id}`, { error });
      }
    }
  }

  /**
   * Get worker status
   */
  getStatus(): { running: boolean; processing: boolean } {
    return {
      running: this.intervalId !== null,
      processing: this.isProcessing
    };
  }
}

// Singleton instance
let workerInstance: SftpRetryWorker | null = null;

/**
 * Get or create SFTP retry worker instance
 */
export function getSftpRetryWorker(): SftpRetryWorker {
  if (!workerInstance) {
    workerInstance = new SftpRetryWorker();
  }
  return workerInstance;
}

