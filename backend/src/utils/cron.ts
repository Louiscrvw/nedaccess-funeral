import { CronExpressionParser } from 'cron-parser';

/**
 * Compute the next time a cron expression should fire, anchored at `from`.
 *
 * Returns a Date in UTC. Throws if the cron expression is invalid.
 */
export function computeNextRun(cron: string, timezone: string, from: Date = new Date()): Date {
	const interval = CronExpressionParser.parse(cron, {
		currentDate: from,
		tz: timezone,
	});
	const next = interval.next();
	return next.toDate();
}

/**
 * Preview the next N fire times for a cron expression in the given timezone.
 * Used by the admin UI when building a schedule.
 */
export function previewNextRuns(cron: string, timezone: string, count = 5, from: Date = new Date()): Date[] {
	const interval = CronExpressionParser.parse(cron, {
		currentDate: from,
		tz: timezone,
	});
	const dates: Date[] = [];
	for (let i = 0; i < count; i++) {
		dates.push(interval.next().toDate());
	}
	return dates;
}

/**
 * Returns null if the cron expression is valid, an error message otherwise.
 */
export function validateCron(cron: string, timezone: string): string | null {
	try {
		CronExpressionParser.parse(cron, { tz: timezone });
		return null;
	} catch (err: any) {
		return err?.message || 'Invalid cron expression';
	}
}
