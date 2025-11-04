import { QueryRunner } from 'typeorm';
import { AppDataSource } from '../config/typeorm.ops';

export type SqlParams = Array<string | number | boolean | null | Date>;

export async function ensureOpsDataSource(): Promise<void> {
	if (!AppDataSource.isInitialized) await AppDataSource.initialize();
}

export async function runQuery<T = any>(sql: string, params?: SqlParams, runner?: QueryRunner): Promise<T> {
	if (runner) return (runner.query as any)(sql, params || []) as Promise<T>;
	await ensureOpsDataSource();
	return (AppDataSource.query as any)(sql, params || []) as Promise<T>;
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
		throw err;
	} finally {
		await qr.release();
	}
}


