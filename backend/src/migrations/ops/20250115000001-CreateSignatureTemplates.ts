import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSignatureTemplates20250115000001 implements MigrationInterface {
  name = 'CreateSignatureTemplates20250115000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create signature_templates table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='signature_templates' AND xtype='U')
      CREATE TABLE signature_templates (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        product_key NVARCHAR(50) NOT NULL,
        template_key NVARCHAR(50) NOT NULL,
        doc_key NVARCHAR(50) NOT NULL,
        template_html NVARCHAR(MAX) NOT NULL,
        required_fields NVARCHAR(MAX) NULL,
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_product_template UNIQUE (product_key, template_key)
      )
    `);

    // Create index for efficient lookups
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_signature_templates_product')
      CREATE INDEX idx_signature_templates_product ON signature_templates(product_key, is_active)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS signature_templates`);
  }
}

