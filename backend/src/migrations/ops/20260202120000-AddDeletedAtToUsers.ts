import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDeletedAtToUsers20260202120000 implements MigrationInterface {
  name = 'AddDeletedAtToUsers20260202120000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add deleted_at column to users table
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('users') AND name = 'deleted_at'
      )
      ALTER TABLE users ADD deleted_at DATETIME2 NULL
    `);
    
    // Create index for efficient queries
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_users_deleted_at')
      CREATE INDEX idx_users_deleted_at ON users (deleted_at)
    `);

    console.log('✅ Added deleted_at column to users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_users_deleted_at ON users`);
    await queryRunner.query(`ALTER TABLE users DROP COLUMN IF EXISTS deleted_at`);
    console.log('✅ Removed deleted_at column from users table');
  }
}
