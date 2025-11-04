import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixIdentitiesTableStructure20251014212500 implements MigrationInterface {
  name = 'FixIdentitiesTableStructure20251014212500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop the existing identities table and recreate it with the correct structure
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL
      BEGIN
        DROP TABLE identities;
      END
    `);

    // Create identities table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE identities (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NULL,
        kyc_session_id BIGINT NULL,
        last_kyc_session_id BIGINT NULL,
        
        -- Legacy columns (from old structure)
        surname NVARCHAR(320) NULL,
        first_names NVARCHAR(320) NULL,
        id_type NVARCHAR(64) NULL,
        id_number NVARCHAR(128) NULL,
        dob DATE NULL,
        country NVARCHAR(128) NULL,
        gender NVARCHAR(64) NULL,
        confidence NVARCHAR(MAX) NULL,
        raw_json NVARCHAR(MAX) NULL,
        
        -- Standardized columns (for agent KYC)
        first_name NVARCHAR(320) NULL,
        last_name NVARCHAR(320) NULL,
        middle_name NVARCHAR(320) NULL,
        date_of_birth DATE NULL,
        sex NVARCHAR(20) NULL,
        nationality NVARCHAR(200) NULL,
        document_type NVARCHAR(100) NULL,
        extracted_data_json TEXT NULL,
        
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_identities_user_id ON identities (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_identities_kyc_session_id ON identities (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_identities_last_kyc_session_id ON identities (last_kyc_session_id)`);

    console.log('✅ Recreated identities table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('identities','U') IS NOT NULL
      BEGIN
        DROP TABLE identities;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE identities (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NULL,
        kyc_session_id BIGINT NULL,
        last_kyc_session_id BIGINT NULL,
        
        -- Standardized columns (for agent KYC)
        first_name NVARCHAR(160) NULL,
        last_name NVARCHAR(160) NULL,
        middle_name NVARCHAR(160) NULL,
        date_of_birth DATE NULL,
        sex NVARCHAR(20) NULL,
        nationality NVARCHAR(200) NULL,
        document_type NVARCHAR(100) NULL,
        extracted_data_json TEXT NULL,
        
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_identities_user_id ON identities (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_identities_kyc_session_id ON identities (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_identities_last_kyc_session_id ON identities (last_kyc_session_id)`);

    console.log('✅ Reverted identities table to old structure');
  }
}
