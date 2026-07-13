import { MigrationInterface, QueryRunner } from 'typeorm';

export class WidenIncomeVerificationVariancePercent20260713180000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Widen variance_percent from DECIMAL(5,2) (max ±999.99) to DECIMAL(9,2) (max ±9,999,999.99).
    // The original column overflowed silently when a statement used European-style decimal notation
    // (e.g. "15,64" mis-parsed as 1564) and caused the income-verification INSERT to throw a
    // SQL arithmetic overflow error — resulting in zero rows being saved.  The parser bug is
    // fixed separately; this migration provides a defense-in-depth headroom buffer.
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ALTER COLUMN variance_percent DECIMAL(9,2) NULL
    `);
    console.log('[Migration] Widened income_verifications.variance_percent to DECIMAL(9,2)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ALTER COLUMN variance_percent DECIMAL(5,2) NULL
    `);
    console.log('[Migration] Reverted income_verifications.variance_percent to DECIMAL(5,2)');
  }

}
