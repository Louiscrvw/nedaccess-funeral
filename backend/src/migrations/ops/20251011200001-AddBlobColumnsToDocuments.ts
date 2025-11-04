import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBlobColumnsToDocuments20251011200001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // NOTE: kyc_documents and application_documents tables are now created by CreateCoreDataTables20250101000001
    // This migration only adds the file_content blob column to those tables

    // Add blob column to kyc_documents if missing
    await queryRunner.query(`
      IF OBJECT_ID('kyc_documents','U') IS NOT NULL AND COL_LENGTH('kyc_documents','file_content') IS NULL
      BEGIN
        ALTER TABLE kyc_documents ADD file_content VARBINARY(MAX) NULL;
      END
    `);

    // Add blob column to application_documents if missing
    await queryRunner.query(`
      IF OBJECT_ID('application_documents','U') IS NOT NULL AND COL_LENGTH('application_documents','file_content') IS NULL
      BEGIN
        ALTER TABLE application_documents ADD file_content VARBINARY(MAX) NULL;
      END
    `);

    console.log('✅ Added file_content columns to documents tables');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove blob columns (if exist)
    await queryRunner.query(`
      IF OBJECT_ID('kyc_documents','U') IS NOT NULL AND COL_LENGTH('kyc_documents','file_content') IS NOT NULL
      BEGIN
        ALTER TABLE kyc_documents DROP COLUMN file_content;
      END
    `);

    await queryRunner.query(`
      IF OBJECT_ID('application_documents','U') IS NOT NULL AND COL_LENGTH('application_documents','file_content') IS NOT NULL
      BEGIN
        ALTER TABLE application_documents DROP COLUMN file_content;
      END
    `);

    console.log('✅ Removed file_content columns where present');
  }
}

