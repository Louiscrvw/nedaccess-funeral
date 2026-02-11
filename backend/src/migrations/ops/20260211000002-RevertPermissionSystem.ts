import { MigrationInterface, QueryRunner } from 'typeorm';

export class RevertPermissionSystem20260211000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop all permission system tables (cascade will handle foreign keys)
    await queryRunner.query(`DROP TABLE IF EXISTS permission_audit_log;`);
    await queryRunner.query(`DROP TABLE IF EXISTS resource_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_roles;`);
    await queryRunner.query(`DROP TABLE IF EXISTS role_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS roles;`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // No down - this is a revert migration
    throw new Error('Cannot revert the revert');
  }
}
