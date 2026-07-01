import { runQuery, withTransaction } from './base';

interface SSOCodeRow {
  id: string;
  code: string;
  user_id: number;
  expires_at: string;
  created_at: string;
}

export async function insertSSOCode(code: string, userId: string, expiresAt: Date): Promise<void> {
  await runQuery(
    'INSERT INTO sso_codes (code, user_id, expires_at) VALUES (@0, @1, @2)',
    [code, Number(userId), expiresAt],
  );
}

/**
 * Finds and deletes a code atomically inside a transaction.
 * Single-use guarantee: the DELETE runs immediately after SELECT in the same transaction.
 */
export async function findAndDeleteSSOCode(code: string): Promise<SSOCodeRow | null> {
  return withTransaction(async (runner) => {
    const rows = await runQuery<SSOCodeRow[]>(
      'SELECT TOP 1 id, code, user_id, expires_at, created_at FROM sso_codes WITH (UPDLOCK) WHERE code = @0',
      [code],
      runner,
    );

    if (!rows.length) return null;

    await runQuery(
      'DELETE FROM sso_codes WHERE code = @0',
      [code],
      runner,
    );

    return rows[0]!;
  });
}

export async function deleteExpiredSSOCodes(): Promise<number> {
  const result = await runQuery<any>(
    'DELETE FROM sso_codes WHERE expires_at < @0',
    [new Date()],
  );
  return typeof result === 'number' ? result : (result?.rowsAffected ?? result?.affected ?? 0);
}
