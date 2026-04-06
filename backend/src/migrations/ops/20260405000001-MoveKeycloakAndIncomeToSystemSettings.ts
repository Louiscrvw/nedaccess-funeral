import { MigrationInterface, QueryRunner } from "typeorm";

export class MoveKeycloakAndIncomeToSystemSettings20260405000001 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Keycloak / PayToday settings
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'keycloak_base_url')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('keycloak_base_url', '', 'string', 'keycloak', 'Keycloak/PayToday base URL for OIDC token exchange', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'keycloak_realm')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('keycloak_realm', '', 'string', 'keycloak', 'Keycloak realm name', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'keycloak_frontend_client_id')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('keycloak_frontend_client_id', '', 'string', 'keycloak', 'OIDC client ID for PayToday login', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'keycloak_frontend_client_secret')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('keycloak_frontend_client_secret', '', 'string', 'keycloak', 'OIDC client secret for PayToday login (stored encrypted)', 1)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'paytoday_forgot_password_url')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('paytoday_forgot_password_url', '', 'string', 'keycloak', 'URL for PayToday forgot password flow, exposed to frontend', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'paytoday_business_api_url')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('paytoday_business_api_url', '', 'string', 'keycloak', 'PayToday business API base URL (reserved for future use)', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'paytoday_vi')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('paytoday_vi', '', 'string', 'keycloak', 'PayToday verification identifier (reserved for future use)', 0)
            END
        `);

        // Income verification settings
        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_enabled')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('income_verification_enabled', 'true', 'boolean', 'income_verification', 'Enable automatic income verification from bank statement OCR results', 0)
            END
        `);

        await queryRunner.query(`
            IF NOT EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'income_verification_tolerance_percent')
            BEGIN
                INSERT INTO system_settings (setting_key, setting_value, value_type, category, description, is_sensitive)
                VALUES ('income_verification_tolerance_percent', '20', 'number', 'income_verification', 'Maximum allowed variance (%) between declared and extracted income before flagging', 0)
            END
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DELETE FROM system_settings WHERE setting_key IN (
            'keycloak_base_url', 'keycloak_realm', 'keycloak_frontend_client_id',
            'keycloak_frontend_client_secret', 'paytoday_forgot_password_url',
            'paytoday_business_api_url', 'paytoday_vi',
            'income_verification_enabled', 'income_verification_tolerance_percent'
        )`);
    }

}
