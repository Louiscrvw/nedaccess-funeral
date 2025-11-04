import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixApplicationDocumentsStructure20251014211500 implements MigrationInterface {
  name = 'FixApplicationDocumentsStructure20251014211500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // First, let's check if there are any foreign key constraints referencing application_documents
    const constraints = await queryRunner.query(`
      SELECT fk.name AS constraint_name, tp.name AS parent_table
      FROM sys.foreign_keys fk 
      INNER JOIN sys.tables tp ON fk.parent_object_id = tp.object_id 
      INNER JOIN sys.tables tr ON fk.referenced_object_id = tr.object_id 
      WHERE tr.name = 'application_documents'
    `);

    console.log('Found foreign key constraints:', constraints);

    // Drop all foreign key constraints that reference application_documents
    for (const constraint of constraints) {
      await queryRunner.query(`
        ALTER TABLE ${constraint.parent_table} DROP CONSTRAINT ${constraint.constraint_name}
      `);
      console.log(`Dropped constraint ${constraint.constraint_name} from ${constraint.parent_table}`);
    }

    // Now drop the application_documents table
    await queryRunner.query(`
      IF OBJECT_ID('application_documents','U') IS NOT NULL
      BEGIN
        DROP TABLE application_documents;
      END
    `);

    // Create application_documents table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE application_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        doc_key NVARCHAR(240) NOT NULL,
        file_path NTEXT NULL,
        mime_type NVARCHAR(200) NOT NULL,
        size_bytes BIGINT NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        file_content VARBINARY(MAX) NULL,
        CONSTRAINT fk_application_documents_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_doc_app ON application_documents (application_id)`);
    await queryRunner.query(`CREATE INDEX idx_application_documents_doc_key ON application_documents (doc_key)`);

    console.log('✅ Recreated application_documents table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('application_documents','U') IS NOT NULL
      BEGIN
        DROP TABLE application_documents;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE application_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_type NVARCHAR(50) NOT NULL,
        file_name NVARCHAR(255) NOT NULL,
        file_path NVARCHAR(500) NULL,
        file_size BIGINT NOT NULL,
        mime_type NVARCHAR(100) NOT NULL,
        upload_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        verification_status NVARCHAR(20) NULL,
        confidence_score DECIMAL(5,2) NULL,
        extracted_data NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_application_documents_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_doc_app ON application_documents (application_id)`);

    console.log('✅ Reverted application_documents table to old structure');
  }
}
