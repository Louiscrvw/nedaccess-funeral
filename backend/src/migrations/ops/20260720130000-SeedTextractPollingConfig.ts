import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seeds aws_config rows for Textract polling-worker tunables that were
 * previously hardcoded in textractPollingWorker.ts:
 *
 *   AWS_TEXTRACT_MAX_JOB_AGE_HOURS   – how long (in hours) a PROCESSING job
 *                                       is eligible for polling before being
 *                                       considered expired (default 24h).
 *   AWS_TEXTRACT_POLL_INTERVAL_MS_WORKER – polling cycle interval in ms
 *                                           (default 30 000 ms / 30 s).
 *                                           Requires worker restart to change.
 *   AWS_TEXTRACT_POLL_CONCURRENCY    – number of GetDocumentAnalysis calls
 *                                       issued concurrently per cycle
 *                                       (default 5). Keeps within AWS TPS
 *                                       quota while draining burst backlogs.
 *
 * Also updates the description of AWS_TEXTRACT_TIMEOUT_MS to reflect its
 * new meaning: the timeout for the StartDocumentAnalysis API call only
 * (not the full analysis wait, which is now handled asynchronously).
 */
export class SeedTextractPollingConfig20260720130000 implements MigrationInterface {
  name = 'SeedTextractPollingConfig20260720130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM aws_config WHERE config_key = 'AWS_TEXTRACT_MAX_JOB_AGE_HOURS')
        INSERT INTO aws_config (config_key, config_value, value_type, description, category, is_sensitive, created_at, updated_at)
        VALUES (
          'AWS_TEXTRACT_MAX_JOB_AGE_HOURS',
          '24',
          'number',
          'Maximum age in hours of a PROCESSING OCR job before it is no longer polled by the textract-polling-worker',
          'textract',
          0,
          GETUTCDATE(),
          GETUTCDATE()
        )
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM aws_config WHERE config_key = 'AWS_TEXTRACT_POLL_INTERVAL_MS_WORKER')
        INSERT INTO aws_config (config_key, config_value, value_type, description, category, is_sensitive, created_at, updated_at)
        VALUES (
          'AWS_TEXTRACT_POLL_INTERVAL_MS_WORKER',
          '30000',
          'number',
          'Interval in milliseconds between textract-polling-worker cycles (requires worker restart to apply)',
          'textract',
          0,
          GETUTCDATE(),
          GETUTCDATE()
        )
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM aws_config WHERE config_key = 'AWS_TEXTRACT_POLL_CONCURRENCY')
        INSERT INTO aws_config (config_key, config_value, value_type, description, category, is_sensitive, created_at, updated_at)
        VALUES (
          'AWS_TEXTRACT_POLL_CONCURRENCY',
          '5',
          'number',
          'Number of GetDocumentAnalysis/GetDocumentTextDetection calls issued concurrently per polling cycle',
          'textract',
          0,
          GETUTCDATE(),
          GETUTCDATE()
        )
    `);

    // Update AWS_TEXTRACT_TIMEOUT_MS description to reflect its new meaning:
    // it now governs the StartDocumentAnalysis API call only (fast, ~seconds),
    // not the full analysis wait (which is now async via the polling worker).
    await queryRunner.query(`
      UPDATE aws_config
      SET description = 'Timeout in ms for the StartDocumentAnalysis API call (not the full analysis wait, which is async)',
          updated_at = GETUTCDATE()
      WHERE config_key = 'AWS_TEXTRACT_TIMEOUT_MS'
    `);

    console.log('[Migration] Seeded Textract polling config rows in aws_config');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM aws_config WHERE config_key = 'AWS_TEXTRACT_MAX_JOB_AGE_HOURS'`);
    await queryRunner.query(`DELETE FROM aws_config WHERE config_key = 'AWS_TEXTRACT_POLL_INTERVAL_MS_WORKER'`);
    await queryRunner.query(`DELETE FROM aws_config WHERE config_key = 'AWS_TEXTRACT_POLL_CONCURRENCY'`);

    await queryRunner.query(`
      UPDATE aws_config
      SET description = 'Textract job timeout in milliseconds',
          updated_at = GETUTCDATE()
      WHERE config_key = 'AWS_TEXTRACT_TIMEOUT_MS'
    `);

    console.log('[Migration] Rolled back Textract polling config migration');
  }
}
