import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCalculationMetadataToIncomeVerifications20260719140000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD calculation_metadata NVARCHAR(MAX) NULL
    `);

    console.log('[Migration] Added calculation_metadata column to income_verifications');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE income_verifications
      DROP COLUMN calculation_metadata
    `);

    console.log('[Migration] Removed calculation_metadata column from income_verifications');
  }

}
