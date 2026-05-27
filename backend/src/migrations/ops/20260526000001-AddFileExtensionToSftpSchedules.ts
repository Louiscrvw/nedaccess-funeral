import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds a file_extension column to sftp_export_schedules so each schedule
 * can independently choose the output file extension ('csv' or 'txt').
 * Defaults to 'csv' to preserve existing behaviour.
 */
export class AddFileExtensionToSftpSchedules20260526000001 implements MigrationInterface {
  name = 'AddFileExtensionToSftpSchedules20260526000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'file_extension'
      )
        ALTER TABLE sftp_export_schedules
        ADD file_extension NVARCHAR(10) NOT NULL
          CONSTRAINT DF_sftp_sched_file_extension DEFAULT 'csv'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.default_constraints
        WHERE name = 'DF_sftp_sched_file_extension'
      )
        ALTER TABLE sftp_export_schedules
        DROP CONSTRAINT DF_sftp_sched_file_extension
    `);
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'file_extension'
      )
        ALTER TABLE sftp_export_schedules DROP COLUMN file_extension
    `);
  }
}
