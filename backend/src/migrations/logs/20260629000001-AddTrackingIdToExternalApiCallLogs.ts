import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds tracking_id column to external_api_call_logs.
 *
 * The tracking ID (Nedbank quote reference / TrackingID) links a generateQuote
 * response to the issuePolicy request that follows it. Storing it as a
 * first-class column allows admins to search logs by quote number directly.
 *
 * Backfill: uses a cross-database join to nedaccess.dbo.applications and
 * nedaccess.dbo.application_answers (same SQL Server instance, different DB).
 * Pre-existing rows without an application_id will remain NULL.
 */
export class AddTrackingIdToExternalApiCallLogs20260629000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE external_api_call_logs
      ADD tracking_id NVARCHAR(100) NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IX_external_api_call_logs_tracking_id
        ON external_api_call_logs (tracking_id)
        WHERE tracking_id IS NOT NULL
    `);

    // Backfill from the OPS database (same SQL Server instance).
    // Priority: api_metadata.trackingID → api_metadata.quoteReferenceNumber
    //           → application_answers field 'review_quote.tracking_id'
    // Guard: api_metadata was added by a later OPS migration; skip the join-based
    // backfill on fresh installs where that column may not exist yet.
    // MUST use sp_executesql — SQL Server resolves column names at compile time for
    // the whole batch, so even code inside IF BEGIN END fails if a column is missing.
    // Dynamic SQL defers resolution to runtime, after the existence check passes.
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM nedaccess.INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = 'dbo' AND TABLE_NAME = 'applications' AND COLUMN_NAME = 'api_metadata'
      )
      BEGIN
        EXEC sp_executesql N'
          UPDATE l
          SET l.tracking_id = COALESCE(
            NULLIF(JSON_VALUE(a.api_metadata, N''$.trackingID''), N''''),
            NULLIF(JSON_VALUE(a.api_metadata, N''$.quoteReferenceNumber''), N''''),
            NULLIF(aa.field_value, N'''')
          )
          FROM external_api_call_logs l
          INNER JOIN nedaccess.dbo.applications a
            ON a.id = l.application_id
          LEFT JOIN nedaccess.dbo.application_answers aa
            ON aa.application_id = l.application_id
           AND aa.field_key = N''review_quote.tracking_id''
          WHERE l.application_id IS NOT NULL
            AND l.tracking_id IS NULL
        '
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS IX_external_api_call_logs_tracking_id ON external_api_call_logs
    `);

    await queryRunner.query(`
      ALTER TABLE external_api_call_logs
      DROP COLUMN tracking_id
    `);
  }
}
