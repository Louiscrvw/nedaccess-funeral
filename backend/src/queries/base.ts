import { QueryRunner } from 'typeorm';
import { AppDataSource } from '../config/typeorm.ops';

export type SqlParams = Array<string | number | boolean | null | Date>;

// SQL Server datetime2 columns arrive as strings like "2026-06-09T07:59:22.2800000"
// or "2026-06-09 07:59:22.2800000" (no timezone suffix). Without the Z the browser
// interprets them as local time, showing timestamps 2 hours behind in UTC+2.
// We normalise every bare datetime string (and Date objects) to UTC ISO with Z.
const ISO_DATETIME_NO_TZ = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;

function toUtcIsoString(value: string): string {
	const withT = value.includes('T') ? value : value.replace(' ', 'T');
	if (withT.endsWith('Z') || /[+\-]\d{2}:\d{2}$/.test(withT)) return withT;
	return `${withT}Z`;
}

function normalizeDatetimeStrings<T>(rows: T): T {
	if (Array.isArray(rows)) {
		return rows.map(normalizeDatetimeStrings) as unknown as T;
	}
	if (rows instanceof Date) {
		return rows.toISOString() as unknown as T;
	}
	if (Buffer.isBuffer(rows)) {
		return rows;
	}
	if (rows !== null && typeof rows === 'object') {
		const normalized: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(rows as Record<string, unknown>)) {
			if (v instanceof Date) {
				normalized[k] = v.toISOString();
			} else if (typeof v === 'string' && ISO_DATETIME_NO_TZ.test(v) && !v.endsWith('Z') && !/[+\-]\d{2}:\d{2}$/.test(v)) {
				normalized[k] = toUtcIsoString(v);
			} else {
				normalized[k] = normalizeDatetimeStrings(v);
			}
		}
		return normalized as T;
	}
	return rows;
}

export async function ensureOpsDataSource(): Promise<void> {
	if (!AppDataSource.isInitialized) await AppDataSource.initialize();
}

export async function runQuery<T = any>(sql: string, params?: SqlParams, runner?: QueryRunner): Promise<T> {
	try {
		let result: T;
		if (runner) {
			result = await (runner.query as any)(sql, params || []) as T;
		} else {
			await ensureOpsDataSource();
			result = await (AppDataSource.query as any)(sql, params || []) as T;
		}
		return normalizeDatetimeStrings(result);
	} catch (err) {
		// Log database query errors with context
		const { logger } = await import('../utils/logger');
		logger.error('Database query failed', {
			sql: sql.substring(0, 200), // Truncate for security and log size
			paramCount: params?.length || 0,
			error: err instanceof Error ? {
				name: err.name,
				message: err.message,
				code: (err as any).code || (err as any).number, // SQL Server error code
			} : String(err),
		});
		throw err; // Re-throw for caller to handle
	}
}

export async function withTransaction<T>(fn: (runner: QueryRunner) => Promise<T>): Promise<T> {
	await ensureOpsDataSource();
	const qr = AppDataSource.createQueryRunner();
	await qr.connect();
	await qr.startTransaction();
	try {
		const result = await fn(qr);
		await qr.commitTransaction();
		return result;
	} catch (err) {
		await qr.rollbackTransaction();
		
		// Log transaction rollback with error context
		const { logger } = await import('../utils/logger');
		logger.error('Transaction rolled back', {
			error: err instanceof Error ? {
				name: err.name,
				message: err.message,
				stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
			} : String(err),
		});
		
		throw err;
	} finally {
		await qr.release();
	}
}


