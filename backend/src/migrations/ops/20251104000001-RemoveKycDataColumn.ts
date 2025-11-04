import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveKycDataColumn20251104000001 implements MigrationInterface {
  name = 'RemoveKycDataColumn20251104000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🗑️  Removing legacy kyc_data and profile_json columns from user_profiles...');

    // Drop kyc_data column (legacy JSON blob)
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'kyc_data'
      )
      BEGIN
        ALTER TABLE user_profiles DROP COLUMN kyc_data;
        PRINT '   ✓ Dropped kyc_data column';
      END
      ELSE
      BEGIN
        PRINT '   ⊙ kyc_data column does not exist';
      END
    `);

    // Drop profile_json column (also legacy)
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'profile_json'
      )
      BEGIN
        ALTER TABLE user_profiles DROP COLUMN profile_json;
        PRINT '   ✓ Dropped profile_json column';
      END
      ELSE
      BEGIN
        PRINT '   ⊙ profile_json column does not exist';
      END
    `);

    console.log('✅ Legacy columns removed successfully');
    console.log('   All KYC data is now stored in normalized tables:');
    console.log('   - identities');
    console.log('   - addresses');
    console.log('   - contact_details');
    console.log('   - employment_details');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('⚠️  Rolling back: Re-adding legacy columns to user_profiles...');
    
    // Re-add kyc_data column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'kyc_data'
      )
      BEGIN
        ALTER TABLE user_profiles ADD kyc_data NVARCHAR(MAX) NULL;
        PRINT '   ✓ Re-added kyc_data column';
      END
    `);

    // Re-add profile_json column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
        WHERE TABLE_NAME = 'user_profiles' AND COLUMN_NAME = 'profile_json'
      )
      BEGIN
        ALTER TABLE user_profiles ADD profile_json NVARCHAR(MAX) NULL;
        PRINT '   ✓ Re-added profile_json column';
      END
    `);

    console.log('✅ Rollback complete');
  }
}

