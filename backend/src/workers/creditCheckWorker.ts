import { getCreditCheckQueue, isCreditCheckQueueAvailable } from '../config/queue';
import { processCreditCheckJob, onJobCompleted, onJobFailed, type CreditCheckJobData } from '../services/creditCheckJobProcessor';
import { creditChecks as QCreditChecks } from '../queries';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';

/**
 * Credit Check Worker
 *
 * Processes queued credit-bureau enquiry jobs with automatic retry on system
 * failures, plus a lightweight interval sweep that reclaims stale InProgress
 * claims (same intent as textractPollingWorker.ts's DB-poll companion, kept
 * in-process here since the sweep is a single cheap UPDATE — see
 * docs/credit info/03-queue-and-idempotency.md).
 */

const RECLAIM_SWEEP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

async function initializeDatabase() {
	if (!AppDataSource.isInitialized) {
		await AppDataSource.initialize();
		console.log('[Credit Check Worker] Database connection initialized');
	}
}

async function runStaleInProgressReclaimSweep(): Promise<void> {
	try {
		const reclaimed = await QCreditChecks.reclaimStaleInProgress(env.CREDIT_CHECK_STALE_INPROGRESS_MINUTES);
		if (reclaimed > 0) {
			console.log(`[Credit Check Worker] Reclaimed ${reclaimed} stale InProgress claim(s) (older than ${env.CREDIT_CHECK_STALE_INPROGRESS_MINUTES}m)`);
		}
	} catch (err) {
		console.error('[Credit Check Worker] Stale-InProgress reclaim sweep failed:', err);
	}
}

const creditCheckQueue = getCreditCheckQueue();

if (creditCheckQueue && isCreditCheckQueueAvailable()) {
	creditCheckQueue.process(async (job) => {
		await initializeDatabase();
		return await processCreditCheckJob(job as any);
	});

	creditCheckQueue.on('completed', (job, result) => {
		onJobCompleted(job as any, result);
	});

	creditCheckQueue.on('failed', async (job, err) => {
		if (job) {
			if (job.attemptsMade < (job.opts.attempts ?? 3)) {
				console.log(`[Credit Check Worker] Job ${job.id} will retry (attempt ${job.attemptsMade + 1}/${job.opts.attempts})`);
			} else {
				console.log(`[Credit Check Worker] Job ${job.id} exhausted all retry attempts`);
				await onJobFailed(job as any, err);
			}
		}
	});

	creditCheckQueue.on('stalled', (job) => {
		console.warn(`[Credit Check Worker] Job ${job.id} has stalled (application ${(job.data as CreditCheckJobData).applicationId})`);
	});

	creditCheckQueue.on('error', (error) => {
		console.error('[Credit Check Worker] Queue error:', error);
	});

	creditCheckQueue.on('waiting', (jobId) => {
		console.log(`[Credit Check Worker] Job ${jobId} is waiting in queue`);
	});

	creditCheckQueue.on('active', (job) => {
		console.log(`[Credit Check Worker] Job ${job.id} started processing (application ${(job.data as CreditCheckJobData).applicationId}, attempt ${job.attemptsMade + 1})`);
	});

	initializeDatabase()
		.then(runStaleInProgressReclaimSweep)
		.catch((err) => console.error('[Credit Check Worker] Initial reclaim sweep failed to start:', err));
	setInterval(runStaleInProgressReclaimSweep, RECLAIM_SWEEP_INTERVAL_MS);

	process.on('SIGTERM', async () => {
		console.log('[Credit Check Worker] SIGTERM received, closing queue...');
		await creditCheckQueue.close();
		process.exit(0);
	});

	process.on('SIGINT', async () => {
		console.log('[Credit Check Worker] SIGINT received, closing queue...');
		await creditCheckQueue.close();
		process.exit(0);
	});

	console.log('[Credit Check Worker] Started and listening for jobs');
	console.log('[Credit Check Worker] Retry policy: 3 attempts with exponential backoff');
	console.log(`[Credit Check Worker] Stale-InProgress reclaim sweep every ${RECLAIM_SWEEP_INTERVAL_MS / 60000}m (threshold ${env.CREDIT_CHECK_STALE_INPROGRESS_MINUTES}m)`);
	console.log('[Credit Check Worker] Press Ctrl+C to gracefully shutdown');
} else {
	console.warn('[Credit Check Worker] Redis not available, worker disabled');
	console.warn('[Credit Check Worker] Credit checks will remain Pending until Redis is configured and the worker restarted');
}
