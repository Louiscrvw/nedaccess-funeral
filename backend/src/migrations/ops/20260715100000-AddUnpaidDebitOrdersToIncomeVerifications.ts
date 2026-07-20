import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUnpaidDebitOrdersToIncomeVerifications20260715100000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD unpaid_debit_order_count INT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD unpaid_debit_orders NVARCHAR(MAX) NULL
    `);

    console.log('[Migration] Added unpaid_debit_order_count and unpaid_debit_orders columns to income_verifications');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE income_verifications
      DROP COLUMN unpaid_debit_orders
    `);

    await queryRunner.query(`
      ALTER TABLE income_verifications
      DROP COLUMN unpaid_debit_order_count
    `);

    console.log('[Migration] Removed unpaid_debit_order_count and unpaid_debit_orders columns from income_verifications');
  }

}
