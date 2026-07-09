import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateIdentitiesTableForAgentKyc20251012210001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Only run if identities table exists (fresh DBs may not have it)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NULL RETURN;
    `);

    // Make kyc_session_id nullable (it's currently NOT NULL)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','kyc_session_id') IS NOT NULL
      BEGIN
        ALTER TABLE identities ALTER COLUMN kyc_session_id BIGINT NULL;
      END
    `);

    // Add user_id column (link to users table)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','user_id') IS NULL
      BEGIN
        ALTER TABLE identities ADD user_id BIGINT NULL;
      END
    `);

    // Add index on user_id for fast lookups
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='idx_identity_user' AND object_id=OBJECT_ID('identities'))
      BEGIN
        CREATE INDEX idx_identity_user ON identities(user_id);
      END
    `);

    // Add additional identity fields for agent KYC (skip created_at/updated_at if they exist)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL
      BEGIN
        IF COL_LENGTH('identities','first_name') IS NULL ALTER TABLE identities ADD first_name NVARCHAR(160) NULL;
        IF COL_LENGTH('identities','last_name') IS NULL ALTER TABLE identities ADD last_name NVARCHAR(160) NULL;
        IF COL_LENGTH('identities','middle_name') IS NULL ALTER TABLE identities ADD middle_name NVARCHAR(160) NULL;
        IF COL_LENGTH('identities','date_of_birth') IS NULL ALTER TABLE identities ADD date_of_birth DATE NULL;
        IF COL_LENGTH('identities','sex') IS NULL ALTER TABLE identities ADD sex NVARCHAR(10) NULL;
        IF COL_LENGTH('identities','nationality') IS NULL ALTER TABLE identities ADD nationality NVARCHAR(100) NULL;
        IF COL_LENGTH('identities','document_type') IS NULL ALTER TABLE identities ADD document_type NVARCHAR(50) NULL;
        IF COL_LENGTH('identities','extracted_data_json') IS NULL ALTER TABLE identities ADD extracted_data_json TEXT NULL;
        IF COL_LENGTH('identities','last_kyc_session_id') IS NULL ALTER TABLE identities ADD last_kyc_session_id BIGINT NULL;
      END
    `);

    // Add created_at and updated_at only if they don't exist (and table exists)
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','created_at') IS NULL
      BEGIN
        ALTER TABLE identities ADD created_at DATETIME2 NULL DEFAULT GETUTCDATE();
      END
    `);

    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','updated_at') IS NULL
      BEGIN
        ALTER TABLE identities ADD updated_at DATETIME2 NULL DEFAULT GETUTCDATE();
      END
    `);

    // Migrate existing kyc_session_id data to last_kyc_session_id
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL AND COL_LENGTH('identities','last_kyc_session_id') IS NOT NULL
      BEGIN
        UPDATE identities SET last_kyc_session_id = kyc_session_id WHERE kyc_session_id IS NOT NULL;
      END
    `);

    // Map existing data to new columns only if the old column names exist.
    // After RecreateKycCoreTables the identities table already has the new schema,
    // so the old columns (first_names, surname, dob, etc.) won't be present.
    // Must use sp_executesql — SQL Server resolves column names at compile time.
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL
         AND COL_LENGTH('identities','first_name') IS NOT NULL
         AND COL_LENGTH('identities','first_names') IS NOT NULL
         AND COL_LENGTH('identities','surname') IS NOT NULL
      BEGIN
        EXEC sp_executesql N'
          UPDATE identities
          SET
            first_name    = first_names,
            last_name     = surname,
            date_of_birth = dob,
            sex           = gender,
            document_type = id_type,
            nationality   = country
          WHERE first_names IS NOT NULL OR surname IS NOT NULL
        '
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop added columns
    await queryRunner.query(`
      ALTER TABLE identities 
      DROP COLUMN IF EXISTS user_id,
                          first_name,
                          last_name,
                          middle_name,
                          date_of_birth,
                          sex,
                          nationality,
                          document_type,
                          extracted_data_json,
                          last_kyc_session_id,
                          created_at,
                          updated_at
    `);

    // Drop index
    await queryRunner.query(`
      DROP INDEX IF EXISTS idx_identity_user ON identities
    `);
  }
}

