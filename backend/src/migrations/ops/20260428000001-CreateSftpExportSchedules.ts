import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the cron-driven scheduled SFTP export feature:
 *   - sftp_export_schedules: one row per scheduled batch dump
 *   - sftp_exports.schedule_id / is_batch / row_count: tag rows produced by a schedule
 *
 * Per-application exports continue to populate sftp_exports with schedule_id IS NULL
 * and is_batch=0; this migration is purely additive and does not change any existing
 * behaviour.
 */
export class CreateSftpExportSchedules20260428000001 implements MigrationInterface {
  name = 'CreateSftpExportSchedules20260428000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    // 1. sftp_export_schedules
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='sftp_export_schedules' AND xtype='U')
      CREATE TABLE sftp_export_schedules (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        sftp_config_id BIGINT NOT NULL,
        product_key NVARCHAR(100) NOT NULL,
        name NVARCHAR(100) NOT NULL,
        schedule_cron NVARCHAR(100) NOT NULL,
        timezone NVARCHAR(64) NOT NULL CONSTRAINT DF_sftp_sched_tz DEFAULT 'Africa/Windhoek',
        status_filter NVARCHAR(255) NULL,
        lookback_mode NVARCHAR(20) NOT NULL CONSTRAINT DF_sftp_sched_mode DEFAULT 'INCREMENTAL',
        lookback_hours INT NULL,
        enabled BIT NOT NULL CONSTRAINT DF_sftp_sched_enabled DEFAULT 1,
        last_run_at DATETIME2 NULL,
        next_run_at DATETIME2 NULL,
        last_exported_submitted_at DATETIME2 NULL,
        last_run_status NVARCHAR(50) NULL,
        last_run_export_id BIGINT NULL,
        last_run_row_count INT NULL,
        last_run_error NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL CONSTRAINT DF_sftp_sched_created DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL CONSTRAINT DF_sftp_sched_updated DEFAULT GETUTCDATE(),
        CONSTRAINT uq_sftp_sched_name UNIQUE (name),
        CONSTRAINT fk_sftp_sched_config FOREIGN KEY (sftp_config_id)
          REFERENCES sftp_configurations(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_sftp_sched_due' AND object_id = OBJECT_ID('sftp_export_schedules'))
      CREATE INDEX idx_sftp_sched_due ON sftp_export_schedules(next_run_at) WHERE enabled = 1
    `);

    // 2. sftp_exports additions
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'schedule_id')
        ALTER TABLE sftp_exports ADD schedule_id BIGINT NULL
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'is_batch')
        ALTER TABLE sftp_exports ADD is_batch BIT NOT NULL CONSTRAINT DF_sftp_exports_is_batch DEFAULT 0
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'row_count')
        ALTER TABLE sftp_exports ADD row_count INT NULL
    `);

    // FK after column exists
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_sftp_exports_schedule')
        ALTER TABLE sftp_exports
        ADD CONSTRAINT fk_sftp_exports_schedule FOREIGN KEY (schedule_id)
        REFERENCES sftp_export_schedules(id)
    `);

    // application_id is NOT NULL on the existing table; relax it so a batch export
    // (which spans many applications) can have it NULL. Per-app exports keep
    // populating it normally.
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns c
        JOIN sys.objects o ON o.object_id = c.object_id
        WHERE o.name = 'sftp_exports' AND c.name = 'application_id' AND c.is_nullable = 0
      )
      BEGIN
        -- The existing FK references applications(id) ON DELETE CASCADE; we have to
        -- drop it to alter the column nullability, then re-create it.
        IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_sftp_exports_application')
          ALTER TABLE sftp_exports DROP CONSTRAINT fk_sftp_exports_application;
        ALTER TABLE sftp_exports ALTER COLUMN application_id BIGINT NULL;
        ALTER TABLE sftp_exports
          ADD CONSTRAINT fk_sftp_exports_application FOREIGN KEY (application_id)
          REFERENCES applications(id) ON DELETE CASCADE;
      END
    `);

    // zip_filename is also NOT NULL today, but batch runs are CSV-only. Make it
    // nullable so we don't have to write empty strings.
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns c
        JOIN sys.objects o ON o.object_id = c.object_id
        WHERE o.name = 'sftp_exports' AND c.name = 'zip_filename' AND c.is_nullable = 0
      )
        ALTER TABLE sftp_exports ALTER COLUMN zip_filename NVARCHAR(255) NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Drop FK first to release the schedule reference
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_sftp_exports_schedule')
        ALTER TABLE sftp_exports DROP CONSTRAINT fk_sftp_exports_schedule
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'row_count')
        ALTER TABLE sftp_exports DROP COLUMN row_count
    `);
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.default_constraints WHERE name = 'DF_sftp_exports_is_batch')
        ALTER TABLE sftp_exports DROP CONSTRAINT DF_sftp_exports_is_batch
    `);
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'is_batch')
        ALTER TABLE sftp_exports DROP COLUMN is_batch
    `);
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('sftp_exports') AND name = 'schedule_id')
        ALTER TABLE sftp_exports DROP COLUMN schedule_id
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_sftp_sched_due' AND object_id = OBJECT_ID('sftp_export_schedules'))
      DROP INDEX idx_sftp_sched_due ON sftp_export_schedules
    `);
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sysobjects WHERE name='sftp_export_schedules' AND xtype='U')
      DROP TABLE sftp_export_schedules
    `);

    // Note: we intentionally do NOT re-tighten application_id NOT NULL or
    // zip_filename NOT NULL on rollback - any batch-export rows already created
    // would have NULL values and would fail.
  }
}
