import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Renames user_admin_capabilities → user_capabilities so the table can hold
 * capabilities for both admin AND ops role users. Also inserts the new
 * credit_manager capability slug into the allowed-slugs universe (no DB table
 * needed — validation is code-side, but the rename is the DB change).
 */
export class AddCreditManagerCapability20260710120000 implements MigrationInterface {
  name = 'AddCreditManagerCapability20260710120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop the old unique constraint and index before renaming
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes WHERE name = 'idx_uac_user_id'
          AND object_id = OBJECT_ID('user_admin_capabilities')
      ) DROP INDEX idx_uac_user_id ON user_admin_capabilities
    `);

    // SQL Server doesn't have ALTER TABLE RENAME; use sp_rename
    await queryRunner.query(`EXEC sp_rename 'user_admin_capabilities', 'user_capabilities'`);

    // Recreate index on the renamed table
    await queryRunner.query(`CREATE INDEX idx_uc_user_id ON user_capabilities (user_id)`);

    // Rename the unique constraint so it reflects the new table name
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.objects WHERE name = 'uq_user_capability' AND type = 'UQ'
      ) EXEC sp_rename 'uq_user_capability', 'uq_user_capabilities_slug', 'OBJECT'
    `);

    console.log('✅ Renamed user_admin_capabilities → user_capabilities');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_uc_user_id ON user_capabilities`);
    await queryRunner.query(`EXEC sp_rename 'user_capabilities', 'user_admin_capabilities'`);
    await queryRunner.query(`CREATE INDEX idx_uac_user_id ON user_admin_capabilities (user_id)`);
    console.log('✅ Rolled back: user_capabilities → user_admin_capabilities');
  }
}
