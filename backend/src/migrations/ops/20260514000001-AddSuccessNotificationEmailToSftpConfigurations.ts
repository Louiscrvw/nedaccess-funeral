import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSuccessNotificationEmailToSftpConfigurations20260514000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sftp_configurations
      ADD success_notification_email NVARCHAR(255) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sftp_configurations
      DROP COLUMN success_notification_email
    `);
  }
}
