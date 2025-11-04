import { Job } from 'bull';
import { ApplicationExportService } from './applicationExportService';
import { logger } from '../utils/logger';

/**
 * Process SFTP export jobs from Bull queue
 */
export async function processSftpExportJob(job: Job<{ applicationId: string }>): Promise<void> {
  const { applicationId } = job.data;
  
  logger.info(`[SFTP Export] Processing export job for application ${applicationId}`, {
    jobId: job.id,
    applicationId
  });

  const exportService = new ApplicationExportService();

  try {
    await exportService.exportApplicationToSftp(applicationId);
    logger.info(`[SFTP Export] Successfully completed export job for application ${applicationId}`, {
      jobId: job.id,
      applicationId
    });
  } catch (error: any) {
    logger.error(`[SFTP Export] Failed to process export job for application ${applicationId}`, {
      jobId: job.id,
      applicationId,
      error: error.message || String(error)
    });
    throw error;
  }
}

/**
 * Queue an application for SFTP export
 */
export async function queueSftpExport(applicationId: string): Promise<void> {
  const { getSftpExportQueue } = await import('../config/queue');
  const queue = getSftpExportQueue();

  if (!queue) {
    logger.warn(`[SFTP Export] Redis queue not available, exporting synchronously for application ${applicationId}`);
    const exportService = new ApplicationExportService();
    await exportService.exportApplicationToSftp(applicationId);
    return;
  }

  await queue.add(
    { applicationId },
    {
      jobId: `sftp-export-${applicationId}-${Date.now()}`,
      attempts: 1, // Retries handled by export service
      timeout: 300000 // 5 minutes
    }
  );

  logger.info(`[SFTP Export] Queued export job for application ${applicationId}`);
}

