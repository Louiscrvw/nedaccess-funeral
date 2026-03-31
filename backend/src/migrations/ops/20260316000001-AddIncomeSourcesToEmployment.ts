import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIncomeSourcesToEmployment20260316000001 implements MigrationInterface {
  name = 'AddIncomeSourcesToEmployment20260316000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('employment_details', 'income_sources') IS NULL
        ALTER TABLE employment_details ADD income_sources NVARCHAR(500) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('employment_details', 'income_sources') IS NOT NULL
        ALTER TABLE employment_details DROP COLUMN income_sources
    `);
  }
}
