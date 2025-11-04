import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * @deprecated This migration is superseded by 20251104000001-RemoveKycDataColumn
 * 
 * This migration removed legacy profile columns and consolidated data into kyc_data JSON blob,
 * but that approach has since been replaced with normalized database tables.
 * 
 * This migration is kept for historical reference only.
 */
export class RemoveLegacyProfileColumns20250111000005 implements MigrationInterface {
  name = 'RemoveLegacyProfileColumns20250111000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Removing legacy KYC-related columns from user_profiles...');

    // Before dropping, migrate any existing data to kyc_data JSON if not already there
    console.log('🔄 Ensuring all legacy data is migrated to kyc_data...');
    
    await queryRunner.query(`
      IF OBJECT_ID('user_profiles','U') IS NOT NULL AND 
         COL_LENGTH('user_profiles','marital_status') IS NOT NULL
      BEGIN
        DECLARE @sql NVARCHAR(MAX) = N'
          UPDATE user_profiles
          SET kyc_data = (
            SELECT 
              ''{'' + 
              ISNULL(''"marital_status":"'' + marital_status + ''"'', '''') +
              CASE WHEN marital_status IS NOT NULL AND (
                residential_line1 IS NOT NULL OR residential_line2 IS NOT NULL OR 
                residential_city IS NOT NULL OR residential_postal_code IS NOT NULL OR 
                residential_country IS NOT NULL OR postal_line1 IS NOT NULL OR 
                postal_line2 IS NOT NULL OR postal_city IS NOT NULL OR 
                postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"residential_line1":"'' + residential_line1 + ''"'', '''') +
              CASE WHEN residential_line1 IS NOT NULL AND (
                residential_line2 IS NOT NULL OR residential_city IS NOT NULL OR 
                residential_postal_code IS NOT NULL OR residential_country IS NOT NULL OR 
                postal_line1 IS NOT NULL OR postal_line2 IS NOT NULL OR 
                postal_city IS NOT NULL OR postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"residential_line2":"'' + residential_line2 + ''"'', '''') +
              CASE WHEN residential_line2 IS NOT NULL AND (
                residential_city IS NOT NULL OR residential_postal_code IS NOT NULL OR 
                residential_country IS NOT NULL OR postal_line1 IS NOT NULL OR 
                postal_line2 IS NOT NULL OR postal_city IS NOT NULL OR 
                postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"residential_city":"'' + residential_city + ''"'', '''') +
              CASE WHEN residential_city IS NOT NULL AND (
                residential_postal_code IS NOT NULL OR residential_country IS NOT NULL OR 
                postal_line1 IS NOT NULL OR postal_line2 IS NOT NULL OR 
                postal_city IS NOT NULL OR postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"residential_postal_code":"'' + residential_postal_code + ''"'', '''') +
              CASE WHEN residential_postal_code IS NOT NULL AND (
                residential_country IS NOT NULL OR postal_line1 IS NOT NULL OR 
                postal_line2 IS NOT NULL OR postal_city IS NOT NULL OR 
                postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"residential_country":"'' + residential_country + ''"'', '''') +
              CASE WHEN residential_country IS NOT NULL AND (
                postal_line1 IS NOT NULL OR postal_line2 IS NOT NULL OR 
                postal_city IS NOT NULL OR postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"postal_line1":"'' + postal_line1 + ''"'', '''') +
              CASE WHEN postal_line1 IS NOT NULL AND (
                postal_line2 IS NOT NULL OR postal_city IS NOT NULL OR 
                postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"postal_line2":"'' + postal_line2 + ''"'', '''') +
              CASE WHEN postal_line2 IS NOT NULL AND (
                postal_city IS NOT NULL OR postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"postal_city":"'' + postal_city + ''"'', '''') +
              CASE WHEN postal_city IS NOT NULL AND (
                postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
              ) THEN '','' ELSE '''' END +
              ISNULL(''"postal_postal_code":"'' + postal_postal_code + ''"'', '''') +
              CASE WHEN postal_postal_code IS NOT NULL AND postal_country IS NOT NULL THEN '','' ELSE '''' END +
              ISNULL(''"postal_country":"'' + postal_country + ''"'', '''') +
              ''}''
          )
          WHERE kyc_data IS NULL
            AND (
              marital_status IS NOT NULL OR
              residential_line1 IS NOT NULL OR residential_line2 IS NOT NULL OR 
              residential_city IS NOT NULL OR residential_postal_code IS NOT NULL OR 
              residential_country IS NOT NULL OR postal_line1 IS NOT NULL OR 
              postal_line2 IS NOT NULL OR postal_city IS NOT NULL OR 
              postal_postal_code IS NOT NULL OR postal_country IS NOT NULL
            )';
        EXEC sp_executesql @sql;
      END
    `);

    console.log('✅ Legacy data migrated to kyc_data');

    // Now drop the legacy columns
    console.log('🔄 Dropping legacy columns...');

    // Drop in reverse order (not strictly necessary but good practice)
    await queryRunner.query(`IF COL_LENGTH('user_profiles','postal_country') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN postal_country`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','postal_postal_code') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN postal_postal_code`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','postal_city') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN postal_city`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','postal_line2') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN postal_line2`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','postal_line1') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN postal_line1`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','residential_country') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN residential_country`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','residential_postal_code') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN residential_postal_code`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','residential_city') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN residential_city`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','residential_line2') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN residential_line2`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','residential_line1') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN residential_line1`);
    await queryRunner.query(`IF COL_LENGTH('user_profiles','marital_status') IS NOT NULL ALTER TABLE user_profiles DROP COLUMN marital_status`);

    console.log('✅ Removed legacy columns from user_profiles');
    console.log('ℹ️  user_profiles now only has: user_id, kyc_data, created_at, updated_at');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Restoring legacy columns to user_profiles...');

    // Re-add the columns
    await queryRunner.query(`ALTER TABLE user_profiles ADD marital_status NVARCHAR(30) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD residential_line1 NVARCHAR(200) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD residential_line2 NVARCHAR(200) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD residential_city NVARCHAR(100) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD residential_postal_code NVARCHAR(20) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD residential_country NVARCHAR(80) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD postal_line1 NVARCHAR(200) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD postal_line2 NVARCHAR(200) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD postal_city NVARCHAR(100) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD postal_postal_code NVARCHAR(20) NULL`);
    await queryRunner.query(`ALTER TABLE user_profiles ADD postal_country NVARCHAR(80) NULL`);

    console.log('✅ Restored legacy columns to user_profiles');
  }
}

