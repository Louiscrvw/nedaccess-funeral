import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTargetAudienceToProducts20260116000000 implements MigrationInterface {
  name = 'AddTargetAudienceToProducts20260116000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Adding target_audience column to products table...');
    
    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL 
        AND COL_LENGTH('products','target_audience') IS NULL
      BEGIN
        ALTER TABLE products 
        ADD target_audience NVARCHAR(20) NOT NULL DEFAULT 'both'
        CONSTRAINT CK_products_target_audience 
        CHECK (target_audience IN ('user', 'agent', 'both'));
      END
    `);
    
    console.log('✅ Added target_audience column to products table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL 
        AND COL_LENGTH('products','target_audience') IS NOT NULL
      BEGIN
        ALTER TABLE products DROP CONSTRAINT CK_products_target_audience;
        ALTER TABLE products DROP COLUMN target_audience;
      END
    `);
  }
}
