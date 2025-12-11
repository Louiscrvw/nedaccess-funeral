import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSpouseFieldsToIdentities20251204140000 implements MigrationInterface {
  name = 'AddSpouseFieldsToIdentities20251204140000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add married_in_community_of_property column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'married_in_community_of_property'
      )
      ALTER TABLE identities ADD married_in_community_of_property BIT NULL
    `);

    // Add spouse_first_name column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_first_name'
      )
      ALTER TABLE identities ADD spouse_first_name NVARCHAR(160) NULL
    `);

    // Add spouse_last_name column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_last_name'
      )
      ALTER TABLE identities ADD spouse_last_name NVARCHAR(160) NULL
    `);

    // Add spouse_id_number column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_id_number'
      )
      ALTER TABLE identities ADD spouse_id_number NVARCHAR(64) NULL
    `);

    // Add spouse_date_of_birth column
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT * FROM sys.columns
        WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_date_of_birth'
      )
      ALTER TABLE identities ADD spouse_date_of_birth DATE NULL
    `);

    console.log('[Migration] Added spouse fields to identities table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('identities') AND name = 'married_in_community_of_property')
      ALTER TABLE identities DROP COLUMN married_in_community_of_property
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_first_name')
      ALTER TABLE identities DROP COLUMN spouse_first_name
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_last_name')
      ALTER TABLE identities DROP COLUMN spouse_last_name
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_id_number')
      ALTER TABLE identities DROP COLUMN spouse_id_number
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('identities') AND name = 'spouse_date_of_birth')
      ALTER TABLE identities DROP COLUMN spouse_date_of_birth
    `);
  }
}

