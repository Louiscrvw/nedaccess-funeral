import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMobileHandoffTokens20260304000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'mobile_handoff_tokens'`
    );
    if (existing.length > 0) return;

    await queryRunner.query(`
      CREATE TABLE mobile_handoff_tokens (
        id               BIGINT IDENTITY(1,1) PRIMARY KEY,
        token            NVARCHAR(64)  NOT NULL,
        pin              NVARCHAR(4)   NOT NULL,
        pin_attempts     INT           NOT NULL DEFAULT 0,
        user_id          BIGINT        NOT NULL,
        kyc_session_id   BIGINT        NOT NULL,
        status           NVARCHAR(20)  NOT NULL DEFAULT 'PENDING',
        expires_at       DATETIME2     NOT NULL,
        authenticated_at DATETIME2     NULL,
        completed_at     DATETIME2     NULL,
        created_at       DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_mobile_handoff_token UNIQUE (token)
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IX_mobile_handoff_tokens_user_id ON mobile_handoff_tokens (user_id)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS mobile_handoff_tokens`);
  }
}
