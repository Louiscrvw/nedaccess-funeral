import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fixes the idx_identities_id_number unique index so it is a filtered index
 * (WHERE id_number IS NOT NULL). Without this filter, SQL Server treats multiple
 * NULL id_numbers as duplicates, blocking any user from saving their identity
 * profile if another user already has a NULL id_number row.
 */
export class FixIdentityIdNumberIndex20260624000001 implements MigrationInterface {
  name = 'FixIdentityIdNumberIndex20260624000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Fixing idx_identities_id_number to be a filtered index...');

    // Drop the existing index regardless of whether it is filtered or not
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'idx_identities_id_number'
          AND object_id = OBJECT_ID('identities')
      )
      BEGIN
        DROP INDEX idx_identities_id_number ON identities;
      END
    `);
    console.log('  ✅ Dropped existing idx_identities_id_number');

    // Recreate as a filtered index so NULL id_numbers are excluded and therefore
    // multiple users can exist without an id_number at the same time.
    await queryRunner.query(`
      CREATE UNIQUE INDEX idx_identities_id_number
        ON identities (id_number)
        WHERE id_number IS NOT NULL
    `);
    console.log('  ✅ Created filtered idx_identities_id_number (WHERE id_number IS NOT NULL)');

    console.log('✅ Identity id_number index fix completed');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('↩️ Reverting idx_identities_id_number to non-filtered index...');

    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'idx_identities_id_number'
          AND object_id = OBJECT_ID('identities')
      )
      BEGIN
        DROP INDEX idx_identities_id_number ON identities;
      END
    `);

    // Restore without filter — only safe if id_number values are all distinct (no NULLs)
    await queryRunner.query(`
      CREATE UNIQUE INDEX idx_identities_id_number ON identities (id_number)
    `);

    console.log('✅ Reverted idx_identities_id_number to non-filtered index');
  }
}
