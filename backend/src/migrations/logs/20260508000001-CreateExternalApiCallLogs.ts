import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateExternalApiCallLogs20260508000001 implements MigrationInterface {
  name = 'CreateExternalApiCallLogs20260508000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='external_api_call_logs' AND xtype='U')
      CREATE TABLE external_api_call_logs (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),

        service_key NVARCHAR(64) NOT NULL,
        environment NVARCHAR(20) NOT NULL,

        operation NVARCHAR(100) NOT NULL,
        method NVARCHAR(10) NOT NULL,
        url NVARCHAR(1000) NOT NULL,

        correlation_id NVARCHAR(128) NULL,

        application_id BIGINT NULL,
        actor_user_id NVARCHAR(64) NULL,

        query_json NVARCHAR(MAX) NULL,
        request_headers_json NVARCHAR(MAX) NULL,
        request_body_json NVARCHAR(MAX) NULL,

        status_code INT NULL,
        duration_ms INT NULL,
        response_headers_json NVARCHAR(MAX) NULL,
        response_body_json NVARCHAR(MAX) NULL,

        error_json NVARCHAR(MAX) NULL
      )
    `);

    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_ext_api_logs_created') CREATE INDEX idx_ext_api_logs_created ON external_api_call_logs (created_at)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_ext_api_logs_service_env_created') CREATE INDEX idx_ext_api_logs_service_env_created ON external_api_call_logs (service_key, environment, created_at)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_ext_api_logs_operation_created') CREATE INDEX idx_ext_api_logs_operation_created ON external_api_call_logs (operation, created_at)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_ext_api_logs_app_created') CREATE INDEX idx_ext_api_logs_app_created ON external_api_call_logs (application_id, created_at)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS external_api_call_logs`);
  }
}

