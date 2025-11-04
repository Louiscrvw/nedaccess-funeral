import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPendingReviewStatus20251011210001 implements MigrationInterface {
  name = 'AddPendingReviewStatus20251011210001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop existing CHECK constraints (including CK_kyc_sessions_status if present)
    await queryRunner.query(`
      DECLARE @sql NVARCHAR(MAX);
      SELECT @sql = STRING_AGG('ALTER TABLE kyc_sessions DROP CONSTRAINT ' + QUOTENAME(name) + ';', ' ')
      FROM sys.check_constraints
      WHERE parent_object_id = OBJECT_ID('kyc_sessions');
      IF @sql IS NOT NULL AND LEN(@sql) > 0 EXEC sp_executesql @sql;
    `);

    // Add new CHECK constraint with PENDING_REVIEW status if missing
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.check_constraints 
        WHERE name = 'CK_kyc_sessions_status' AND parent_object_id = OBJECT_ID('kyc_sessions')
      )
      BEGIN
        ALTER TABLE kyc_sessions
        ADD CONSTRAINT CK_kyc_sessions_status
        CHECK (status IN ('CREATED', 'PROCESSING', 'PASSED', 'FAILED', 'PENDING_REVIEW'));
      END
    `);

    console.log('✅ Added PENDING_REVIEW status to kyc_sessions.status CHECK constraint');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert any PENDING_REVIEW statuses to FAILED
    await queryRunner.query(`
      UPDATE kyc_sessions
      SET status = 'FAILED'
      WHERE status = 'PENDING_REVIEW'
    `);

    // Drop new CHECK constraint (if present)
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.check_constraints 
        WHERE name='CK_kyc_sessions_status' AND parent_object_id=OBJECT_ID('kyc_sessions')
      )
      BEGIN
        ALTER TABLE kyc_sessions DROP CONSTRAINT CK_kyc_sessions_status;
      END
    `);

    // Restore old CHECK constraint with a stable name
    await queryRunner.query(`
      ALTER TABLE kyc_sessions
      ADD CONSTRAINT CK_kyc_sessions_status_legacy
      CHECK (status IN ('CREATED', 'PROCESSING', 'PASSED', 'FAILED'))
    `);
  }
}

