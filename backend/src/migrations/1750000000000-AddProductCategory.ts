import { MigrationInterface, QueryRunner } from "typeorm";

export class AddProductCategory1750000000000 implements MigrationInterface {
    name = 'AddProductCategory1750000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Add category column if it doesn't exist
        const cols = await queryRunner.query(`
            SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_NAME = 'products' AND COLUMN_NAME = 'category'
        `);
        if (cols.length === 0) {
            await queryRunner.query(`
                ALTER TABLE products ADD category VARCHAR(40) NULL
            `);
        }

        // Seed known product categories
        await queryRunner.query(`
            UPDATE products SET category = 'credit'
            WHERE key_slug IN ('personal_loan', 'vehicle_finance', 'overdraft')
              AND category IS NULL
        `);
        await queryRunner.query(`
            UPDATE products SET category = 'insurance'
            WHERE key_slug IN ('funeral_cover_tcs', 'funeral_fixed', 'funeral_cover')
              AND category IS NULL
        `);
        await queryRunner.query(`
            UPDATE products SET category = 'transactional'
            WHERE key_slug IN ('casa_account')
              AND category IS NULL
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE products DROP COLUMN IF EXISTS category
        `);
    }
}
