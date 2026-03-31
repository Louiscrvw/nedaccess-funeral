import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeNotificationProviderEmailColumnsNullable20260309000001 implements MigrationInterface {
  name = 'MakeNotificationProviderEmailColumnsNullable20260309000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE notification_providers ALTER COLUMN from_email NVARCHAR(255) NULL
    `);

    await queryRunner.query(`
      ALTER TABLE notification_providers ALTER COLUMN from_name NVARCHAR(255) NULL
    `);

    console.log('✅ Made from_email and from_name nullable on notification_providers');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert to NOT NULL — only safe if all rows have values
    await queryRunner.query(`
      ALTER TABLE notification_providers ALTER COLUMN from_name NVARCHAR(255) NOT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE notification_providers ALTER COLUMN from_email NVARCHAR(255) NOT NULL
    `);

    console.log('✅ Reverted from_email and from_name to NOT NULL on notification_providers');
  }
}
