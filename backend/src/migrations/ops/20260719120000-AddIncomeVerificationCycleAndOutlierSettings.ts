import { MigrationInterface, QueryRunner } from "typeorm";

export class AddIncomeVerificationCycleAndOutlierSettings20260719120000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Pay-cycle detection thresholds
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_normal_gap_max_days')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_normal_gap_max_days',
                    '32',
                    'number',
                    'income_verification',
                    'Maximum gap in days between consecutive salary credits that is treated as normal month-to-month variance (no flag emitted)',
                    0
                )
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_missed_income_gap_days')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_missed_income_gap_days',
                    '45',
                    'number',
                    'income_verification',
                    'Gap in days above which an INFO flag is raised indicating a possible missed income period between two consecutive salary credits',
                    0
                )
            END
        `);

        // Outlier exclusion thresholds (salaried applicants only)
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_soft_outlier_percent')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_soft_outlier_percent',
                    '10',
                    'number',
                    'income_verification',
                    'Monthly credits more than this % above the median receive a 0.5x soft weight in the income average (salaried applicants only)',
                    0
                )
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_hard_exclude_percent')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_hard_exclude_percent',
                    '100',
                    'number',
                    'income_verification',
                    'Monthly credits more than this % above the median are fully excluded from the income average as a likely bonus/one-off (salaried applicants only, subject to minimum months floor)',
                    0
                )
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_min_months_after_exclusion')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_min_months_after_exclusion',
                    '2',
                    'number',
                    'income_verification',
                    'Minimum number of months that must remain after hard-excluding a bonus outlier month — exclusion is skipped if this floor would not be met',
                    0
                )
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DELETE FROM system_settings WHERE setting_key IN (
                'income_verification_normal_gap_max_days',
                'income_verification_missed_income_gap_days',
                'income_verification_soft_outlier_percent',
                'income_verification_hard_exclude_percent',
                'income_verification_min_months_after_exclusion'
            )
        `);
    }

}
