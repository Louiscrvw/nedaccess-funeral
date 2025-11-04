import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRiskEventsTable20250111000002 implements MigrationInterface {
  name = 'CreateRiskEventsTable20250111000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE risk_events (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(64) NOT NULL,
        kyc_session_id BIGINT NULL,
        event_type NVARCHAR(50) NOT NULL,
        risk_level NVARCHAR(20) NOT NULL,
        risk_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        description NVARCHAR(MAX) NOT NULL,
        source NVARCHAR(100) NOT NULL,
        metadata NVARCHAR(MAX) NULL,
        resolved BIT NOT NULL DEFAULT 0,
        resolved_at DATETIME2 NULL,
        resolved_by NVARCHAR(64) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT FK_risk_events_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE SET NULL
      )
    `);

    // Create indexes for performance
    await queryRunner.query(`
      CREATE INDEX idx_risk_event_user ON risk_events(user_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_risk_event_session ON risk_events(kyc_session_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_risk_event_type ON risk_events(event_type)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_risk_event_level ON risk_events(risk_level)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_risk_event_resolved ON risk_events(resolved)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_risk_event_created ON risk_events(created_at DESC)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_risk_event_created ON risk_events`);
    await queryRunner.query(`DROP INDEX idx_risk_event_resolved ON risk_events`);
    await queryRunner.query(`DROP INDEX idx_risk_event_level ON risk_events`);
    await queryRunner.query(`DROP INDEX idx_risk_event_type ON risk_events`);
    await queryRunner.query(`DROP INDEX idx_risk_event_session ON risk_events`);
    await queryRunner.query(`DROP INDEX idx_risk_event_user ON risk_events`);
    await queryRunner.query(`DROP TABLE risk_events`);
  }
}

