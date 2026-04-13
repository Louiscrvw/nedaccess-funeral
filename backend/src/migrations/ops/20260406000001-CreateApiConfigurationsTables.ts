import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateApiConfigurationsTables20260406000001 implements MigrationInterface {
  name = 'CreateApiConfigurationsTables20260406000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE api_configurations (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        service_key     NVARCHAR(100) NOT NULL,
        environment     NVARCHAR(20)  NOT NULL,
        config_key      NVARCHAR(100) NOT NULL,
        config_value    NVARCHAR(MAX) NOT NULL,
        is_secret       BIT           NOT NULL DEFAULT 1,
        description     NVARCHAR(255) NULL,
        updated_by      NVARCHAR(100) NOT NULL DEFAULT 'system',
        updated_at      DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT UQ_api_config UNIQUE (service_key, environment, config_key)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IX_api_configurations_service_env
        ON api_configurations(service_key, environment)
    `);

    await queryRunner.query(`
      CREATE TABLE api_configuration_audit (
        id              INT IDENTITY(1,1) PRIMARY KEY,
        service_key     NVARCHAR(100) NOT NULL,
        environment     NVARCHAR(20)  NOT NULL,
        config_key      NVARCHAR(100) NOT NULL,
        previous_value  NVARCHAR(MAX) NULL,
        new_value       NVARCHAR(MAX) NOT NULL,
        changed_by      NVARCHAR(100) NOT NULL,
        changed_at      DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
        change_reason   NVARCHAR(500) NULL
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IX_api_configuration_audit_service_env
        ON api_configuration_audit(service_key, environment, changed_at DESC)
    `);

    // Seed initial config keys for NEDBANK_FUNERAL / QA
    // Secret values are empty — must be set via the Admin UI (they'll be encrypted on save)
    const seeds = [
      { key: 'BASE_URL',           isSecret: 0, desc: 'API Gateway base URL (e.g. https://api-q.nedsecure.co.za/nedbank2/qa)', value: '' },
      { key: 'IBM_CLIENT_ID',      isSecret: 1, desc: 'IBM API Gateway client ID',                                              value: '' },
      { key: 'IBM_CLIENT_SECRET',   isSecret: 1, desc: 'IBM API Gateway client secret',                                          value: '' },
      { key: 'TENANT_CODE',        isSecret: 0, desc: 'Nedbank tenant code (e.g. NANNL)',                                       value: 'NANNL' },
      { key: 'CHANNEL_ID',         isSecret: 0, desc: 'Channel identifier (e.g. 10 = NedWebPortal)',                            value: '10' },
      { key: 'API_VERSION',        isSecret: 0, desc: 'API version parameter (e.g. 1)',                                         value: '1' },
      { key: 'ACCEPT_LANGUAGE',    isSecret: 0, desc: 'Accept-Language header value (e.g. en-NA)',                               value: 'en-NA' },
    ];

    for (const s of seeds) {
      await queryRunner.query(`
        INSERT INTO api_configurations (service_key, environment, config_key, config_value, is_secret, description, updated_by)
        VALUES ('NEDBANK_FUNERAL', 'QA', '${s.key}', '${s.value}', ${s.isSecret}, '${s.desc}', 'migration')
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS IX_api_configuration_audit_service_env ON api_configuration_audit`);
    await queryRunner.query(`DROP TABLE IF EXISTS api_configuration_audit`);
    await queryRunner.query(`DROP INDEX IF EXISTS IX_api_configurations_service_env ON api_configurations`);
    await queryRunner.query(`DROP TABLE IF EXISTS api_configurations`);
  }
}
