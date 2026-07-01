import { withTransaction, runQuery } from './base';

export async function resetUserKyc(userId: string | number): Promise<void> {
  await withTransaction(async (runner) => {
    await runQuery(
      `UPDATE users SET kyc_status = 'NONE', kyc_passed_at = NULL, kyc_valid_until = NULL WHERE id = @0`,
      [userId],
      runner,
    );
    await runQuery(
      `DELETE FROM identities WHERE user_id = @0`,
      [userId],
      runner,
    );
    await runQuery(
      `UPDATE kyc_sessions SET status = 'EXPIRED' WHERE user_id = @0 AND status NOT IN ('EXPIRED')`,
      [userId],
      runner,
    );
    await runQuery(
      `DELETE FROM addresses WHERE user_id = @0`,
      [userId],
      runner,
    );
    await runQuery(
      `DELETE FROM contact_details WHERE user_id = @0`,
      [userId],
      runner,
    );
    await runQuery(
      `DELETE FROM employment_details WHERE user_id = @0`,
      [userId],
      runner,
    );
  });
}
