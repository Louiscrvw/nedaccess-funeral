import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPasswordResetRequired20251124114740 implements MigrationInterface {
  name = 'AddPasswordResetRequired20251124114740';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add password_reset_required column (BIT, default 0)
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID(N'dbo.users') 
        AND name = 'password_reset_required'
      )
      BEGIN
        ALTER TABLE dbo.users ADD password_reset_required BIT NOT NULL DEFAULT 0;
      END
    `);

    // Add password_reset_at column (DATETIME2, nullable)
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID(N'dbo.users') 
        AND name = 'password_reset_at'
      )
      BEGIN
        ALTER TABLE dbo.users ADD password_reset_at DATETIME2 NULL;
      END
    `);

    // Add index on password_reset_required for performance
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.indexes 
        WHERE name = 'idx_users_password_reset_required' 
        AND object_id = OBJECT_ID(N'dbo.users')
      )
      BEGIN
        CREATE INDEX idx_users_password_reset_required 
        ON dbo.users(password_reset_required) 
        WHERE password_reset_required = 1;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop index
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.indexes 
        WHERE name = 'idx_users_password_reset_required' 
        AND object_id = OBJECT_ID(N'dbo.users')
      )
      BEGIN
        DROP INDEX idx_users_password_reset_required ON dbo.users;
      END
    `);

    // Drop columns
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID(N'dbo.users') 
        AND name = 'password_reset_at'
      )
      BEGIN
        ALTER TABLE dbo.users DROP COLUMN password_reset_at;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns 
        WHERE object_id = OBJECT_ID(N'dbo.users') 
        AND name = 'password_reset_required'
      )
      BEGIN
        ALTER TABLE dbo.users DROP COLUMN password_reset_required;
      END
    `);
  }
}

