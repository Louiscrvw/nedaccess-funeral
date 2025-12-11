import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTransactionDataToIncomeVerifications20251211070000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add raw_table_data column to store AWS Textract table blocks
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ADD raw_table_data NVARCHAR(MAX) NULL
    `);

    // Add all_transactions column to store all parsed transactions
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ADD all_transactions NVARCHAR(MAX) NULL
    `);

    console.log('[Migration] Added raw_table_data and all_transactions columns to income_verifications');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop columns
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      DROP COLUMN all_transactions
    `);

    await queryRunner.query(`
      ALTER TABLE income_verifications 
      DROP COLUMN raw_table_data
    `);

    console.log('[Migration] Removed raw_table_data and all_transactions columns from income_verifications');
  }
}

