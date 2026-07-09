import { MigrationInterface, QueryRunner } from 'typeorm';

export class RecreateKycCoreTables20250124000002 implements MigrationInterface {
  name = 'RecreateKycCoreTables20250124000002'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop existing tables in correct order (respecting FKs)
    console.log('⚠️  Dropping existing KYC core tables...');
    
    // Drop ALL FK constraints that reference kyc_sessions before dropping it.
    // On a fresh install the migration chain creates several FKs to kyc_sessions
    // (liveness_verifications, risk_events, etc.) that must all be removed first.
    await queryRunner.query(`
      DECLARE @sql NVARCHAR(MAX) = N'';
      SELECT @sql += 'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(fk.parent_object_id))
                   + '.' + QUOTENAME(OBJECT_NAME(fk.parent_object_id))
                   + ' DROP CONSTRAINT ' + QUOTENAME(fk.name) + ';'
      FROM sys.foreign_keys fk
      INNER JOIN sys.tables tr ON tr.object_id = fk.referenced_object_id
      WHERE tr.name = 'kyc_sessions';
      IF LEN(@sql) > 0 EXEC sp_executesql @sql;
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS selfie_comparisons`);
    await queryRunner.query(`DROP TABLE IF EXISTS document_ocr`);
    await queryRunner.query(`DROP TABLE IF EXISTS kyc_reviews`);
    await queryRunner.query(`DROP TABLE IF EXISTS identities`);
    await queryRunner.query(`DROP TABLE IF EXISTS kyc_documents`);
    await queryRunner.query(`DROP TABLE IF EXISTS kyc_sessions`);

