import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropFatcaTables20251012000001 implements MigrationInterface {
  name = 'DropFatcaTables20251012000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🗑️  Dropping FATCA-related tables (moved to form definitions)...');

    // Drop foreign key constraints first
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'FK_fatca_us_tax_residencies_fatca_self_certs'
      )
      ALTER TABLE fatca_us_tax_residencies
      DROP CONSTRAINT FK_fatca_us_tax_residencies_fatca_self_certs
    `);

    // Drop tables
    await queryRunner.query(`DROP TABLE IF EXISTS fatca_us_tax_residencies`);
    console.log('   ✓ Dropped fatca_us_tax_residencies');

    await queryRunner.query(`DROP TABLE IF EXISTS fatca_self_certs`);
    console.log('   ✓ Dropped fatca_self_certs');

    await queryRunner.query(`DROP TABLE IF EXISTS lkp_tin_unavailable_reasons`);
    console.log('   ✓ Dropped lkp_tin_unavailable_reasons');

    await queryRunner.query(`DROP TABLE IF EXISTS lkp_us_renunciation_reasons`);
    console.log('   ✓ Dropped lkp_us_renunciation_reasons');

    console.log('✅ FATCA tables dropped successfully');
    console.log('📝 Note: FATCA data collection will now be handled via form definitions');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('❌ Rollback: Recreating FATCA tables...');

    // Recreate lkp_us_renunciation_reasons
    await queryRunner.query(`
      CREATE TABLE lkp_us_renunciation_reasons (
        code NVARCHAR(8) PRIMARY KEY,
        label NVARCHAR(255) NOT NULL,
        description TEXT NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      )
    `);

    // Recreate lkp_tin_unavailable_reasons
    await queryRunner.query(`
      CREATE TABLE lkp_tin_unavailable_reasons (
        code NVARCHAR(2) PRIMARY KEY,
        label NVARCHAR(255) NOT NULL,
        description TEXT NULL,
        created_at DATETIME2 DEFAULT GETUTCDATE(),
        updated_at DATETIME2 DEFAULT GETUTCDATE()
      )
    `);

    // Recreate fatca_self_certs
    await queryRunner.query(`
      CREATE TABLE fatca_self_certs (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(64) NOT NULL,
        kyc_session_id BIGINT NULL,
        is_us_citizen_or_person_or_national BIT NOT NULL DEFAULT 0,
        has_tax_obligations_outside_namibia BIT NOT NULL DEFAULT 0,
        born_in_us_or_ever_us_national BIT NOT NULL DEFAULT 0,
        has_renounced_us_citizenship BIT NULL,
        provided_certificate_of_loss_of_nationality BIT NULL,
        renunciation_reason_code NVARCHAR(8) NULL,
        provided_w9 BIT NOT NULL DEFAULT 0,
        provided_w8_ben BIT NOT NULL DEFAULT 0,
        provided_w8_eci BIT NOT NULL DEFAULT 0,
        declared_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_fatca_user ON fatca_self_certs(user_id)`);
    await queryRunner.query(`CREATE INDEX idx_fatca_kyc_session ON fatca_self_certs(kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_fatca_us_flags ON fatca_self_certs(is_us_citizen_or_person_or_national)`);
    await queryRunner.query(`CREATE INDEX idx_fatca_declared_at ON fatca_self_certs(declared_at)`);

    // Recreate fatca_us_tax_residencies
    await queryRunner.query(`
      CREATE TABLE fatca_us_tax_residencies (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        fatca_self_cert_id BIGINT NOT NULL,
        country_iso2 CHAR(2) NOT NULL,
        us_tin NVARCHAR(32) NULL,
        tin_unavailable_reason_code NVARCHAR(2) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        FOREIGN KEY (fatca_self_cert_id) REFERENCES fatca_self_certs(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_fatca_residency_cert ON fatca_us_tax_residencies(fatca_self_cert_id)`);

    console.log('✅ FATCA tables recreated');
  }
}

