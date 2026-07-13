import { MigrationInterface, QueryRunner } from "typeorm";

export class AddCreditCheckEnabledFlag20260710080000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Add credit_check_enabled feature flag - lets ops pause/resume the
        // credit-check worker from Admin > System Settings without a deploy,
        // mirroring ocr_enabled/kyc_automated_enabled.
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'credit_check_enabled')
            BEGIN
                INSERT INTO system_settings (
                    setting_key,
                    setting_value,
                    value_type,
                    category,
                    description,
                    is_sensitive
                )
                VALUES (
                    'credit_check_enabled',
                    'true',
                    'boolean',
                    'feature_flags',
                    'Enable automated credit bureau checks (Creditinfo) on application submission. When disabled, new submissions skip credit checks entirely; already-queued jobs are left pending without calling the bureau.',
                    0
                );
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'credit_check_enabled'`);
    }

}
