import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Align kyc_sessions with entity/queries: agent_verified_by (agent user id),
 * not the legacy agent_verified BIT flag from an older table rebuild.
 */
export class AddAgentVerifiedByToKycSessions20260714000003 implements MigrationInterface {
  name = 'AddAgentVerifiedByToKycSessions20260714000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF COL_LENGTH('kyc_sessions', 'agent_verified_by') IS NULL
      BEGIN
        ALTER TABLE kyc_sessions ADD agent_verified_by BIGINT NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_kyc_sessions_agent_verified_by'
      )
      AND COL_LENGTH('kyc_sessions', 'agent_verified_by') IS NOT NULL
      BEGIN
        ALTER TABLE kyc_sessions
        ADD CONSTRAINT fk_kyc_sessions_agent_verified_by
        FOREIGN KEY (agent_verified_by) REFERENCES users(id) ON DELETE NO ACTION;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_kyc_sessions_agent_verified_by')
      BEGIN
        ALTER TABLE kyc_sessions DROP CONSTRAINT fk_kyc_sessions_agent_verified_by;
      END
    `);
    await queryRunner.query(`
      IF COL_LENGTH('kyc_sessions', 'agent_verified_by') IS NOT NULL
      BEGIN
        ALTER TABLE kyc_sessions DROP COLUMN agent_verified_by;
      END
    `);
  }
}
