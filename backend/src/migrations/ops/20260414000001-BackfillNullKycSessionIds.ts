import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackfillNullKycSessionIds1713052801000 implements MigrationInterface {
  name = 'BackfillNullKycSessionIds1713052801000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE kyc_sessions SET session_id = NEWID() WHERE session_id IS NULL
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No revert — generated UUIDs cannot be meaningfully reverted to NULL
  }
}
