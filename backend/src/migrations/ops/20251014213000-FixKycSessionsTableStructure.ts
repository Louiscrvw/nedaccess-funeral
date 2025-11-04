import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixKycSessionsTableStructure20251014213000 implements MigrationInterface {
  name = 'FixKycSessionsTableStructure20251014213000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // First, let's check if there are any foreign key constraints referencing kyc_sessions
    const constraints = await queryRunner.query(`
      SELECT fk.name AS constraint_name, tp.name AS parent_table
      FROM sys.foreign_keys fk 
      INNER JOIN sys.tables tp ON fk.parent_object_id = tp.object_id 
      INNER JOIN sys.tables tr ON fk.referenced_object_id = tr.object_id 
      WHERE tr.name = 'kyc_sessions'
    `);

    console.log('Found foreign key constraints:', constraints);

    // Drop all foreign key constraints that reference kyc_sessions
    for (const constraint of constraints) {
      await queryRunner.query(`
        ALTER TABLE ${constraint.parent_table} DROP CONSTRAINT ${constraint.constraint_name}
      `);
      console.log(`Dropped constraint ${constraint.constraint_name} from ${constraint.parent_table}`);
    }

    // Now drop the kyc_sessions table
    await queryRunner.query(`
      IF OBJECT_ID('kyc_sessions','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_sessions;
      END
    `);

    // Create kyc_sessions table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE kyc_sessions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(128) NULL,
        status NVARCHAR(40) NOT NULL DEFAULT 'CREATED',
        selfie_doc_id BIGINT NULL,
        id_front_doc_id BIGINT NULL,
        id_back_doc_id BIGINT NULL,
        id_hold_doc_id BIGINT NULL,
        notes NVARCHAR(1024) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        application_id BIGINT NULL,
        session_id NVARCHAR(240) NULL,
        kind NVARCHAR(40) NOT NULL DEFAULT 'KYC',
        expires_at DATETIME2 NULL,
        document_type NVARCHAR(40) NULL DEFAULT 'ID_CARD',
        agent_verified BIT NULL DEFAULT 0,
        verification_method NVARCHAR(100) NULL,
        processed_at DATETIME2 NULL
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_user_id ON kyc_sessions (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_status ON kyc_sessions (status)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_session_id ON kyc_sessions (session_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_application_id ON kyc_sessions (application_id)`);

    console.log('✅ Recreated kyc_sessions table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('kyc_sessions','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_sessions;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE kyc_sessions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'CREATED',
        selfie_doc_id BIGINT NULL,
        id_front_doc_id BIGINT NULL,
        id_back_doc_id BIGINT NULL,
        id_hold_doc_id BIGINT NULL,
        notes NVARCHAR(1024) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_user_id ON kyc_sessions (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_status ON kyc_sessions (status)`);

    console.log('✅ Reverted kyc_sessions table to old structure');
  }
}
