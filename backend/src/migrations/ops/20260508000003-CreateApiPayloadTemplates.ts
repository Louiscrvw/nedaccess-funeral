import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateApiPayloadTemplates20260508000003 implements MigrationInterface {
  name = 'CreateApiPayloadTemplates20260508000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='api_payload_templates' AND xtype='U')
      CREATE TABLE api_payload_templates (
        id            INT IDENTITY(1,1) PRIMARY KEY,
        service_key   NVARCHAR(100) NOT NULL,
        environment   NVARCHAR(20)  NOT NULL,
        operation     NVARCHAR(100) NOT NULL,
        template_json NVARCHAR(MAX) NOT NULL,
        description   NVARCHAR(255) NULL,
        updated_by    NVARCHAR(100) NOT NULL DEFAULT 'system',
        updated_at    DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_api_payload_templates UNIQUE (service_key, environment, operation)
      )
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_api_payload_templates_service_env')
      CREATE INDEX IX_api_payload_templates_service_env
        ON api_payload_templates(service_key, environment)
    `);

    // Seed empty templates for large-body operations (admin fills later)
    const seeds = [
      { op: 'generateQuote', desc: 'GenerateQuote request body template (placeholders supported)' },
      { op: 'issuePolicy', desc: 'IssuePolicy request body template (placeholders supported)' },
    ];

    for (const s of seeds) {
      await queryRunner.query(
        `
        IF NOT EXISTS (SELECT 1 FROM api_payload_templates WHERE service_key='NEDBANK_FUNERAL' AND environment='QA' AND operation=@0)
        BEGIN
          INSERT INTO api_payload_templates (service_key, environment, operation, template_json, description, updated_by)
          VALUES ('NEDBANK_FUNERAL', 'QA', @0, @1, @2, 'migration')
        END
        `,
        [s.op, '{}', s.desc]
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS api_payload_templates`);
  }
}

