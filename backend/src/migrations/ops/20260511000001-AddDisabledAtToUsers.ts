import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDisabledAtToUsers20260511000001 implements MigrationInterface {
  name = 'AddDisabledAtToUsers20260511000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('users') AND name = 'disabled_at'
      )
      ALTER TABLE users ADD disabled_at DATETIME2 NULL
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_users_disabled_at')
      CREATE INDEX idx_users_disabled_at ON users (disabled_at)
    `);

    console.log('✅ Added disabled_at column to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_disabled_at ON users`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS disabled_at`);
    console.log('✅ Removed disabled_at column from users table');
  }
}
