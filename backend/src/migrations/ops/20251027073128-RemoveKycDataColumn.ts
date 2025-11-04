import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveKycDataColumn20251027073128 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop kyc_data column from user_profiles
    // KYC data is now stored in normalized tables: identities, contact_details, addresses, employment_details
    await queryRunner.query(`
      ALTER TABLE user_profiles DROP COLUMN kyc_data;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Re-add kyc_data column for rollback
    await queryRunner.query(`
      ALTER TABLE user_profiles 
      ADD kyc_data NVARCHAR(MAX) NULL;
    `);
  }
}

