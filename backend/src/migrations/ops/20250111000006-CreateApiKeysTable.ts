import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateApiKeysTable20250111000006 implements MigrationInterface {
  name = 'CreateApiKeysTable20250111000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Creating api_keys table...');
    
    await queryRunner.query(`
      CREATE TABLE api_keys (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(255) NOT NULL,
        key_hash NVARCHAR(255) NOT NULL UNIQUE,
        key_prefix NVARCHAR(20) NOT NULL,
        scopes NVARCHAR(MAX) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        last_used_at DATETIME2 NULL,
        expires_at DATETIME2 NULL,
        created_by NVARCHAR(64) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        revoked_at DATETIME2 NULL,
        revoked_by NVARCHAR(64) NULL,
        revoked_reason NVARCHAR(MAX) NULL
      )
    `);
    
    await queryRunner.query(`CREATE INDEX idx_api_keys_key_hash ON api_keys (key_hash)`);
    await queryRunner.query(`CREATE INDEX idx_api_keys_is_active ON api_keys (is_active)`);
    await queryRunner.query(`CREATE INDEX idx_api_keys_created_by ON api_keys (created_by)`);
    
    console.log('✅ api_keys table created successfully');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Dropping api_keys table...');
    await queryRunner.query(`DROP INDEX idx_api_keys_created_by ON api_keys`);
    await queryRunner.query(`DROP INDEX idx_api_keys_is_active ON api_keys`);
    await queryRunner.query(`DROP INDEX idx_api_keys_key_hash ON api_keys`);
    await queryRunner.query(`DROP TABLE api_keys`);
    console.log('✅ api_keys table dropped');
  }
}

