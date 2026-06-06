import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedFuneralFixedFamilyEpcConfig20260605000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM api_configurations
        WHERE service_key = 'NEDBANK_FUNERAL'
          AND environment = 'QA'
          AND config_key = 'EPC_PRODUCT_ID_FIXED_FAMILY'
      )
      BEGIN
        INSERT INTO api_configurations
          (service_key, environment, config_key, config_value, is_secret, description, updated_by)
        VALUES
          ('NEDBANK_FUNERAL', 'QA', 'EPC_PRODUCT_ID_FIXED_FAMILY', '4229', 0,
           'EPC code — funeral_fixed Family Package R30k', 'system')
      END
    `);

    await queryRunner.query(`
      DELETE FROM api_configurations
      WHERE service_key = 'NEDBANK_FUNERAL'
        AND environment = 'QA'
        AND config_key = 'EPC_PRODUCT_ID_FIXED_10K'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM api_configurations
      WHERE service_key = 'NEDBANK_FUNERAL'
        AND environment = 'QA'
        AND config_key = 'EPC_PRODUCT_ID_FIXED_FAMILY'
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM api_configurations
        WHERE service_key = 'NEDBANK_FUNERAL'
          AND environment = 'QA'
          AND config_key = 'EPC_PRODUCT_ID_FIXED_10K'
      )
      BEGIN
        INSERT INTO api_configurations
          (service_key, environment, config_key, config_value, is_secret, description, updated_by)
        VALUES
          ('NEDBANK_FUNERAL', 'QA', 'EPC_PRODUCT_ID_FIXED_10K', '4232', 0,
           'EPC code — funeral_fixed Individual R10k', 'system')
      END
    `);
  }
}
