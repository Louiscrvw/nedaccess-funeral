import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDesignationToEmployment20260227000002 implements MigrationInterface {
  name = 'AddDesignationToEmployment20260227000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('employment_details', 'designation') IS NULL
        ALTER TABLE employment_details ADD designation NVARCHAR(200) NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('employment_details', 'designation') IS NOT NULL
        ALTER TABLE employment_details DROP COLUMN designation
    `);
  }
}
