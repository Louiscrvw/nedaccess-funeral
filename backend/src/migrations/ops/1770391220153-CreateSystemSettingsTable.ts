import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateSystemSettingsTable1770391220153 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Create system_settings table for application-level configuration and feature flags
        await queryRunner.query(`
            CREATE TABLE system_settings (
                id BIGINT IDENTITY(1,1) PRIMARY KEY,
                setting_key NVARCHAR(100) NOT NULL UNIQUE,
                setting_value NVARCHAR(MAX) NULL,
                value_type NVARCHAR(20) NOT NULL DEFAULT 'string',
                description NVARCHAR(500) NULL,
                is_sensitive BIT NOT NULL DEFAULT 0,
                category NVARCHAR(50) NULL,
                updated_by NVARCHAR(255) NULL,
                created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
                updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
            );
        `);

        // Create indexes
        await queryRunner.query(`
            CREATE UNIQUE INDEX idx_system_settings_key ON system_settings(setting_key);
        `);

        await queryRunner.query(`
            CREATE INDEX idx_system_settings_category ON system_settings(category);
        `);

        // Insert initial feature flag for user portal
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
                'enable_user_portal',
                'false',
                'boolean',
                'feature_flags',
                'Master toggle for entire user self-service portal (dashboard, products, KYC, applications, vault)',
                0
            );
        `);

        // Insert liveness feature flag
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
                'enable_liveness_verification',
                'false',
                'boolean',
                'feature_flags',
                'Enable AWS Rekognition Face Liveness verification in KYC flow',
                0
            );
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX idx_system_settings_category ON system_settings`);
        await queryRunner.query(`DROP INDEX idx_system_settings_key ON system_settings`);
        await queryRunner.query(`DROP TABLE system_settings`);
    }

}
