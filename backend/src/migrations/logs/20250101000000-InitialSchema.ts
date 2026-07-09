import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema20250101000000 implements MigrationInterface {
  name = 'InitialSchema20250101000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create audit_log table
    await queryRunner.query(`
      CREATE TABLE audit_log (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        actor_id NVARCHAR(64) NOT NULL,
        action NVARCHAR(64) NOT NULL,
        resource_type NVARCHAR(64) NOT NULL,
        resource_id NVARCHAR(64) NOT NULL,
        application_id BIGINT NULL,
        ip NVARCHAR(64) NULL,
        meta NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes for audit_log
    await queryRunner.query(`CREATE INDEX idx_audit_app ON audit_log (application_id)`);
    await queryRunner.query(`CREATE INDEX idx_audit_created ON audit_log (created_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop audit_log table
    await queryRunner.query(`DROP TABLE IF EXISTS audit_log`);
  }
}
