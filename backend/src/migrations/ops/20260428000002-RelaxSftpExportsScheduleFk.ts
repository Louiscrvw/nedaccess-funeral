import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Relax `fk_sftp_exports_schedule` so deleting an `sftp_export_schedules`
 * row does not fail when historical `sftp_exports` rows still reference it.
 *
 * Original FK (added in CreateSftpExportSchedules20260428000001) was NO ACTION,
 * which blocked schedule deletes for any schedule that had ever produced a
 * batch export row. We want to preserve those export rows for audit, just
 * orphan the link, so we re-add the FK with `ON DELETE SET NULL`. The
 * `schedule_id` column is already nullable.
 *
 * The application code also performs the same orphan-then-delete in a
 * transaction (`deleteSchedule()`), but enforcing it at the schema level
 * keeps the contract honest for ad-hoc SQL.
 */
export class RelaxSftpExportsScheduleFk20260428000002 implements MigrationInterface {
  name = 'RelaxSftpExportsScheduleFk20260428000002';

  async up(qr: QueryRunner): Promise<void> {
    await qr.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_sftp_exports_schedule')
        ALTER TABLE sftp_exports DROP CONSTRAINT fk_sftp_exports_schedule
    `);
    await qr.query(`
      ALTER TABLE sftp_exports
      ADD CONSTRAINT fk_sftp_exports_schedule FOREIGN KEY (schedule_id)
        REFERENCES sftp_export_schedules(id) ON DELETE SET NULL
    `);
  }

  async down(qr: QueryRunner): Promise<void> {
    await qr.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_sftp_exports_schedule')
        ALTER TABLE sftp_exports DROP CONSTRAINT fk_sftp_exports_schedule
    `);
    await qr.query(`
      ALTER TABLE sftp_exports
      ADD CONSTRAINT fk_sftp_exports_schedule FOREIGN KEY (schedule_id)
        REFERENCES sftp_export_schedules(id)
    `);
  }
}
