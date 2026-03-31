import { MigrationInterface, QueryRunner } from "typeorm";

export class AddLoanCreditBypassThreshold20260310120000 implements MigrationInterface {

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
                'loan_credit_bypass_threshold',
                '0',
                'number',
                'application_settings',
                'Maximum loan amount (N$) below which credit review is bypassed and the application goes directly to offer using the admin decision details. Set to 0 to require credit review for all personal loan applications.',
                0
            )
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DELETE FROM system_settings WHERE setting_key = 'loan_credit_bypass_threshold'
        `);
    }

}
