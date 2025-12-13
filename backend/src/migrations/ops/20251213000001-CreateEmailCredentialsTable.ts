import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmailCredentialsTable20251213000001 implements MigrationInterface {
  name = 'CreateEmailCredentialsTable20251213000001'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create email_credentials table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='email_credentials' AND xtype='U')
      CREATE TABLE email_credentials (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(255) NOT NULL,
        api_key NVARCHAR(512) NOT NULL,
        from_email NVARCHAR(255) NOT NULL,
        from_name NVARCHAR(255) NOT NULL,
        provider NVARCHAR(50) NOT NULL DEFAULT 'sendgrid',
        is_active BIT NOT NULL DEFAULT 0,
        validated_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_email_credentials_name UNIQUE (name)
      )
    `);

    // Create indexes
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_email_credentials_active')
      CREATE INDEX idx_email_credentials_active ON email_credentials (is_active)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_email_credentials_provider')
      CREATE INDEX idx_email_credentials_provider ON email_credentials (provider, is_active)
    `);

    console.log('✅ Created email_credentials table with indexes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop indexes
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_email_credentials_provider')
      DROP INDEX idx_email_credentials_provider ON email_credentials
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_email_credentials_active')
      DROP INDEX idx_email_credentials_active ON email_credentials
    `);

    // Drop table
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sysobjects WHERE name='email_credentials' AND xtype='U')
      DROP TABLE email_credentials
    `);

    console.log('✅ Dropped email_credentials table');
  }
}

