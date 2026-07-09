import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddActionIndex20260221000000 implements MigrationInterface {
  name = 'AddActionIndex20260221000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX idx_audit_action ON audit_log (action)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_audit_action ON audit_log`);
  }
}
