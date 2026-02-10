import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserRestorationTokens1770839760000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE user_restoration_tokens (
        id BIGINT PRIMARY KEY IDENTITY(1,1),
        user_id BIGINT NOT NULL,
        token NVARCHAR(255) NOT NULL UNIQUE,
        expires_at DATETIME2 NOT NULL,
        used_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      );
      
      CREATE INDEX idx_user_restoration_tokens_token ON user_restoration_tokens(token);
      CREATE INDEX idx_user_restoration_tokens_user_id ON user_restoration_tokens(user_id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS user_restoration_tokens;`);
  }
}
