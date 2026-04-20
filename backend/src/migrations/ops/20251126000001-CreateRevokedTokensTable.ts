import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the revoked_tokens table for server-side JWT invalidation.
 * This enables proper token revocation on logout and forced session termination.
 */
export class CreateRevokedTokensTable20251126000001 implements MigrationInterface {
  name = 'CreateRevokedTokensTable20251126000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='revoked_tokens' AND xtype='U')
      CREATE TABLE revoked_tokens (
        id INT IDENTITY(1,1) PRIMARY KEY,
        token_jti NVARCHAR(255) NOT NULL,
        user_id NVARCHAR(255) NOT NULL,
        token_type NVARCHAR(20) NOT NULL DEFAULT 'access',
        revoked_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at DATETIME2 NOT NULL,
        revocation_reason NVARCHAR(100) NULL,
        revoked_by NVARCHAR(255) NULL,
        ip_address NVARCHAR(45) NULL,
        CONSTRAINT UQ_revoked_tokens_jti UNIQUE (token_jti)
      )
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='IX_revoked_tokens_jti')
      CREATE INDEX IX_revoked_tokens_jti ON revoked_tokens (token_jti)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='IX_revoked_tokens_expires_at')
      CREATE INDEX IX_revoked_tokens_expires_at ON revoked_tokens (expires_at)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name='IX_revoked_tokens_user_id')
      CREATE INDEX IX_revoked_tokens_user_id ON revoked_tokens (user_id)
    `);

    console.log('[MIGRATION] Created revoked_tokens table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS revoked_tokens`);
    console.log('[MIGRATION] Dropped revoked_tokens table');
  }
}

