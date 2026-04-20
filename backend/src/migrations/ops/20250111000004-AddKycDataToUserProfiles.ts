import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * @deprecated This migration is superseded by 20251104000001-RemoveKycDataColumn
 * 
 * The kyc_data column was used to store KYC data as a JSON blob, but this approach
 * has been replaced with normalized database tables (identities, addresses, contact_details, employment_details).
 * 
 * This migration is kept for historical reference and for databases that haven't yet
 * run the removal migration.
 */
export class AddKycDataToUserProfiles20250111000004 implements MigrationInterface {
  name = 'AddKycDataToUserProfiles20250111000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Adding kyc_data column to user_profiles table...');

    // Ensure user_profiles table exists (fresh databases)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='user_profiles' AND xtype='U')
      CREATE TABLE user_profiles (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL UNIQUE,
        profile_json NVARCHAR(MAX) NULL,
        kyc_data NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_user_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    // Add kyc_data JSON column to store KYC form answers
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'kyc_data'
      )
      ALTER TABLE user_profiles ADD kyc_data NVARCHAR(MAX) NULL
    `);

    console.log('✅ kyc_data column added to user_profiles');

    // Data migration step removed — this migration is deprecated and the
    // kyc_data column is removed by 20251104000001-RemoveKycDataColumn.
    console.log('⏭️  Skipping deprecated data migration step');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Removing kyc_data column from user_profiles...');

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'kyc_data'
      )
      ALTER TABLE user_profiles DROP COLUMN kyc_data
    `);

    console.log('✅ kyc_data column removed from user_profiles');
  }
}

