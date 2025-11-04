import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNormalizedKycTables20250124000001 implements MigrationInterface {
  name = 'CreateNormalizedKycTables20250124000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create contact_details table
    await queryRunner.query(`
      CREATE TABLE contact_details (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        mobile_country_code NVARCHAR(10) NULL,
        mobile_number NVARCHAR(40) NULL,
        email NVARCHAR(255) NULL,
        allow_email BIT NOT NULL DEFAULT 0,
        allow_sms BIT NOT NULL DEFAULT 0,
        allow_phone BIT NOT NULL DEFAULT 0,
        allow_direct_mail BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_contact_details_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_contact_details_user_id ON contact_details (user_id)`);

    // 2. Create addresses table
    await queryRunner.query(`
      CREATE TABLE addresses (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        address_type NVARCHAR(20) NOT NULL,
        unit_number NVARCHAR(50) NULL,
        building_name NVARCHAR(100) NULL,
        street_number NVARCHAR(50) NULL,
        street_name NVARCHAR(200) NULL,
        address_line_1 NVARCHAR(200) NULL,
        address_line_2 NVARCHAR(200) NULL,
        suburb NVARCHAR(100) NULL,
        city NVARCHAR(100) NOT NULL,
        region NVARCHAR(100) NOT NULL,
        postal_code NVARCHAR(20) NULL,
        country NVARCHAR(100) NOT NULL,
        is_primary BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT chk_address_type CHECK (address_type IN ('POSTAL', 'RESIDENTIAL'))
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_addresses_user_id ON addresses (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_addresses_type ON addresses (address_type)`);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_addresses_user_type_primary ON addresses (user_id, address_type) WHERE is_primary = 1`);

    // 3. Create employment_details table
    await queryRunner.query(`
      CREATE TABLE employment_details (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        employment_status NVARCHAR(50) NULL,
        occupation NVARCHAR(200) NULL,
        employer_name NVARCHAR(200) NULL,
        income_frequency NVARCHAR(20) NULL,
        total_monthly_income DECIMAL(18,2) NULL,
        married_in_community_of_property BIT NOT NULL DEFAULT 0,
        srcfunds_salary BIT NOT NULL DEFAULT 0,
        srcfunds_business BIT NOT NULL DEFAULT 0,
        srcfunds_investment BIT NOT NULL DEFAULT 0,
        srcfunds_pension BIT NOT NULL DEFAULT 0,
        srcfunds_other BIT NOT NULL DEFAULT 0,
        srcfunds_other_description NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_employment_details_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_employment_details_user_id ON employment_details (user_id)`);

    // 4. Create liveness_verifications table
    await queryRunner.query(`
      CREATE TABLE liveness_verifications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        aws_session_id NVARCHAR(240) NULL,
        status NVARCHAR(40) NOT NULL DEFAULT 'IN_PROGRESS',
        confidence_score DECIMAL(5,2) NULL,
        confidence_threshold DECIMAL(5,2) NULL,
        reference_image_s3_key NVARCHAR(500) NULL,
        selfie_similarity DECIMAL(5,2) NULL,
        id_front_similarity DECIMAL(5,2) NULL,
        liveness_metadata NVARCHAR(MAX) NULL,
        verified_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT chk_liveness_status CHECK (status IN ('SUCCEEDED', 'FAILED', 'IN_PROGRESS', 'EXPIRED'))
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_liveness_kyc_session ON liveness_verifications (kyc_session_id)`);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_liveness_aws_session ON liveness_verifications (aws_session_id) WHERE aws_session_id IS NOT NULL`);

    console.log('✅ Created normalized KYC tables: contact_details, addresses, employment_details, liveness_verifications');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS liveness_verifications`);
    await queryRunner.query(`DROP TABLE IF EXISTS employment_details`);
    await queryRunner.query(`DROP TABLE IF EXISTS addresses`);
    await queryRunner.query(`DROP TABLE IF EXISTS contact_details`);
    console.log('✅ Dropped normalized KYC tables');
  }
}

