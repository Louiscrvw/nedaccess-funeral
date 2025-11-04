import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeFilePathNullable20251011200002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Make file_path nullable in kyc_documents
    await queryRunner.query(`
      ALTER TABLE kyc_documents
      ALTER COLUMN file_path NTEXT NULL
    `);

    // Make file_path nullable in application_documents
    await queryRunner.query(`
      ALTER TABLE application_documents
      ALTER COLUMN file_path NTEXT NULL
    `);

    console.log('✅ Made file_path columns nullable in kyc_documents and application_documents tables');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert to NOT NULL (will fail if there are NULL values)
    await queryRunner.query(`
      ALTER TABLE kyc_documents
      ALTER COLUMN file_path NTEXT NOT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE application_documents
      ALTER COLUMN file_path NTEXT NOT NULL
    `);

    console.log('✅ Reverted file_path columns to NOT NULL in kyc_documents and application_documents tables');
  }
}

