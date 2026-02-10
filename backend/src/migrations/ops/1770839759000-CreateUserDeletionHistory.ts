import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserDeletionHistory1770839759000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE user_deletion_history (
        id BIGINT PRIMARY KEY IDENTITY(1,1),
        deleted_user_id BIGINT NOT NULL,
        original_email NVARCHAR(255) NOT NULL,
        original_cell_phone NVARCHAR(50),
        deletion_reason NVARCHAR(MAX),
        deleted_by_user_id BIGINT,
        deleted_by_ip NVARCHAR(50),
        deleted_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        restored_at DATETIME2 NULL,
        restored_by_user_id BIGINT NULL,
        new_user_id BIGINT NULL,
        hard_deleted_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      );
      
      CREATE INDEX idx_user_deletion_history_original_email ON user_deletion_history(original_email);
      CREATE INDEX idx_user_deletion_history_deleted_at ON user_deletion_history(deleted_at);
      CREATE INDEX idx_user_deletion_history_hard_deleted_at ON user_deletion_history(hard_deleted_at);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS user_deletion_history;`);
  }
}
