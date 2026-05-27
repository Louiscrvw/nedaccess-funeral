import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds a file_name_prefix column to sftp_export_schedules so each schedule
 * can define a custom filename prefix instead of the slugified schedule name.
 * NULL means "use the slugified schedule name" (existing behaviour unchanged).
 */
export class AddFileNamePrefixToSftpSchedules20260527000001 implements MigrationInterface {
  name = 'AddFileNamePrefixToSftpSchedules20260527000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'file_name_prefix'
      )
        ALTER TABLE sftp_export_schedules
        ADD file_name_prefix NVARCHAR(100) NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'file_name_prefix'
      )
        ALTER TABLE sftp_export_schedules DROP COLUMN file_name_prefix
    `);
  }
}
