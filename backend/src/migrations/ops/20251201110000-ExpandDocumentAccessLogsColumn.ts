import { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpandDocumentAccessLogsColumn20251201110000 implements MigrationInterface {
  name = 'ExpandDocumentAccessLogsColumn20251201110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Expand document_type column to accommodate 'agent_application_document' (26 chars)
    await queryRunner.query(`
      ALTER TABLE document_access_logs
      ALTER COLUMN document_type NVARCHAR(50) NOT NULL
    `);
    console.log('✅ Expanded document_access_logs.document_type column to 50 chars');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE document_access_logs
      ALTER COLUMN document_type NVARCHAR(20) NOT NULL
    `);
    console.log('Reverted document_access_logs.document_type column to 20 chars');
  }
}

