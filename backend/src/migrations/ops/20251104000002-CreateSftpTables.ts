import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSftpTables20251104000002 implements MigrationInterface {
  name = 'CreateSftpTables20251104000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('📤 Creating SFTP configuration and export tracking tables...');

    // Create sftp_configurations table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='sftp_configurations' AND xtype='U')
      CREATE TABLE sftp_configurations (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(100) NOT NULL,
        product_key NVARCHAR(100) NULL,
        host NVARCHAR(255) NOT NULL,
        port INT NOT NULL DEFAULT 22,
        username NVARCHAR(100) NOT NULL,
        password NVARCHAR(255) NULL,
        private_key NVARCHAR(MAX) NULL,
        root_path NVARCHAR(500) NOT NULL DEFAULT '/',
        enabled BIT NOT NULL DEFAULT 1,
        use_password_auth BIT NOT NULL DEFAULT 1,
        retry_interval_minutes INT NOT NULL DEFAULT 10,
        max_retry_attempts INT NOT NULL DEFAULT 6,
        failure_notification_email NVARCHAR(255) NULL,
        ip_whitelist NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_sftp_config_name UNIQUE (name)
      )
    `);

    console.log('   ✓ Created sftp_configurations table');

    // Create sftp_exports table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='sftp_exports' AND xtype='U')
      CREATE TABLE sftp_exports (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        product_key NVARCHAR(100) NOT NULL,
        sftp_config_id BIGINT NULL,
        status NVARCHAR(50) NOT NULL DEFAULT 'PENDING',
        csv_filename NVARCHAR(255) NOT NULL,
        zip_filename NVARCHAR(255) NOT NULL,
        remote_csv_path NVARCHAR(500) NULL,
        remote_zip_path NVARCHAR(500) NULL,
        file_size_bytes BIGINT NULL,
        attempt_count INT NOT NULL DEFAULT 0,
        max_attempts INT NOT NULL DEFAULT 6,
        last_attempt_at DATETIME2 NULL,
        next_retry_at DATETIME2 NULL,
        error_message NVARCHAR(MAX) NULL,
        exported_at DATETIME2 NULL,
        notification_sent BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_sftp_exports_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
        CONSTRAINT fk_sftp_exports_config FOREIGN KEY (sftp_config_id) REFERENCES sftp_configurations(id)
      )
    `);

    console.log('   ✓ Created sftp_exports table');

    // Create indexes
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_status' AND object_id = OBJECT_ID('sftp_exports'))
      CREATE INDEX idx_sftp_exports_status ON sftp_exports(status)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_next_retry' AND object_id = OBJECT_ID('sftp_exports'))
      CREATE INDEX idx_sftp_exports_next_retry ON sftp_exports(next_retry_at) WHERE next_retry_at IS NOT NULL
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_application' AND object_id = OBJECT_ID('sftp_exports'))
      CREATE INDEX idx_sftp_exports_application ON sftp_exports(application_id)
    `);

    console.log('   ✓ Created indexes');
    console.log('✅ SFTP tables created successfully');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('⚠️  Rolling back SFTP tables...');

    // Drop indexes
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_application' AND object_id = OBJECT_ID('sftp_exports'))
      DROP INDEX idx_sftp_exports_application ON sftp_exports
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_next_retry' AND object_id = OBJECT_ID('sftp_exports'))
      DROP INDEX idx_sftp_exports_next_retry ON sftp_exports
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name='idx_sftp_exports_status' AND object_id = OBJECT_ID('sftp_exports'))
      DROP INDEX idx_sftp_exports_status ON sftp_exports
    `);

    // Drop tables
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sysobjects WHERE name='sftp_exports' AND xtype='U')
      DROP TABLE sftp_exports
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sysobjects WHERE name='sftp_configurations' AND xtype='U')
      DROP TABLE sftp_configurations
    `);

    console.log('✅ SFTP tables dropped');
  }
}