    // 1. Recreate kyc_sessions with cleaned structure
    await queryRunner.query(`
      CREATE TABLE kyc_sessions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        session_id NVARCHAR(240) NULL,
        kind NVARCHAR(20) NOT NULL DEFAULT 'KYC',
        document_type NVARCHAR(50) NULL DEFAULT 'ID_CARD',
        status NVARCHAR(40) NOT NULL DEFAULT 'CREATED',
        selfie_doc_id BIGINT NULL,
        id_front_doc_id BIGINT NULL,
        id_back_doc_id BIGINT NULL,
        id_hold_doc_id BIGINT NULL,
        verification_method NVARCHAR(50) NULL,
        agent_verified_by BIGINT NULL,
        expires_at DATETIME2 NULL,
        processed_at DATETIME2 NULL,
        notes NVARCHAR(2000) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_kyc_sessions_agent FOREIGN KEY (agent_verified_by) REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT chk_kyc_kind CHECK (kind IN ('KYC', 'LIVENESS')),
        CONSTRAINT chk_kyc_status CHECK (status IN ('CREATED', 'PROCESSING', 'PASSED', 'FAILED', 'PENDING_REVIEW', 'EXPIRED')),
        CONSTRAINT chk_kyc_doc_type CHECK (document_type IN ('ID_CARD', 'PASSPORT', 'DRIVER_LICENCE'))
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_user_id ON kyc_sessions (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_sessions_status ON kyc_sessions (status)`);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_kyc_sessions_session_id ON kyc_sessions (session_id) WHERE session_id IS NOT NULL`);

    // 2. Recreate kyc_documents with proper structure matching entity AND current DB
    await queryRunner.query(`
      CREATE TABLE kyc_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        kyc_session_id BIGINT NULL,
        doc_key NVARCHAR(100) NOT NULL,
        file_content VARBINARY(MAX) NULL,
        file_path NTEXT NULL,
        mime_type NVARCHAR(100) NOT NULL,
        size_bytes BIGINT NOT NULL,
        capture_metadata NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_documents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_kyc_documents_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE NO ACTION
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_kyc_documents_user_id ON kyc_documents (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_documents_session_id ON kyc_documents (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_documents_doc_key ON kyc_documents (doc_key)`);

    // Add FK constraints from kyc_sessions to kyc_documents (circular but nullable)
    await queryRunner.query(`
      ALTER TABLE kyc_sessions 
      ADD CONSTRAINT fk_kyc_sessions_selfie FOREIGN KEY (selfie_doc_id) REFERENCES kyc_documents(id) ON DELETE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE kyc_sessions 
      ADD CONSTRAINT fk_kyc_sessions_id_front FOREIGN KEY (id_front_doc_id) REFERENCES kyc_documents(id) ON DELETE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE kyc_sessions 
      ADD CONSTRAINT fk_kyc_sessions_id_back FOREIGN KEY (id_back_doc_id) REFERENCES kyc_documents(id) ON DELETE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE kyc_sessions 
      ADD CONSTRAINT fk_kyc_sessions_id_hold FOREIGN KEY (id_hold_doc_id) REFERENCES kyc_documents(id) ON DELETE NO ACTION
    `);

    // 3. Recreate identities with unified structure
    await queryRunner.query(`
      CREATE TABLE identities (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        kyc_session_id BIGINT NULL,
        title NVARCHAR(20) NULL,
        first_name NVARCHAR(160) NULL,
        middle_name NVARCHAR(160) NULL,
        last_name NVARCHAR(160) NULL,
        date_of_birth DATE NULL,
        sex NVARCHAR(20) NULL,
        nationality NVARCHAR(100) NULL,
        place_of_birth NVARCHAR(200) NULL,
        country_of_birth NVARCHAR(100) NULL,
        residence_status NVARCHAR(50) NULL,
        id_type NVARCHAR(50) NULL,
        id_number NVARCHAR(64) NULL,
        passport_issue_date DATE NULL,
        passport_expiry_date DATE NULL,
        passport_issue_place NVARCHAR(200) NULL,
        passport_issue_country NVARCHAR(100) NULL,
        verification_source NVARCHAR(20) NULL,
        verified_at DATETIME2 NULL,
        verified_by_agent_id BIGINT NULL,
        confidence_score DECIMAL(5,2) NULL,
        extracted_data_json TEXT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_identities_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_identities_kyc_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE NO ACTION,
        CONSTRAINT fk_identities_agent FOREIGN KEY (verified_by_agent_id) REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT chk_identity_verification_source CHECK (verification_source IN ('AWS', 'AGENT')),
        CONSTRAINT chk_identity_id_type CHECK (id_type IN ('ID_CARD', 'PASSPORT', 'DRIVER_LICENCE', 'NATIONAL_ID'))
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_identities_user_id ON identities (user_id)`);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_identities_id_number ON identities (id_number) WHERE id_number IS NOT NULL`);
    await queryRunner.query(`CREATE INDEX idx_identities_kyc_session ON identities (kyc_session_id)`);

    // 4. Recreate kyc_reviews without redundant user_id
    await queryRunner.query(`
      CREATE TABLE kyc_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        reviewer_id BIGINT NULL,
        review_status NVARCHAR(40) NOT NULL DEFAULT 'PENDING',
        review_type NVARCHAR(100) NOT NULL,
        risk_level NVARCHAR(40) NULL,
        review_notes TEXT NULL,
        decision_reason TEXT NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_reviews_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE,
        CONSTRAINT fk_kyc_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT chk_review_status CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED', 'ESCALATED')),
        CONSTRAINT chk_risk_level CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'))
      )
    `);
    await queryRunner.query(`CREATE UNIQUE INDEX idx_kyc_reviews_session ON kyc_reviews (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_reviewer ON kyc_reviews (reviewer_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_status ON kyc_reviews (review_status)`);

    // 5. Recreate selfie_comparisons
    await queryRunner.query(`
      CREATE TABLE selfie_comparisons (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        compared_to NVARCHAR(40) NOT NULL,
        similarity DECIMAL(5,2) NOT NULL,
        threshold DECIMAL(5,2) NOT NULL,
        passed BIT NOT NULL,
        quality NVARCHAR(MAX) NULL,
        CONSTRAINT fk_selfie_comparisons_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_selfie_session_comp ON selfie_comparisons (kyc_session_id)`);

    // 6. Recreate document_ocr (linked to application_documents, not KYC)
    await queryRunner.query(`
      CREATE TABLE document_ocr (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_document_id BIGINT NOT NULL,
        textract_mode NVARCHAR(40) NOT NULL,
        page_count INT NULL,
        text NVARCHAR(MAX) NULL,
        kv_pairs NVARCHAR(MAX) NULL,
        features NVARCHAR(MAX) NULL,
        status NVARCHAR(40) NOT NULL DEFAULT 'PENDING',
        job_id NVARCHAR(200) NULL,
        queries NVARCHAR(MAX) NULL,
        query_results NVARCHAR(MAX) NULL,
        error_message NVARCHAR(MAX) NULL,
        processed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        retry_count INT NULL DEFAULT 0,
        last_error NVARCHAR(MAX) NULL,
        s3_bucket NVARCHAR(255) NULL,
        s3_key NVARCHAR(500) NULL,
        cleanup_completed BIT NULL DEFAULT 0,
        CONSTRAINT fk_document_ocr_app_doc FOREIGN KEY (application_document_id) REFERENCES application_documents(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX idx_dococr_doc ON document_ocr (application_document_id)`);
    await queryRunner.query(`CREATE INDEX idx_document_ocr_status ON document_ocr (status)`);

    // Add FK from liveness_verifications to kyc_sessions (now that kyc_sessions exists)
    await queryRunner.query(`
      ALTER TABLE liveness_verifications
      ADD CONSTRAINT fk_liveness_verifications_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
    `);

    console.log('✅ Recreated KYC core tables with normalized structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('⚠️  Reverting KYC core tables not supported - would lose data. Please restore from backup if needed.');
    // Not implementing down migration as this is a clean break migration
  }
}

