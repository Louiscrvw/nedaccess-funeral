import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCoreDataTables20250101000001 implements MigrationInterface {
  name = 'CreateCoreDataTables20250101000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create application_answers table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='application_answers' AND xtype='U')
      CREATE TABLE application_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        field_key NVARCHAR(120) NOT NULL,
        field_value NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_application_answers_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_answer_app') CREATE INDEX idx_answer_app ON application_answers (application_id)`);

    // 2. Create application_section_answers table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='application_section_answers' AND xtype='U')
      CREATE TABLE application_section_answers (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        section_key NVARCHAR(120) NOT NULL,
        section_data NVARCHAR(MAX) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_application_section_answers_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_section_app') CREATE INDEX idx_section_app ON application_section_answers (application_id)`);

    // 3. Create application_documents table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='application_documents' AND xtype='U')
      CREATE TABLE application_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_type NVARCHAR(50) NOT NULL,
        file_name NVARCHAR(255) NOT NULL,
        file_path NVARCHAR(500) NULL,
        file_size BIGINT NOT NULL,
        mime_type NVARCHAR(100) NOT NULL,
        upload_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_application_documents_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_doc_app') CREATE INDEX idx_doc_app ON application_documents (application_id)`);

    // 4. Create kyc_documents table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='kyc_documents' AND xtype='U')
      CREATE TABLE kyc_documents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        document_type NVARCHAR(50) NOT NULL,
        file_name NVARCHAR(255) NOT NULL,
        file_path NVARCHAR(500) NULL,
        file_size BIGINT NOT NULL,
        mime_type NVARCHAR(100) NOT NULL,
        upload_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        verification_status NVARCHAR(20) NULL,
        confidence_score DECIMAL(5,2) NULL,
        extracted_data NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_documents_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_doc_session') CREATE INDEX idx_kyc_doc_session ON kyc_documents (kyc_session_id)`);

    // 5. Create identities table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='identities' AND xtype='U')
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
        sex NVARCHAR(10) NULL,
        nationality NVARCHAR(100) NULL,
        id_number NVARCHAR(64) NULL,
        document_type NVARCHAR(50) NULL,
        extracted_data_json NVARCHAR(MAX) NULL,
        
        -- Legacy columns (for AWS Textract/Rekognition)
        surname NVARCHAR(160) NULL,
        first_names NVARCHAR(160) NULL,
        id_type NVARCHAR(32) NULL,
        dob DATE NULL,
        country NVARCHAR(64) NULL,
        gender NVARCHAR(32) NULL,
        confidence NVARCHAR(MAX) NULL,
        raw_json NVARCHAR(MAX) NULL,
        
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_identities_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_identity_user') CREATE INDEX idx_identity_user ON identities (user_id)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_identity_session') CREATE INDEX idx_identity_session ON identities (kyc_session_id)`);

    // 6. Create document_ocr table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='document_ocr' AND xtype='U')
      CREATE TABLE document_ocr (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_document_id BIGINT NOT NULL,
        textract_mode NVARCHAR(20) NOT NULL CHECK (textract_mode IN ('DETECT_TEXT','ANALYZE_DOCUMENT')),
        page_count INT NULL,
        text NVARCHAR(MAX) NULL,
        kv_pairs NVARCHAR(MAX) NULL,
        features NVARCHAR(MAX) NULL,
        CONSTRAINT fk_document_ocr_doc FOREIGN KEY (application_document_id) REFERENCES application_documents(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_dococr_doc') CREATE INDEX idx_dococr_doc ON document_ocr (application_document_id)`);

    // 7. Create dropdown_values table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='dropdown_values' AND xtype='U')
      CREATE TABLE dropdown_values (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        category NVARCHAR(120) NOT NULL,
        value NVARCHAR(120) NOT NULL,
        label NVARCHAR(160) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        sort_order INT NOT NULL DEFAULT 0,
        CONSTRAINT uq_dropdown_category_value UNIQUE (category, value)
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_dropdown_values_cat') CREATE INDEX idx_dropdown_values_cat ON dropdown_values (category, sort_order)`);

    // 8. Create selfie_comparisons table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='selfie_comparisons' AND xtype='U')
      CREATE TABLE selfie_comparisons (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        compared_to NVARCHAR(20) NOT NULL CHECK (compared_to IN ('id_front','id_back','id_hold')),
        similarity DECIMAL(5,2) NOT NULL,
        threshold DECIMAL(5,2) NOT NULL,
        passed BIT NOT NULL,
        quality NVARCHAR(MAX) NULL,
        CONSTRAINT fk_selfie_comparisons_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_selfie_session_comp') CREATE INDEX idx_selfie_session_comp ON selfie_comparisons (kyc_session_id)`);

    // 9. Create notifications table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='notifications' AND xtype='U')
      CREATE TABLE notifications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(64) NOT NULL,
        type NVARCHAR(50) NOT NULL,
        title NVARCHAR(255) NOT NULL,
        message NVARCHAR(MAX) NOT NULL,
        priority NVARCHAR(20) NOT NULL DEFAULT 'NORMAL',
        status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        scheduled_at DATETIME2 NULL,
        sent_at DATETIME2 NULL,
        read_at DATETIME2 NULL,
        metadata NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_notification_user') CREATE INDEX idx_notification_user ON notifications (user_id)`);

    // 10. Create notification_deliveries table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='notification_deliveries' AND xtype='U')
      CREATE TABLE notification_deliveries (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        notification_id BIGINT NOT NULL,
        delivery_method NVARCHAR(50) NOT NULL,
        delivery_address NVARCHAR(255) NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        attempts INT NOT NULL DEFAULT 0,
        max_attempts INT NOT NULL DEFAULT 3,
        last_attempt_at DATETIME2 NULL,
        delivered_at DATETIME2 NULL,
        error_message NVARCHAR(MAX) NULL,
        external_id NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_notification_deliveries_notification FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_delivery_notification') CREATE INDEX idx_delivery_notification ON notification_deliveries (notification_id)`);

    // 11. Create common_passwords table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='common_passwords' AND xtype='U')
      CREATE TABLE common_passwords (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        password_text NVARCHAR(255) NOT NULL,
        password_length INT NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'IX_common_passwords_password_text') CREATE INDEX IX_common_passwords_password_text ON common_passwords (password_text)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_common_passwords_length') CREATE INDEX idx_common_passwords_length ON common_passwords (password_length)`);

    // 12. Create aws_credentials table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='aws_credentials' AND xtype='U')
      CREATE TABLE aws_credentials (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        access_key_id NVARCHAR(255) NOT NULL,
        secret_access_key NVARCHAR(255) NOT NULL,
        region NVARCHAR(50) NOT NULL,
        service NVARCHAR(100) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        rotated_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    console.log('✅ Created all core data tables for ops database');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop tables in reverse dependency order
    await queryRunner.query(`DROP TABLE IF EXISTS notification_deliveries`);
    await queryRunner.query(`DROP TABLE IF EXISTS notifications`);
    await queryRunner.query(`DROP TABLE IF EXISTS document_ocr`);
    await queryRunner.query(`DROP TABLE IF EXISTS selfie_comparisons`);
    await queryRunner.query(`DROP TABLE IF EXISTS identities`);
    await queryRunner.query(`DROP TABLE IF EXISTS kyc_documents`);
    await queryRunner.query(`DROP TABLE IF EXISTS application_documents`);
    await queryRunner.query(`DROP TABLE IF EXISTS application_section_answers`);
    await queryRunner.query(`DROP TABLE IF EXISTS application_answers`);
    await queryRunner.query(`DROP TABLE IF EXISTS dropdown_values`);
    await queryRunner.query(`DROP TABLE IF EXISTS common_passwords`);
    await queryRunner.query(`DROP TABLE IF EXISTS aws_credentials`);
  }
}

