import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds a static_filename BIT column to sftp_export_schedules.
 * When 1, the export filename omits the timestamp so the same file is
 * overwritten on every run. Defaults to 0 (timestamped filenames).
 */
export class AddStaticFilenameToSftpSchedules20260529000001 implements MigrationInterface {
  name = 'AddStaticFilenameToSftpSchedules20260529000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'static_filename'
      )
        ALTER TABLE sftp_export_schedules
        ADD static_filename BIT NOT NULL
          CONSTRAINT DF_sftp_sched_static_filename DEFAULT 0
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.default_constraints
        WHERE name = 'DF_sftp_sched_static_filename'
      )
        ALTER TABLE sftp_export_schedules
        DROP CONSTRAINT DF_sftp_sched_static_filename
    `);
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('sftp_export_schedules') AND name = 'static_filename'
      )
        ALTER TABLE sftp_export_schedules DROP COLUMN static_filename
    `);
  }
}
