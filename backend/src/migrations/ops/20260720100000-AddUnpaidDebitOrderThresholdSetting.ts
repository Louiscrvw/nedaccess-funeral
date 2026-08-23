import { MigrationInterface, QueryRunner } from "typeorm";

export class AddUnpaidDebitOrderThresholdSetting20260720100000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_unpaid_debit_order_threshold')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_unpaid_debit_order_threshold',
                    '3',
                    'number',
                    'income_verification',
                    'Minimum count of unpaid/dishonored debit orders (>=) that flags the verification and sends the application to PENDING_CORRECTION',
                    0
                )
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DELETE FROM system_settings WHERE setting_key = 'income_verification_unpaid_debit_order_threshold'
        `);
    }

}
