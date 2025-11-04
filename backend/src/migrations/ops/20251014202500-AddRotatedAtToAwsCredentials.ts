import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRotatedAtToAwsCredentials20251014202500 implements MigrationInterface {
  name = 'AddRotatedAtToAwsCredentials20251014202500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add rotated_at column to aws_credentials if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('aws_credentials','U') IS NOT NULL AND COL_LENGTH('aws_credentials','rotated_at') IS NULL
      BEGIN
        ALTER TABLE aws_credentials ADD rotated_at DATETIME2 NULL;
      END
    `);

    console.log('✅ Added rotated_at column to aws_credentials');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove rotated_at column if it exists
    await queryRunner.query(`
      IF OBJECT_ID('aws_credentials','U') IS NOT NULL AND COL_LENGTH('aws_credentials','rotated_at') IS NOT NULL
      BEGIN
        ALTER TABLE aws_credentials DROP COLUMN rotated_at;
      END
    `);
  }
}

