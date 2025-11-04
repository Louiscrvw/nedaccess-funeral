import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingIdentityColumns20251028000003 implements MigrationInterface {
  name = 'AddMissingIdentityColumns20251028000003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Adding missing columns to identities table...');
    
    // Add title column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','title') IS NULL
      BEGIN
        ALTER TABLE identities ADD title NVARCHAR(20) NULL;
      END
    `);

    // Add place_of_birth column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','place_of_birth') IS NULL
      BEGIN
        ALTER TABLE identities ADD place_of_birth NVARCHAR(200) NULL;
      END
    `);

    // Add country_of_birth column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','country_of_birth') IS NULL
      BEGIN
        ALTER TABLE identities ADD country_of_birth NVARCHAR(100) NULL;
      END
    `);

    // Add residence_status column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','residence_status') IS NULL
      BEGIN
        ALTER TABLE identities ADD residence_status NVARCHAR(50) NULL;
      END
    `);

    // Add passport_issue_date column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','passport_issue_date') IS NULL
      BEGIN
        ALTER TABLE identities ADD passport_issue_date DATE NULL;
      END
    `);

    // Add passport_expiry_date column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','passport_expiry_date') IS NULL
      BEGIN
        ALTER TABLE identities ADD passport_expiry_date DATE NULL;
      END
    `);

    // Add passport_issue_place column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','passport_issue_place') IS NULL
      BEGIN
        ALTER TABLE identities ADD passport_issue_place NVARCHAR(200) NULL;
      END
    `);

    // Add passport_issue_country column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','passport_issue_country') IS NULL
      BEGIN
        ALTER TABLE identities ADD passport_issue_country NVARCHAR(100) NULL;
      END
    `);

    // Add verification_source column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','verification_source') IS NULL
      BEGIN
        ALTER TABLE identities ADD verification_source NVARCHAR(20) NULL;
      END
    `);

    // Add CHECK constraint for verification_source if column was just added
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','verification_source') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'chk_identity_verification_source')
      BEGIN
        ALTER TABLE identities 
        ADD CONSTRAINT chk_identity_verification_source 
        CHECK (verification_source IN ('AWS', 'AGENT') OR verification_source IS NULL);
      END
    `);

    // Add verified_at column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','verified_at') IS NULL
      BEGIN
        ALTER TABLE identities ADD verified_at DATETIME2 NULL;
      END
    `);

    // Add verified_by_agent_id column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','verified_by_agent_id') IS NULL
      BEGIN
        ALTER TABLE identities ADD verified_by_agent_id BIGINT NULL;
      END
    `);

    // Add foreign key for verified_by_agent_id if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','verified_by_agent_id') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_identities_verified_by_agent')
      BEGIN
        ALTER TABLE identities 
        ADD CONSTRAINT fk_identities_verified_by_agent 
        FOREIGN KEY (verified_by_agent_id) REFERENCES users(id) ON DELETE NO ACTION;
      END
    `);

    // Add confidence_score column if it doesn't exist
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL 
        AND COL_LENGTH('identities','confidence_score') IS NULL
      BEGIN
        ALTER TABLE identities ADD confidence_score DECIMAL(5,2) NULL;
      END
    `);

    console.log('✅ Successfully added missing columns to identities table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Removing added columns from identities table...');

    // Drop foreign key constraint first
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_identities_verified_by_agent')
      BEGIN
        ALTER TABLE identities DROP CONSTRAINT fk_identities_verified_by_agent;
      END
    `);

    // Drop check constraint
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'chk_identity_verification_source')
      BEGIN
        ALTER TABLE identities DROP CONSTRAINT chk_identity_verification_source;
      END
    `);

    // Drop columns in reverse order
    await queryRunner.query(`IF COL_LENGTH('identities','confidence_score') IS NOT NULL ALTER TABLE identities DROP COLUMN confidence_score`);
    await queryRunner.query(`IF COL_LENGTH('identities','verified_by_agent_id') IS NOT NULL ALTER TABLE identities DROP COLUMN verified_by_agent_id`);
    await queryRunner.query(`IF COL_LENGTH('identities','verified_at') IS NOT NULL ALTER TABLE identities DROP COLUMN verified_at`);
    await queryRunner.query(`IF COL_LENGTH('identities','verification_source') IS NOT NULL ALTER TABLE identities DROP COLUMN verification_source`);
    await queryRunner.query(`IF COL_LENGTH('identities','passport_issue_country') IS NOT NULL ALTER TABLE identities DROP COLUMN passport_issue_country`);
    await queryRunner.query(`IF COL_LENGTH('identities','passport_issue_place') IS NOT NULL ALTER TABLE identities DROP COLUMN passport_issue_place`);
    await queryRunner.query(`IF COL_LENGTH('identities','passport_expiry_date') IS NOT NULL ALTER TABLE identities DROP COLUMN passport_expiry_date`);
    await queryRunner.query(`IF COL_LENGTH('identities','passport_issue_date') IS NOT NULL ALTER TABLE identities DROP COLUMN passport_issue_date`);
    await queryRunner.query(`IF COL_LENGTH('identities','residence_status') IS NOT NULL ALTER TABLE identities DROP COLUMN residence_status`);
    await queryRunner.query(`IF COL_LENGTH('identities','country_of_birth') IS NOT NULL ALTER TABLE identities DROP COLUMN country_of_birth`);
    await queryRunner.query(`IF COL_LENGTH('identities','place_of_birth') IS NOT NULL ALTER TABLE identities DROP COLUMN place_of_birth`);
    await queryRunner.query(`IF COL_LENGTH('identities','title') IS NOT NULL ALTER TABLE identities DROP COLUMN title`);

    console.log('✅ Successfully removed columns from identities table');
  }
}

