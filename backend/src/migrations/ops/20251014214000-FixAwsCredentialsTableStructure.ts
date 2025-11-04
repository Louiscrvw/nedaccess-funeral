import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixAwsCredentialsTableStructure20251014214000 implements MigrationInterface {
  name = 'FixAwsCredentialsTableStructure20251014214000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add missing updated_at column to aws_credentials table
    await queryRunner.query(`
      IF OBJECT_ID('aws_credentials','U') IS NOT NULL AND COL_LENGTH('aws_credentials','updated_at') IS NULL
      BEGIN
        ALTER TABLE aws_credentials ADD updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE();
      END
    `);

    console.log('✅ Added updated_at column to aws_credentials table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove updated_at column if it exists
    await queryRunner.query(`
      IF OBJECT_ID('aws_credentials','U') IS NOT NULL AND COL_LENGTH('aws_credentials','updated_at') IS NOT NULL
      BEGIN
        ALTER TABLE aws_credentials DROP COLUMN updated_at;
      END
    `);

    console.log('✅ Removed updated_at column from aws_credentials table');
  }
}
