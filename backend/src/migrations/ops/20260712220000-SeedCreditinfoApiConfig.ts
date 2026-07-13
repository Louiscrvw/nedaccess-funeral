import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Seeds blank api_configurations rows for service_key = 'CREDITINFO' in both
 * QA and PRODUCTION environments so they appear in the Admin > Credit Bureau
 * Testing > Configuration tab immediately. Secret values are empty — they must
 * be set through the Admin UI (encrypted on first save via SECRETS_ENC_KEY).
 */
export class SeedCreditinfoApiConfig20260712220000 implements MigrationInterface {
  name = 'SeedCreditinfoApiConfig20260712220000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const seeds = [
      { key: 'AUTH_HOST',     isSecret: 0, desc: 'Creditinfo auth host (e.g. https://auth-stage.creditinfo.com.na)',  value: '' },
      { key: 'DATA_HOST',     isSecret: 0, desc: 'Creditinfo data host (e.g. https://json-stage.creditinfo.com.na)', value: '' },
      { key: 'CLIENT_ID',     isSecret: 1, desc: 'Creditinfo OAuth client_id',                                        value: '' },
      { key: 'CLIENT_SECRET', isSecret: 1, desc: 'Creditinfo OAuth client_secret',                                    value: '' },
      { key: 'SCOPE',         isSecret: 0, desc: 'Creditinfo OAuth scope string',                                     value: '' },
    ];

    for (const env of ['QA', 'PRODUCTION']) {
      for (const s of seeds) {
        await queryRunner.query(`
          IF NOT EXISTS (
            SELECT 1 FROM api_configurations
             WHERE service_key = 'CREDITINFO'
               AND environment = '${env}'
               AND config_key  = '${s.key}'
          )
          INSERT INTO api_configurations (service_key, environment, config_key, config_value, is_secret, description, updated_by)
          VALUES ('CREDITINFO', '${env}', '${s.key}', '${s.value}', ${s.isSecret}, '${s.desc}', 'migration')
        `);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM api_configurations WHERE service_key = 'CREDITINFO'`);
  }
}
