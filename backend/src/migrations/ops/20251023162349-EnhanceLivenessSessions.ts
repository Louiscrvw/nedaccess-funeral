import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnhanceLivenessSessions20251023162349 implements MigrationInterface {
  name = 'EnhanceLivenessSessions20251023162349'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add liveness confidence and metadata columns if they don't exist
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_confidence')
      BEGIN
        ALTER TABLE kyc_sessions ADD liveness_confidence DECIMAL(5,2) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_status')
      BEGIN
        ALTER TABLE kyc_sessions ADD liveness_status NVARCHAR(50) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_metadata')
      BEGIN
        ALTER TABLE kyc_sessions ADD liveness_metadata NVARCHAR(MAX) NULL; -- JSON
      END
    `);

    console.log('✅ Enhanced kyc_sessions table with liveness tracking columns');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop columns
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_metadata')
      BEGIN
        ALTER TABLE kyc_sessions DROP COLUMN liveness_metadata;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_status')
      BEGIN
        ALTER TABLE kyc_sessions DROP COLUMN liveness_status;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('kyc_sessions') AND name = 'liveness_confidence')
      BEGIN
        ALTER TABLE kyc_sessions DROP COLUMN liveness_confidence;
      END
    `);

    console.log('✅ Removed liveness tracking columns from kyc_sessions');
  }
}

