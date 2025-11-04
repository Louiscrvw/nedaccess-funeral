import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateAwsCredentialsTable20251025000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add category and description columns to aws_credentials
    await queryRunner.query(`
      ALTER TABLE aws_credentials ADD category NVARCHAR(50) NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE aws_credentials ADD description NVARCHAR(500) NULL;
    `);

    // Update existing records with default category
    await queryRunner.query(`
      UPDATE aws_credentials 
      SET category = 'general',
          description = 'AWS credentials for general services'
      WHERE category IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE aws_credentials DROP COLUMN IF EXISTS category;
    `);

    await queryRunner.query(`
      ALTER TABLE aws_credentials DROP COLUMN IF EXISTS description;
    `);
  }
}

