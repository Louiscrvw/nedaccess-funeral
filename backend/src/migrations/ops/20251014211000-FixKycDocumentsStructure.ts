import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixKycDocumentsStructure20251014211000 implements MigrationInterface {
  name = 'FixKycDocumentsStructure20251014211000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop ALL FK constraints that reference kyc_documents before dropping it.
    // On a fresh install, RecreateKycCoreTables20250124000002 added
    // fk_kyc_sessions_selfie/id_front/id_back/id_hold on kyc_sessions pointing
    // at kyc_documents(id); those must be removed first or the DROP TABLE below
    // fails with "Could not drop object ... referenced by a FOREIGN KEY
    // constraint". They are not recreated here - FixKycSessionsTableStructure
    // (which runs right after this migration) rebuilds kyc_sessions with those
    // columns as plain unconstrained BIGINTs, matching the intended structure.
    await queryRunner.query(`
      DECLARE @sql NVARCHAR(MAX) = N'';
      SELECT @sql += 'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(fk.parent_object_id))
                   + '.' + QUOTENAME(OBJECT_NAME(fk.parent_object_id))
                   + ' DROP CONSTRAINT ' + QUOTENAME(fk.name) + ';'
      FROM sys.foreign_keys fk
      INNER JOIN sys.tables tr ON tr.object_id = fk.referenced_object_id
      WHERE tr.name = 'kyc_documents';
      IF LEN(@sql) > 0 EXEC sp_executesql @sql;
    `);

    // Drop the existing kyc_documents table and recreate it with the correct structure
    await queryRunner.query(`
      IF OBJECT_ID('kyc_documents','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_documents;
      END
    `);

    // Create kyc_documents table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE kyc_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(128) NOT NULL,
        doc_key NVARCHAR(240) NOT NULL,
        file_path NTEXT NULL,
        mime_type NVARCHAR(200) NOT NULL,
        size_bytes BIGINT NOT NULL,
        capture_meta NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        file_content VARBINARY(MAX) NULL
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_kyc_documents_user_id ON kyc_documents (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_documents_doc_key ON kyc_documents (doc_key)`);

    console.log('✅ Recreated kyc_documents table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('kyc_documents','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_documents;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE kyc_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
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
        CONSTRAINT fk_kyc_documents_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_kyc_doc_session ON kyc_documents (kyc_session_id)`);

    console.log('✅ Reverted kyc_documents table to old structure');
  }
}
