import { MigrationInterface, QueryRunner } from "typeorm";

export class AddAwsServiceFlags20260209113446 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Add ocr_enabled feature flag
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'ocr_enabled')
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
                    'ocr_enabled',
                    'true',
                    'boolean',
                    'feature_flags',
                    'Enable AWS Textract OCR processing for document analysis (bank statements, payslips, etc.). When disabled, documents require manual review.',
                    0
                );
            END
        `);

        // Add kyc_automated_enabled feature flag
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'kyc_automated_enabled')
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
                    'kyc_automated_enabled',
                    'true',
                    'boolean',
                    'feature_flags',
                    'Enable automated KYC verification using AWS Rekognition. When disabled, KYC sessions are routed to manual review.',
                    0
                );
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'ocr_enabled'`);
        await queryRunner.query(`DELETE FROM system_settings WHERE setting_key = 'kyc_automated_enabled'`);
    }

}
