import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixKycStatusConsistency20260228000002 implements MigrationInterface {
  name = 'FixKycStatusConsistency20260228000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Fix users whose last_kyc_session_id points to a PASSED session but whose
    // kyc_status is not PASSED (diverged due to non-atomic updates).
    await queryRunner.query(`
      UPDATE u
      SET
        u.kyc_status    = 'PASSED',
        u.kyc_passed_at = ks.updated_at,
        u.kyc_valid_until = DATEADD(DAY, 90, ks.updated_at),
        u.updated_at    = GETUTCDATE()
      FROM users u
      INNER JOIN kyc_sessions ks ON ks.id = u.last_kyc_session_id
      WHERE ks.status = 'PASSED'
        AND u.kyc_status != 'PASSED'
    `);
    console.log('[MIGRATION] Fixed users with PASSED session but stale kyc_status');

    // Defensive: fix users whose last session is FAILED but kyc_status is still NONE.
    await queryRunner.query(`
      UPDATE u
      SET
        u.kyc_status = 'FAILED',
        u.updated_at = GETUTCDATE()
      FROM users u
      INNER JOIN kyc_sessions ks ON ks.id = u.last_kyc_session_id
      WHERE ks.status = 'FAILED'
        AND u.kyc_status = 'NONE'
    `);
    console.log('[MIGRATION] Fixed users with FAILED session but stale kyc_status');
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Data-fix migration — not reversible.
  }
}
