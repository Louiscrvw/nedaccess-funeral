import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddNameToAwsCredentials20251109000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add name column to aws_credentials
    await queryRunner.query(`
      ALTER TABLE aws_credentials ADD credential_name NVARCHAR(100) NULL;
    `);

    // Update existing records with a default name based on service
    await queryRunner.query(`
      UPDATE aws_credentials 
      SET credential_name = 'default-' + service
      WHERE credential_name IS NULL;
    `);

    // Make it NOT NULL and add unique constraint
    await queryRunner.query(`
      ALTER TABLE aws_credentials ALTER COLUMN credential_name NVARCHAR(100) NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE aws_credentials ADD CONSTRAINT UQ_aws_credentials_name UNIQUE (credential_name);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE aws_credentials DROP CONSTRAINT IF EXISTS UQ_aws_credentials_name;
    `);

    await queryRunner.query(`
      ALTER TABLE aws_credentials DROP COLUMN IF EXISTS credential_name;
    `);
  }
}

