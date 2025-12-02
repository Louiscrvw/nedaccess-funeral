import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateAgentApplicationDocuments20251201100000 implements MigrationInterface {
  name = 'MigrateAgentApplicationDocuments20251201100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if agent_application_documents table exists
    const tableExists = await queryRunner.query(`
      SELECT 1 FROM INFORMATION_SCHEMA.TABLES 
      WHERE TABLE_NAME = 'agent_application_documents'
    `);

    if (!tableExists.length) {
      console.log('Creating agent_application_documents table...');
      await queryRunner.query(`
        CREATE TABLE agent_application_documents (
          id BIGINT IDENTITY(1,1) PRIMARY KEY,
          application_id BIGINT NOT NULL,
          doc_key NVARCHAR(240) NOT NULL,
          file_path NTEXT NULL,
          mime_type NVARCHAR(200) NOT NULL,
          size_bytes BIGINT NOT NULL,
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          file_content VARBINARY(MAX) NULL,
          CONSTRAINT fk_agent_application_documents_app FOREIGN KEY (application_id) REFERENCES agent_applications(id) ON DELETE CASCADE
        )
      `);
      
      // Create indexes
      await queryRunner.query(`CREATE INDEX idx_agent_doc_app ON agent_application_documents (application_id)`);
      await queryRunner.query(`CREATE INDEX idx_agent_application_documents_doc_key ON agent_application_documents (doc_key)`);
      console.log('Created agent_application_documents table');
    }

    // Find documents in application_documents that belong to agent_applications
    // These are documents where application_id exists in agent_applications but NOT in applications
    const docsToMigrate = await queryRunner.query(`
      SELECT ad.id, ad.application_id, ad.doc_key, ad.file_path, ad.mime_type, ad.size_bytes, ad.created_at, ad.file_content
      FROM application_documents ad
      INNER JOIN agent_applications aa ON aa.id = ad.application_id
      WHERE NOT EXISTS (
        SELECT 1 FROM applications a WHERE a.id = ad.application_id
      )
    `);

    console.log(`Found ${docsToMigrate.length} documents to migrate to agent_application_documents`);

    if (docsToMigrate.length > 0) {
      // Insert into agent_application_documents
      for (const doc of docsToMigrate) {
        await queryRunner.query(`
          INSERT INTO agent_application_documents 
            (application_id, doc_key, file_path, mime_type, size_bytes, created_at, file_content)
          VALUES (@0, @1, @2, @3, @4, @5, @6)
        `, [doc.application_id, doc.doc_key, doc.file_path, doc.mime_type, doc.size_bytes, doc.created_at, doc.file_content]);
      }
      console.log(`Migrated ${docsToMigrate.length} documents to agent_application_documents`);

      // Delete the migrated documents from application_documents
      const idsToDelete = docsToMigrate.map((d: any) => d.id);
      if (idsToDelete.length > 0) {
        // Delete in batches to avoid parameter limits
        const batchSize = 100;
        for (let i = 0; i < idsToDelete.length; i += batchSize) {
          const batch = idsToDelete.slice(i, i + batchSize);
          const placeholders = batch.map((_: any, idx: number) => `@${idx}`).join(',');
          await queryRunner.query(
            `DELETE FROM application_documents WHERE id IN (${placeholders})`,
            batch
          );
        }
        console.log(`Deleted ${idsToDelete.length} migrated documents from application_documents`);
      }
    }

    console.log('✅ Agent application documents migration complete');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Move documents back to application_documents
    const docsToRevert = await queryRunner.query(`
      SELECT id, application_id, doc_key, file_path, mime_type, size_bytes, created_at, file_content
      FROM agent_application_documents
    `);

    console.log(`Found ${docsToRevert.length} documents to revert to application_documents`);

    if (docsToRevert.length > 0) {
      for (const doc of docsToRevert) {
        await queryRunner.query(`
          INSERT INTO application_documents 
            (application_id, doc_key, file_path, mime_type, size_bytes, created_at, file_content)
          VALUES (@0, @1, @2, @3, @4, @5, @6)
        `, [doc.application_id, doc.doc_key, doc.file_path, doc.mime_type, doc.size_bytes, doc.created_at, doc.file_content]);
      }
      console.log(`Reverted ${docsToRevert.length} documents to application_documents`);

      // Clear agent_application_documents
      await queryRunner.query('DELETE FROM agent_application_documents');
      console.log('Cleared agent_application_documents table');
    }

    console.log('✅ Agent application documents migration reverted');
  }
}

