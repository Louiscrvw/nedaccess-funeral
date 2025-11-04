import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

export async function getApplicationById(applicationId: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id, user_id, product_id, status FROM applications WHERE id=@0',
		[applicationId]
	);
}

export async function getProductKeyById(productId: number | string) {
	return runQuery<any>('SELECT TOP 1 key_slug FROM products WHERE id=@0', [productId]);
}

export async function getProductIdByKey(productKey: string) {
	return runQuery<any>('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
}

export async function ensureNoDraftForProduct(userId: string, productId: number) {
	return runQuery<any>(
		`SELECT TOP 1 id, created_at FROM applications WHERE user_id=@0 AND product_id=@1 AND status='DRAFT' ORDER BY created_at DESC`,
		[userId, productId]
	);
}

export async function insertDraftApplication(userId: string, productId: number) {
	return runQuery<any>(
		"INSERT INTO applications (user_id, product_id, status) OUTPUT INSERTED.id VALUES (@0,@1,'DRAFT')",
		[userId, productId]
	);
}

export async function applicationExists(applicationId: number) {
	return runQuery<any>('SELECT TOP 1 id FROM applications WHERE id=@0', [applicationId]);
}

export async function getScalarAnswer(applicationId: number, fieldKey: string) {
	return runQuery<any>(
		'SELECT TOP 1 field_value FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey]
	);
}

export async function upsertScalarAnswer(
	applicationId: number | string,
	fieldKey: string,
	valueJson: string | null,
	runner: QueryRunner
) {
	const exists = await runQuery<any>(
		'SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1',
		[applicationId, fieldKey],
		runner
	);
	if (valueJson === null) {
		// Delete answer if value is null
		if (exists && exists.length) {
			return runQuery<any>(
				'DELETE FROM application_answers WHERE application_id=@0 AND field_key=@1',
				[applicationId, fieldKey],
				runner
			);
		}
		return Promise.resolve([]); // Nothing to delete
	}
	if (exists && exists.length) {
		return runQuery<any>(
			'UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1',
			[applicationId, fieldKey, valueJson],
			runner
		);
	}
	return runQuery<any>(
		'INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)',
		[applicationId, fieldKey, valueJson],
		runner
	);
}


