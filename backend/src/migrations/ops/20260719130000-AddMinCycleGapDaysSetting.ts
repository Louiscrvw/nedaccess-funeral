import { MigrationInterface, QueryRunner } from "typeorm";

export class AddMinCycleGapDaysSetting20260719130000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_min_cycle_gap_days')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES (
                    'income_verification_min_cycle_gap_days',
                    '20',
                    'number',
                    'income_verification',
                    'Minimum days after a detected salary cycle before searching for the next one — prevents personal transfers shortly after salary from being counted as separate pay cycles',
                    0
                )
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DELETE FROM system_settings WHERE setting_key = 'income_verification_min_cycle_gap_days'
        `);
    }

}
