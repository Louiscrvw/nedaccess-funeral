import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateProductSettings20260203134829 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE product_settings (
        id BIGINT PRIMARY KEY IDENTITY(1,1),
        product_id BIGINT NOT NULL,
        setting_key NVARCHAR(100) NOT NULL,
        setting_value NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT FK_product_settings_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT UQ_product_setting UNIQUE (product_id, setting_key)
      );
      
      CREATE INDEX idx_product_settings_product ON product_settings(product_id);
      CREATE INDEX idx_product_settings_key ON product_settings(setting_key);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE product_settings`);
  }
}
