import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeUserNamesNullable20251014205500 implements MigrationInterface {
  name = 'MakeUserNamesNullable20251014205500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Make first_name and last_name nullable in users table
    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN first_name NVARCHAR(100) NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN last_name NVARCHAR(100) NULL;
    `);

    console.log('✅ Made first_name and last_name nullable in users table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Make first_name and last_name NOT NULL again
    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN first_name NVARCHAR(100) NOT NULL;
    `);

    await queryRunner.query(`
      ALTER TABLE users ALTER COLUMN last_name NVARCHAR(100) NOT NULL;
    `);
  }
}
