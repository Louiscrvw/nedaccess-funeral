import { QueryRunner } from 'typeorm';
import { AppDataSource } from '../config/typeorm.ops';

export type SqlParams = Array<string | number | boolean | null | Date>;

export async function ensureOpsDataSource(): Promise<void> {
	if (!AppDataSource.isInitialized) await AppDataSource.initialize();
}

export async function runQuery<T = any>(sql: string, params?: SqlParams, runner?: QueryRunner): Promise<T> {
	try {
		if (runner) return (runner.query as any)(sql, params || []) as Promise<T>;
		await ensureOpsDataSource();
		return (AppDataSource.query as any)(sql, params || []) as Promise<T>;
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


