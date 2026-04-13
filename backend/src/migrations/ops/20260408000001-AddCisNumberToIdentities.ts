import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCisNumberToIdentities1712534401000 implements MigrationInterface {
  name = 'AddCisNumberToIdentities1712534401000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE Name = N'cis_number' AND Object_ID = Object_ID(N'identities')
      )
      BEGIN
        ALTER TABLE identities ADD cis_number NVARCHAR(50) NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE Name = N'IX_identities_cis_number' AND Object_ID = Object_ID(N'identities')
      )
      BEGIN
        CREATE INDEX IX_identities_cis_number ON identities(cis_number)
        WHERE cis_number IS NOT NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE Name = N'IX_identities_cis_number' AND Object_ID = Object_ID(N'identities')
      )
      BEGIN
        DROP INDEX IX_identities_cis_number ON identities;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.columns
        WHERE Name = N'cis_number' AND Object_ID = Object_ID(N'identities')
      )
      BEGIN
        ALTER TABLE identities DROP COLUMN cis_number;
      END
    `);
  }
}
