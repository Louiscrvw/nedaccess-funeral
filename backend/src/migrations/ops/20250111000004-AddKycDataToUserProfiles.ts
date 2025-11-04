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

    // Optional: Migrate existing KYC data from application_answers to user_profiles
    console.log('🔄 Migrating existing KYC data from applications (if tables exist)...');

    await queryRunner.query(`
      IF OBJECT_ID('application_answers', 'U') IS NOT NULL 
         AND OBJECT_ID('applications', 'U') IS NOT NULL 
         AND OBJECT_ID('products', 'U') IS NOT NULL
      BEGIN
        DECLARE @sql NVARCHAR(MAX) = N'
          UPDATE up
          SET up.kyc_data = (
            SELECT 
              ''{'' + STRING_AGG(
                ''"'' + aa.field_key + ''"'':'': '' + aa.field_value, 
                '',''
              ) + ''}''
            FROM applications a
            INNER JOIN application_answers aa ON aa.application_id = a.id
            INNER JOIN products p ON p.id = a.product_id
            WHERE a.user_id = CAST(up.user_id AS NVARCHAR(64))
              AND p.key_slug = ''kyc_onboarding''
            GROUP BY a.user_id
          )
          FROM user_profiles up
          WHERE EXISTS (
            SELECT 1
            FROM applications a
            INNER JOIN products p ON p.id = a.product_id
            WHERE a.user_id = CAST(up.user_id AS NVARCHAR(64))
              AND p.key_slug = ''kyc_onboarding''
          )';
        EXEC sp_executesql @sql;
      END
    `);

    console.log('✅ Existing KYC data migration step completed (skipped if source tables missing)');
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

