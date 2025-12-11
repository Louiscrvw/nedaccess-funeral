import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMaritalStatusToIdentities20251204130000 implements MigrationInterface {
  name = 'AddMaritalStatusToIdentities20251204130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add marital_status column to identities table
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'marital_status'
      )
      ALTER TABLE identities ADD marital_status NVARCHAR(50) NULL
    `);

    // Backfill existing data from extracted_data_json
    // This extracts maritalStatus from the JSON and populates the new column
    // Note: extracted_data_json is TEXT type, must cast to NVARCHAR(MAX) for JSON_VALUE
    await queryRunner.query(`
      UPDATE identities
      SET marital_status = JSON_VALUE(CAST(extracted_data_json AS NVARCHAR(MAX)), '$.maritalStatus')
      WHERE marital_status IS NULL
        AND extracted_data_json IS NOT NULL
        AND JSON_VALUE(CAST(extracted_data_json AS NVARCHAR(MAX)), '$.maritalStatus') IS NOT NULL
    `);

    console.log('[Migration] Added marital_status column and backfilled data from extracted_data_json');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'marital_status'
      )
      ALTER TABLE identities DROP COLUMN marital_status
    `);
  }
}
