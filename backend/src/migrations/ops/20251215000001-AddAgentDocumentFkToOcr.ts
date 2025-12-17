import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentDocumentFkToOcr20251215000001 implements MigrationInterface {
  name = 'AddAgentDocumentFkToOcr20251215000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add new column for agent application documents
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      ADD agent_application_document_id BIGINT NULL
    `);

    // 2. Make existing column nullable (if not already)
    await queryRunner.query(`
      ALTER TABLE document_ocr 
      ALTER COLUMN application_document_id BIGINT NULL
    `);

    // 3. Drop old FK constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'fk_document_ocr_app_doc' AND parent_object_id = OBJECT_ID('document_ocr')
      )
      ALTER TABLE document_ocr DROP CONSTRAINT fk_document_ocr_app_doc
    `);

    // 4. Add new FK constraints
    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT fk_document_ocr_app_doc 
      FOREIGN KEY (application_document_id) 
      REFERENCES application_documents(id) 
      ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT fk_document_ocr_agent_app_doc 
      FOREIGN KEY (agent_application_document_id) 
      REFERENCES agent_application_documents(id) 
      ON DELETE CASCADE
    `);

    // 5. Add check constraint: exactly one FK must be non-null
    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT chk_document_ocr_one_fk
      CHECK (
        (application_document_id IS NOT NULL AND agent_application_document_id IS NULL)
        OR
        (application_document_id IS NULL AND agent_application_document_id IS NOT NULL)
      )
    `);

    // 6. Add index for agent document FK
    await queryRunner.query(`
      CREATE INDEX idx_document_ocr_agent_app_doc 
      ON document_ocr(agent_application_document_id)
    `);

    console.log('✅ Added agent_application_document_id column and updated FK constraints');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_document_ocr_agent_app_doc ON document_ocr`);
    await queryRunner.query(`ALTER TABLE document_ocr DROP CONSTRAINT chk_document_ocr_one_fk`);
    await queryRunner.query(`ALTER TABLE document_ocr DROP CONSTRAINT fk_document_ocr_agent_app_doc`);
    await queryRunner.query(`ALTER TABLE document_ocr DROP CONSTRAINT fk_document_ocr_app_doc`);
    await queryRunner.query(`ALTER TABLE document_ocr DROP COLUMN agent_application_document_id`);
    
    // Restore original FK
    await queryRunner.query(`
      ALTER TABLE document_ocr
      ADD CONSTRAINT fk_document_ocr_app_doc 
      FOREIGN KEY (application_document_id) 
      REFERENCES application_documents(id)
    `);
    
    console.log('✅ Reverted agent document FK changes');
  }
}


