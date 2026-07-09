import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateApiKeyRequestLogs20250111000001 implements MigrationInterface {
  name = 'CreateApiKeyRequestLogs20250111000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('📊 Creating api_key_request_logs table...');

    await queryRunner.query(`
      CREATE TABLE api_key_request_logs (
        id INT IDENTITY(1,1) PRIMARY KEY,
        timestamp DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        
        -- API Key Identification (NO PII)
        api_key_id INT NULL,
        api_key_prefix NVARCHAR(20) NULL,
        api_key_name NVARCHAR(100) NULL,
        
        -- Request Details (NO PII)
        method NVARCHAR(10) NOT NULL,
        endpoint NVARCHAR(500) NOT NULL,
        scope_used NVARCHAR(50) NULL,
        
        -- Response Details
        status_code INT NOT NULL,
        response_time_ms INT NOT NULL,
        response_size_bytes INT NULL,
        
        -- Network Info (NO PII - anonymized)
        ip_address_hash NVARCHAR(45) NULL,
        ip_country NVARCHAR(10) NULL,
        user_agent NVARCHAR(200) NULL,
        
        -- Request Context (NO PII - only IDs)
        application_id INT NULL,
        user_id NVARCHAR(50) NULL,
        
        -- Error Details
        is_error BIT NOT NULL DEFAULT 0,
        error_code NVARCHAR(100) NULL,
        error_message NVARCHAR(500) NULL,
        
        -- Rate Limiting
        rate_limited BIT NOT NULL DEFAULT 0,
        requests_remaining INT NULL,
        
        -- Metadata
        environment NVARCHAR(20) NOT NULL,
        server_instance NVARCHAR(50) NULL
      )
    `);

    // Create indexes for common queries
    await queryRunner.query(`
      CREATE INDEX idx_api_key_request_logs_api_key_id_timestamp 
      ON api_key_request_logs (api_key_id, timestamp)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_api_key_request_logs_timestamp 
      ON api_key_request_logs (timestamp)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_api_key_request_logs_endpoint 
      ON api_key_request_logs (endpoint)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_api_key_request_logs_status_code 
      ON api_key_request_logs (status_code)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_api_key_request_logs_is_error 
      ON api_key_request_logs (is_error)
      WHERE is_error = 1
    `);

    console.log('✅ api_key_request_logs table created successfully');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Dropping api_key_request_logs table...');

    await queryRunner.query(`DROP INDEX IF EXISTS idx_api_key_request_logs_is_error ON api_key_request_logs`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_api_key_request_logs_status_code ON api_key_request_logs`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_api_key_request_logs_endpoint ON api_key_request_logs`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_api_key_request_logs_timestamp ON api_key_request_logs`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_api_key_request_logs_api_key_id_timestamp ON api_key_request_logs`);
    await queryRunner.query(`DROP TABLE api_key_request_logs`);

    console.log('✅ api_key_request_logs table dropped');
  }
}

