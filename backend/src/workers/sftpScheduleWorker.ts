import { ApplicationExportService } from '../services/applicationExportService';
import { logger } from '../utils/logger';
import { computeNextRun } from '../utils/cron';
import { sftpExportSchedules as QSchedules } from '../queries';
import { audit } from '../services/audit';

/**
 * SFTP Schedule Worker
 *
 * Polls sftp_export_schedules every N seconds, claims any schedules whose
 * next_run_at has passed, and runs the batch export pipeline.
 *
 * Concurrency safety:
 *   The "claim" is an atomic conditional UPDATE on
 *   sftp_export_schedules.last_run_status - if two workers (e.g. two PM2
 *   instances) both see the same due row, only one's UPDATE will affect a
 *   row and the other's will get 0 rows-affected. The loser silently moves
 *   on. Failure tracking on the produced sftp_exports row is delegated to
 *   the existing SftpRetryWorker, so we don't duplicate retry plumbing.
 */
export class SftpScheduleWorker {
	private intervalId: NodeJS.Timeout | null = null;
	private exportService: ApplicationExportService;
	private isProcessing = false;

	constructor() {
		this.exportService = new ApplicationExportService();
	}

	start(intervalSeconds = 30): void {
		if (this.intervalId) {
			logger.warn('[SFTP Schedule Worker] Already running');
			return;
		}

		const intervalMs = Math.max(5, intervalSeconds) * 1000;
		logger.info(`[SFTP Schedule Worker] Starting with poll interval: ${intervalSeconds}s`);

		this.intervalId = setInterval(() => {
			this.tick().catch((error) => {
				logger.error('[SFTP Schedule Worker] Error in tick', { error });
			});
		}, intervalMs);

		// Run immediately on start
		this.tick().catch((error) => {
			logger.error('[SFTP Schedule Worker] Error in initial tick', { error });
		});
	}

	stop(): void {
		if (this.intervalId) {
			clearInterval(this.intervalId);
			this.intervalId = null;
			logger.info('[SFTP Schedule Worker] Stopped');
		}
	}

	getStatus(): { running: boolean; processing: boolean } {
		return { running: this.intervalId !== null, processing: this.isProcessing };
	}

	private async tick(): Promise<void> {
		if (this.isProcessing) {
			logger.debug('[SFTP Schedule Worker] Tick already in progress, skipping');
			return;
		}
		this.isProcessing = true;
		try {
			const due = await QSchedules.findDueSchedules(new Date());
			if (due.length === 0) return;

			logger.debug(`[SFTP Schedule Worker] Found ${due.length} due schedule(s)`);

			for (const sched of due) {
				const claimed = await QSchedules.claimDueSchedule(sched.id);
				if (!claimed) {
					logger.debug(`[SFTP Schedule Worker] Schedule ${sched.id} already claimed by another worker`);
					continue;
				}

				await this.runOne(sched);
			}
		} catch (error) {
			logger.error('[SFTP Schedule Worker] Error in tick body', { error });
		} finally {
			this.isProcessing = false;
		}
	}

	private async runOne(sched: {
		id: string;
		name: string;
		schedule_cron: string;
		timezone: string;
	}): Promise<void> {
		// Pre-compute the NEXT next_run_at no matter what happens, so a
		// failure today doesn't stop tomorrow's run.
		let nextRunAt: Date | null = null;
		try {
			nextRunAt = computeNextRun(sched.schedule_cron, sched.timezone, new Date());
		} catch (err: any) {
			logger.error('[SFTP Schedule Worker] Invalid cron - cannot compute next run', {
				scheduleId: sched.id,
				cron: sched.schedule_cron,
				timezone: sched.timezone,
				err: err?.message,
			});
		}

		try {
			const result = await this.exportService.exportBatchToSftp(sched.id);
			await QSchedules.markScheduleResult({
				id: sched.id,
				status: 'SUCCESS',
				rowCount: result.rowCount,
				exportId: result.exportId,
				watermarkSubmittedAt: result.watermarkSubmittedAt,
				nextRunAt,
				error: null,
			});
			logger.info('[SFTP Schedule Worker] Schedule run completed', {
				scheduleId: sched.id,
				name: sched.name,
				rowCount: result.rowCount,
				nextRunAt,
			});
			audit({
				actorId: 'system',
				action: 'sftp.schedule.run.success',
				resourceType: 'sftp_export_schedule',
				resourceId: sched.id,
				applicationId: null,
				ip: null,
				meta: {
					scheduleName: sched.name,
					exportId: result.exportId,
					rowCount: result.rowCount,
					remotePath: result.remoteCsvPath,
				},
			}).catch((e: any) =>
				logger.warn('[SFTP Schedule Worker] Audit write failed (success)', { err: e?.message })
			);
		} catch (err: any) {
			logger.error('[SFTP Schedule Worker] Schedule run failed', {
				scheduleId: sched.id,
				name: sched.name,
				err: err?.message,
			});
			await QSchedules.markScheduleResult({
				id: sched.id,
				status: 'FAILED',
				rowCount: null,
				exportId: null,
				watermarkSubmittedAt: null,
				nextRunAt,
				error: (err?.message || String(err)).slice(0, 4000),
			});
			audit({
				actorId: 'system',
				action: 'sftp.schedule.run.failure',
				resourceType: 'sftp_export_schedule',
				resourceId: sched.id,
				applicationId: null,
				ip: null,
				meta: {
					scheduleName: sched.name,
					error: (err?.message || String(err)).slice(0, 500),
				},
			}).catch((e: any) =>
				logger.warn('[SFTP Schedule Worker] Audit write failed (failure)', { err: e?.message })
			);
		}
	}
}

let workerInstance: SftpScheduleWorker | null = null;

export function getSftpScheduleWorker(): SftpScheduleWorker {
	if (!workerInstance) {
		workerInstance = new SftpScheduleWorker();
	}
	return workerInstance;
}
