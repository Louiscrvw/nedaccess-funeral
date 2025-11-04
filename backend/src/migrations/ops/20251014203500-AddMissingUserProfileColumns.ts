import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingUserProfileColumns20251014203500 implements MigrationInterface {
  name = 'AddMissingUserProfileColumns20251014203500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add missing profile columns to users table
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        -- Add first_name column if missing
        IF COL_LENGTH('users','first_name') IS NULL
        BEGIN
          ALTER TABLE users ADD first_name NVARCHAR(100) NOT NULL DEFAULT '';
        END

        -- Add last_name column if missing
        IF COL_LENGTH('users','last_name') IS NULL
        BEGIN
          ALTER TABLE users ADD last_name NVARCHAR(100) NOT NULL DEFAULT '';
        END

        -- Add id_number column if missing
        IF COL_LENGTH('users','id_number') IS NULL
        BEGIN
          ALTER TABLE users ADD id_number NVARCHAR(20) NULL;
        END

        -- Add verification_token column if missing
        IF COL_LENGTH('users','verification_token') IS NULL
        BEGIN
          ALTER TABLE users ADD verification_token NVARCHAR(255) NULL;
        END
      END
    `);

    console.log('✅ Added missing profile columns to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove added columns (if they exist)
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        IF COL_LENGTH('users','verification_token') IS NOT NULL
          ALTER TABLE users DROP COLUMN verification_token;
        
        IF COL_LENGTH('users','id_number') IS NOT NULL
          ALTER TABLE users DROP COLUMN id_number;
        
        IF COL_LENGTH('users','last_name') IS NOT NULL
          ALTER TABLE users DROP COLUMN last_name;
        
        IF COL_LENGTH('users','first_name') IS NOT NULL
          ALTER TABLE users DROP COLUMN first_name;
      END
    `);
  }
}
