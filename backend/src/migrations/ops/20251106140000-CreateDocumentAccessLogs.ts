import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateDocumentAccessLogs20251106140000 implements MigrationInterface {
  name = 'CreateDocumentAccessLogs20251106140000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE document_access_logs (
        id BIGINT PRIMARY KEY IDENTITY(1,1),
        document_type NVARCHAR(20) NOT NULL,
        document_id BIGINT NOT NULL,
        user_id BIGINT NULL,
        api_key_id BIGINT NULL,
        access_method NVARCHAR(20) NOT NULL,
        ip_address NVARCHAR(45) NULL,
        user_agent NVARCHAR(500) NULL,
        status NVARCHAR(20) NOT NULL,
        error_message NVARCHAR(MAX) NULL,
        disposition NVARCHAR(20) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      );
    `);

    // Add index for efficient audit queries
    await queryRunner.query(`
      CREATE INDEX IX_document_access_logs_document 
      ON document_access_logs(document_type, document_id);
    `);

    // Add index for user audit queries
    await queryRunner.query(`
      CREATE INDEX IX_document_access_logs_user 
      ON document_access_logs(user_id, created_at DESC);
    `);

    // Add index for API key audit queries
    await queryRunner.query(`
      CREATE INDEX IX_document_access_logs_api_key 
      ON document_access_logs(api_key_id, created_at DESC);
    `);

    // Add foreign key to users table
    await queryRunner.query(`
      ALTER TABLE document_access_logs
      ADD CONSTRAINT FK_document_access_logs_user
      FOREIGN KEY (user_id) REFERENCES users(id);
    `);

    // Add foreign key to api_keys table
    await queryRunner.query(`
      ALTER TABLE document_access_logs
      ADD CONSTRAINT FK_document_access_logs_api_key
      FOREIGN KEY (api_key_id) REFERENCES api_keys(id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE document_access_logs
      DROP CONSTRAINT FK_document_access_logs_api_key;
    `);

    await queryRunner.query(`
      ALTER TABLE document_access_logs
      DROP CONSTRAINT FK_document_access_logs_user;
    `);

    await queryRunner.query(`
      DROP INDEX IX_document_access_logs_api_key ON document_access_logs;
    `);

    await queryRunner.query(`
      DROP INDEX IX_document_access_logs_user ON document_access_logs;
    `);

    await queryRunner.query(`
      DROP INDEX IX_document_access_logs_document ON document_access_logs;
    `);

    await queryRunner.query(`DROP TABLE document_access_logs;`);
  }
}

