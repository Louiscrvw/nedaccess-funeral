import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invoice OCR improvements:
 * 1. Add extraction_metadata column to invoice_verifications for per-field
 *    confidence watermarks and strategy info.
 * 2. Seed VEHICLE_MAKE_ALIASES in aws_config for normalisation of common
 *    make abbreviations found on Namibian dealer invoices.
 */
export class InvoiceOcrImprovements20260629000002 implements MigrationInterface {
  name = 'InvoiceOcrImprovements20260629000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add extraction_metadata column
    await queryRunner.query(`
      ALTER TABLE invoice_verifications
      ADD extraction_metadata NVARCHAR(MAX) NULL
    `);

    console.log('[Migration] Added extraction_metadata column to invoice_verifications');

    // 2. Seed vehicle make alias map (only insert if key doesn't already exist)
    const aliases = JSON.stringify({
      'VW': 'Volkswagen',
      'Volkswagon': 'Volkswagen',
      'Merc': 'Mercedes-Benz',
      'Merc.': 'Mercedes-Benz',
      'MB': 'Mercedes-Benz',
      'Mercedes': 'Mercedes-Benz',
      'Land Rover': 'Land Rover',
      'LR': 'Land Rover',
      'Range Rover': 'Land Rover',
      'Niss': 'Nissan',
      'Nissa': 'Nissan',
      'Hyund': 'Hyundai',
      'Hyundai': 'Hyundai',
      'KIA': 'Kia',
      'Kia': 'Kia',
      'Chev': 'Chevrolet',
      'Chevy': 'Chevrolet',
      'Isuzu': 'Isuzu',
      'Mitsu': 'Mitsubishi',
      'Mitsubishi': 'Mitsubishi',
    });

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM aws_config WHERE config_key = 'VEHICLE_MAKE_ALIASES')
        INSERT INTO aws_config (config_key, config_value, created_at, updated_at)
        VALUES ('VEHICLE_MAKE_ALIASES', @0, GETUTCDATE(), GETUTCDATE())
    `, [aliases]);

    console.log('[Migration] Seeded VEHICLE_MAKE_ALIASES in aws_config');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE invoice_verifications
      DROP COLUMN extraction_metadata
    `);

    await queryRunner.query(`
      DELETE FROM aws_config WHERE config_key = 'VEHICLE_MAKE_ALIASES'
    `);

    console.log('[Migration] Rolled back invoice OCR improvements migration');
  }
}
