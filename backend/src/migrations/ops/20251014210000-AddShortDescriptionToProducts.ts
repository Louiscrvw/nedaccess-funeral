import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddShortDescriptionToProducts20251014210000 implements MigrationInterface {
  name = 'AddShortDescriptionToProducts20251014210000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add short_description column to products table if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL AND COL_LENGTH('products','short_description') IS NULL
      BEGIN
        ALTER TABLE products ADD short_description NVARCHAR(500) NULL;
      END
    `);

    // Add show_in_listing column to products table if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL AND COL_LENGTH('products','show_in_listing') IS NULL
      BEGIN
        ALTER TABLE products ADD show_in_listing BIT NOT NULL DEFAULT 1;
      END
    `);

    console.log('✅ Added short_description and show_in_listing columns to products table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove added columns if they exist
    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL AND COL_LENGTH('products','short_description') IS NOT NULL
      BEGIN
        ALTER TABLE products DROP COLUMN short_description;
      END
    `);

    await queryRunner.query(`
      IF OBJECT_ID('products','U') IS NOT NULL AND COL_LENGTH('products','show_in_listing') IS NOT NULL
      BEGIN
        ALTER TABLE products DROP COLUMN show_in_listing;
      END
    `);
  }
}
