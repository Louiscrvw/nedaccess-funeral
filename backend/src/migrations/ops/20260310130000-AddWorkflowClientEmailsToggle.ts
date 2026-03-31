import { MigrationInterface, QueryRunner } from "typeorm";

export class AddWorkflowClientEmailsToggle20260310130000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            INSERT INTO system_settings (
                setting_key,
                setting_value,
                value_type,
                category,
                description,
                is_sensitive
            )
            VALUES (
                'enable_workflow_client_emails',
                'true',
                'boolean',
                'notification_settings',
                'Send email notifications to clients when their application moves between workflow stages. Disable to suppress all client-facing workflow emails (e.g. during testing). Internal staff emails (credit team, ops) are not affected.',
                0
            )
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DELETE FROM system_settings WHERE setting_key = 'enable_workflow_client_emails'
        `);
    }

}
