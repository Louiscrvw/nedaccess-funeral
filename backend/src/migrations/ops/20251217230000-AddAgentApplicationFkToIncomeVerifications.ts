import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgentApplicationFkToIncomeVerifications20251217230000 implements MigrationInterface {
  name = 'AddAgentApplicationFkToIncomeVerifications20251217230000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add new column for agent applications
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ADD agent_application_id BIGINT NULL
    `);

    // 2. Make existing column nullable
    await queryRunner.query(`
      ALTER TABLE income_verifications 
      ALTER COLUMN application_id BIGINT NULL
    `);

    // 3. Drop old FK constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT * FROM sys.foreign_keys 
        WHERE name = 'FK_income_verifications_application' 
        AND parent_object_id = OBJECT_ID('income_verifications')
      )
      ALTER TABLE income_verifications 
      DROP CONSTRAINT FK_income_verifications_application
    `);

    // 4. Add new FK constraints with CASCADE
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD CONSTRAINT FK_income_verifications_application 
      FOREIGN KEY (application_id) 
      REFERENCES applications(id) 
      ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD CONSTRAINT FK_income_verifications_agent_application 
      FOREIGN KEY (agent_application_id) 
      REFERENCES agent_applications(id) 
      ON DELETE CASCADE
    `);

    // 5. Add check constraint: exactly one FK must be non-null
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD CONSTRAINT chk_income_verifications_one_fk
      CHECK (
        (application_id IS NOT NULL AND agent_application_id IS NULL)
        OR
        (application_id IS NULL AND agent_application_id IS NOT NULL)
      )
    `);

    // 6. Add index for agent application FK
    await queryRunner.query(`
      CREATE INDEX idx_income_verifications_agent_app_id 
      ON income_verifications(agent_application_id)
    `);

    console.log('✅ Added agent_application_id column and updated FK constraints for income_verifications');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_income_verifications_agent_app_id ON income_verifications`);
    await queryRunner.query(`ALTER TABLE income_verifications DROP CONSTRAINT chk_income_verifications_one_fk`);
    await queryRunner.query(`ALTER TABLE income_verifications DROP CONSTRAINT FK_income_verifications_agent_application`);
    await queryRunner.query(`ALTER TABLE income_verifications DROP CONSTRAINT FK_income_verifications_application`);
    await queryRunner.query(`ALTER TABLE income_verifications DROP COLUMN agent_application_id`);
    await queryRunner.query(`ALTER TABLE income_verifications ALTER COLUMN application_id BIGINT NOT NULL`);
    
    // Restore original FK
    await queryRunner.query(`
      ALTER TABLE income_verifications
      ADD CONSTRAINT FK_income_verifications_application 
      FOREIGN KEY (application_id) 
      REFERENCES applications(id)
    `);
    
    console.log('✅ Reverted agent application FK changes for income_verifications');
  }
}
