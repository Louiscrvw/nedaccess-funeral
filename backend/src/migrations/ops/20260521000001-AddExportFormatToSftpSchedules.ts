import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds an export_format column to sftp_export_schedules so that each schedule
 * can independently choose between the generic 131-column layout ('STANDARD')
 * and the 23-column Nedbank TCS fixed-width layout ('NEDBANK_TCS').
 *
 * Existing rows default to 'STANDARD', preserving current behaviour.
 */
export class AddExportFormatToSftpSchedules20260521000001 implements MigrationInterface {
  name = 'AddExportFormatToSftpSchedules20260521000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'export_format'
      )
        ALTER TABLE sftp_export_schedules
        ADD export_format NVARCHAR(50) NOT NULL
          CONSTRAINT DF_sftp_sched_export_format DEFAULT 'STANDARD'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.default_constraints
        WHERE name = 'DF_sftp_sched_export_format'
      )
        ALTER TABLE sftp_export_schedules
        DROP CONSTRAINT DF_sftp_sched_export_format
    `);
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'export_format'
      )
        ALTER TABLE sftp_export_schedules DROP COLUMN export_format
    `);
  }
}
