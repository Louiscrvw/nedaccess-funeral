import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persist MyCover Life health rejection by national ID (Gateway-aligned),
 * so a restricted client cannot bypass by creating a new user row.
 */
export class AddIdNumberToClientLifeHealthScreening20260916120000 implements MigrationInterface {
  name = 'AddIdNumberToClientLifeHealthScreening20260916120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('client_life_health_screening', 'id_number') IS NULL
      BEGIN
        ALTER TABLE client_life_health_screening
          ADD id_number NVARCHAR(32) NULL;
      END
    `);

    await queryRunner.query(`
      UPDATE s
      SET s.id_number = UPPER(LTRIM(RTRIM(i.id_number)))
      FROM client_life_health_screening s
      INNER JOIN identities i ON i.user_id = s.user_id
      WHERE s.id_number IS NULL
        AND i.id_number IS NOT NULL
        AND LTRIM(RTRIM(i.id_number)) <> ''
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'IX_clhs_id_number'
          AND object_id = OBJECT_ID('client_life_health_screening')
      )
      BEGIN
        CREATE INDEX IX_clhs_id_number
          ON client_life_health_screening (id_number)
          WHERE id_number IS NOT NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'IX_clhs_id_number'
          AND object_id = OBJECT_ID('client_life_health_screening')
      )
        DROP INDEX IX_clhs_id_number ON client_life_health_screening;
    `);
    await queryRunner.query(`
      IF COL_LENGTH('client_life_health_screening', 'id_number') IS NOT NULL
        ALTER TABLE client_life_health_screening DROP COLUMN id_number;
    `);
  }
}
