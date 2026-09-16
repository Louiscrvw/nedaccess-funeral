import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Stores MyCover Life waiting-period + underwriting Yes/No answers captured
 * during agent client onboarding (KYC Step 7). Used to gate life_cover only.
 */
export class CreateClientLifeHealthScreening20260914120000 implements MigrationInterface {
  name = 'CreateClientLifeHealthScreening20260914120000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('client_life_health_screening', 'U') IS NULL
      BEGIN
        CREATE TABLE client_life_health_screening (
          user_id BIGINT NOT NULL,
          cancelled_previous_funeral_policy NVARCHAR(10) NOT NULL,
          bp_cholesterol_diabetes NVARCHAR(10) NOT NULL,
          tb_or_hiv NVARCHAR(10) NOT NULL,
          declined_life_medical NVARCHAR(10) NOT NULL,
          lungs_liver_kidneys_epilepsy NVARCHAR(10) NOT NULL,
          heart_stroke_cancer_paralysis NVARCHAR(10) NOT NULL,
          life_cover_restricted BIT NOT NULL CONSTRAINT DF_clhs_restricted DEFAULT 0,
          restriction_reason NVARCHAR(500) NULL,
          answered_at DATETIME2 NOT NULL CONSTRAINT DF_clhs_answered_at DEFAULT GETUTCDATE(),
          answered_by_agent_id BIGINT NULL,
          updated_at DATETIME2 NOT NULL CONSTRAINT DF_clhs_updated_at DEFAULT GETUTCDATE(),
          CONSTRAINT PK_client_life_health_screening PRIMARY KEY (user_id),
          CONSTRAINT FK_clhs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          CONSTRAINT FK_clhs_agent FOREIGN KEY (answered_by_agent_id) REFERENCES users(id) ON DELETE NO ACTION
        );
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF OBJECT_ID('client_life_health_screening', 'U') IS NOT NULL
        DROP TABLE client_life_health_screening;
    `);
  }
}
