import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTempPasswordFields20251106000001 implements MigrationInterface {
  name = 'AddTempPasswordFields20251106000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add requires_password_change column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('users') AND name = 'requires_password_change'
      )
      ALTER TABLE users ADD requires_password_change BIT NOT NULL DEFAULT 0
    `);

    // Add created_by_admin_id column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID('users') AND name = 'created_by_admin_id'
      )
      ALTER TABLE users ADD created_by_admin_id BIGINT NULL
    `);

    // Add foreign key constraint
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'FK_users_created_by_admin'
      )
      ALTER TABLE users 
      ADD CONSTRAINT FK_users_created_by_admin 
      FOREIGN KEY (created_by_admin_id) REFERENCES users(id)
    `);

    // Create index for efficient lookups
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_users_created_by_admin')
      CREATE INDEX idx_users_created_by_admin ON users(created_by_admin_id)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop foreign key constraint
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_users_created_by_admin')
      ALTER TABLE users DROP CONSTRAINT FK_users_created_by_admin
    `);

    // Drop index
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_users_created_by_admin')
      DROP INDEX idx_users_created_by_admin ON users
    `);

    // Drop columns
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'created_by_admin_id')
      ALTER TABLE users DROP COLUMN created_by_admin_id
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('users') AND name = 'requires_password_change')
      ALTER TABLE users DROP COLUMN requires_password_change
    `);
  }
}

