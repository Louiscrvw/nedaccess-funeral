import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAwsConfigTable20251025000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create aws_config table
    await queryRunner.query(`
      CREATE TABLE aws_config (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        config_key NVARCHAR(100) NOT NULL,
        config_value NVARCHAR(MAX) NULL,
        value_type NVARCHAR(20) NOT NULL DEFAULT 'string',
        description NVARCHAR(500) NULL,
        is_sensitive BIT NOT NULL DEFAULT 0,
        category NVARCHAR(50) NULL,
        updated_by NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_aws_config_key UNIQUE (config_key)
      );
    `);

    // Create indexes
    await queryRunner.query(`
      CREATE INDEX idx_aws_config_key ON aws_config(config_key);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_aws_config_category ON aws_config(category);
    `);

    // Seed default configuration values
    await queryRunner.query(`
      INSERT INTO aws_config (config_key, config_value, value_type, description, category, is_sensitive)
      VALUES
        ('AWS_TEXTRACT_S3_BUCKET', 'nedaccess-bucket-v1', 'string', 'S3 bucket for Textract document processing', 'textract', 0),
        ('USE_TEXTRACT_QUERIES', 'true', 'boolean', 'Enable Textract Queries API for form extraction', 'textract', 0),
        ('TEXTRACT_ROLE_ARN', NULL, 'string', 'Optional IAM role for Textract operations', 'textract', 1),
        ('AWS_TEXTRACT_TIMEOUT_MS', '120000', 'number', 'Textract job timeout in milliseconds', 'textract', 0),
        ('AWS_TEXTRACT_POLL_INTERVAL_MS', '2000', 'number', 'Polling interval for async Textract jobs', 'textract', 0),
        ('AWS_TEXTRACT_POLL_MAX_ATTEMPTS', '60', 'number', 'Maximum polling attempts for Textract jobs', 'textract', 0),
        ('AWS_TEXTRACT_CLEANUP_ENABLED', 'true', 'boolean', 'Auto-cleanup S3 documents after processing', 'textract', 0),
        ('OCR_CONFIDENCE_THRESHOLD', '90', 'number', 'Minimum confidence % to auto-apply OCR results', 'textract', 0);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS aws_config;`);
  }
}

