import { MigrationInterface, QueryRunner } from 'typeorm';

export class RenameEmailCredentialsToNotificationProviders1741500000000 implements MigrationInterface {
  name = 'RenameEmailCredentialsToNotificationProviders1741500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if the table already exists with the new name (idempotent)
    const newTableExists = await queryRunner.query(`
      SELECT COUNT(*) AS cnt FROM sys.tables WHERE name = 'notification_providers'
    `);
    if (newTableExists[0]?.cnt > 0) {
      // Already migrated — just ensure the base_url column exists
      const colExists = await queryRunner.query(`
        SELECT COUNT(*) AS cnt FROM sys.columns
        WHERE object_id = OBJECT_ID('notification_providers') AND name = 'base_url'
      `);
      if (colExists[0]?.cnt === 0) {
        await queryRunner.query(`
          ALTER TABLE notification_providers ADD base_url NVARCHAR(500) NULL
        `);
      }
      return;
    }

    // Check the old table exists
    const oldTableExists = await queryRunner.query(`
      SELECT COUNT(*) AS cnt FROM sys.tables WHERE name = 'email_credentials'
    `);
    if (oldTableExists[0]?.cnt > 0) {
      // Rename table
      await queryRunner.query(`EXEC sp_rename 'email_credentials', 'notification_providers'`);
    } else {
      // Neither table exists — create fresh
      await queryRunner.query(`
        CREATE TABLE notification_providers (
          id          INT           IDENTITY(1,1) PRIMARY KEY,
          name        NVARCHAR(100) NOT NULL,
          api_key     NVARCHAR(1000) NOT NULL,
          from_email  NVARCHAR(255) NULL,
          from_name   NVARCHAR(255) NULL,
          provider    NVARCHAR(50)  NOT NULL DEFAULT 'sendgrid',
          is_active   BIT           NOT NULL DEFAULT 0,
          validated_at DATETIME2    NULL,
          created_at  DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
          updated_at  DATETIME2     NOT NULL DEFAULT GETUTCDATE()
        )
      `);
    }

    // Add base_url column
    await queryRunner.query(`
      ALTER TABLE notification_providers ADD base_url NVARCHAR(500) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the column first, then rename back
    const colExists = await queryRunner.query(`
      SELECT COUNT(*) AS cnt FROM sys.columns
      WHERE object_id = OBJECT_ID('notification_providers') AND name = 'base_url'
    `);
    if (colExists[0]?.cnt > 0) {
      await queryRunner.query(`ALTER TABLE notification_providers DROP COLUMN base_url`);
    }

    const newTableExists = await queryRunner.query(`
      SELECT COUNT(*) AS cnt FROM sys.tables WHERE name = 'notification_providers'
    `);
    if (newTableExists[0]?.cnt > 0) {
      await queryRunner.query(`EXEC sp_rename 'notification_providers', 'email_credentials'`);
    }
  }
}
