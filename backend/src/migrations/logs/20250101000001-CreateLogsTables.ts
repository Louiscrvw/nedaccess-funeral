import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLogsTables20250101000001 implements MigrationInterface {
  name = 'CreateLogsTables20250101000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create audit_log table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='audit_log' AND xtype='U')
      CREATE TABLE audit_log (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        actor_id NVARCHAR(64) NOT NULL,
        action NVARCHAR(64) NOT NULL,
        resource_type NVARCHAR(64) NOT NULL,
        resource_id NVARCHAR(64) NOT NULL,
        application_id BIGINT NULL,
        ip NVARCHAR(64) NULL,
        meta NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_audit_app') CREATE INDEX idx_audit_app ON audit_log (application_id)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_audit_created') CREATE INDEX idx_audit_created ON audit_log (created_at)`);

    // 2. Create api_key_request_logs table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='api_key_request_logs' AND xtype='U')
      CREATE TABLE api_key_request_logs (
        id INT IDENTITY(1,1) PRIMARY KEY,
        timestamp DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        api_key_id INT NULL,
        api_key_prefix NVARCHAR(20) NULL,
        api_key_name NVARCHAR(100) NULL,
        method NVARCHAR(10) NOT NULL,
        endpoint NVARCHAR(500) NOT NULL,
        scope_used NVARCHAR(50) NULL,
        status_code INT NOT NULL,
        response_time_ms INT NOT NULL,
        response_size_bytes INT NULL,
        ip_address_hash NVARCHAR(45) NULL,
        ip_country NVARCHAR(10) NULL,
        user_agent NVARCHAR(200) NULL,
        application_id INT NULL,
        user_id NVARCHAR(50) NULL,
        is_error BIT NOT NULL,
        error_code NVARCHAR(100) NULL,
        error_message NVARCHAR(500) NULL,
        rate_limited BIT NOT NULL,
        requests_remaining INT NULL,
        environment NVARCHAR(20) NOT NULL,
        server_instance NVARCHAR(50) NULL
      )
    `);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_api_key_request_logs_api_key_timestamp') CREATE INDEX idx_api_key_request_logs_api_key_timestamp ON api_key_request_logs (api_key_id, timestamp)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_api_key_request_logs_timestamp') CREATE INDEX idx_api_key_request_logs_timestamp ON api_key_request_logs (timestamp)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_api_key_request_logs_endpoint') CREATE INDEX idx_api_key_request_logs_endpoint ON api_key_request_logs (endpoint)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_api_key_request_logs_status') CREATE INDEX idx_api_key_request_logs_status ON api_key_request_logs (status_code)`);

    console.log('✅ Created all logs tables for logs database');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS api_key_request_logs`);
    await queryRunner.query(`DROP TABLE IF EXISTS audit_log`);
  }
}

