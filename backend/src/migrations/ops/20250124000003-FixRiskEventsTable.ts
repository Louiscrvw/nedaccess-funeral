import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixRiskEventsTable20250124000003 implements MigrationInterface {
  name = 'FixRiskEventsTable20250124000003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Fixing risk_events table structure...');

    // Check if table exists and has data
    const hasData = await queryRunner.query(`
      SELECT COUNT(*) as count FROM risk_events
    `);
    const rowCount = hasData[0].count;
    
    if (rowCount > 0) {
      console.log(`⚠️  risk_events has ${rowCount} rows - preserving data during migration`);
      
      // Create temporary table with correct structure
      await queryRunner.query(`
        CREATE TABLE risk_events_new (
          id BIGINT IDENTITY(1,1) PRIMARY KEY,
          kyc_session_id BIGINT NOT NULL,
          event_type NVARCHAR(50) NOT NULL,
          risk_level NVARCHAR(20) NOT NULL,
          risk_score DECIMAL(5,2) NULL,
          description NVARCHAR(MAX) NULL,
          source NVARCHAR(100) NULL,
          metadata NVARCHAR(MAX) NULL,
          resolved BIT NOT NULL DEFAULT 0,
          resolved_at DATETIME2 NULL,
          resolved_by BIGINT NULL,
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          CONSTRAINT fk_risk_events_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE,
          CONSTRAINT fk_risk_events_resolver FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE NO ACTION,
          CONSTRAINT chk_risk_level CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
          CONSTRAINT chk_event_type CHECK (event_type IN ('DUPLICATE_ID', 'LIVENESS_FAILED', 'DOCUMENT_MISMATCH', 'FACE_MATCH_FAILED', 'SUSPICIOUS_ACTIVITY', 'OTHER'))
        )
      `);

      // Migrate data - convert user_id (NVARCHAR) to session lookup, convert resolved_by to BIGINT
      await queryRunner.query(`
        INSERT INTO risk_events_new (
          kyc_session_id, event_type, risk_level, risk_score, 
          description, source, metadata, resolved, resolved_at, 
          resolved_by, created_at
        )
        SELECT 
          re.kyc_session_id,
          re.event_type,
          re.risk_level,
          re.risk_score,
          re.description,
          re.source,
          re.metadata,
          re.resolved,
          re.resolved_at,
          CASE 
            WHEN re.resolved_by IS NOT NULL AND ISNUMERIC(re.resolved_by) = 1 
            THEN CAST(re.resolved_by AS BIGINT)
            ELSE NULL 
          END as resolved_by,
          re.created_at
        FROM risk_events re
        WHERE re.kyc_session_id IS NOT NULL
      `);

      console.log(`✅ Migrated ${rowCount} rows to risk_events_new`);

      // Drop old table and rename new one (DROP TABLE cascades all constraints)
      await queryRunner.query(`DROP TABLE risk_events`);
      await queryRunner.query(`EXEC sp_rename 'risk_events_new', 'risk_events'`);
      
    } else {
      console.log('ℹ️  risk_events is empty - recreating with correct structure');
      
      // Drop all constraints (including orphaned ones)
      const allConstraints = await queryRunner.query(`
        SELECT c.name, OBJECT_NAME(c.parent_object_id) as table_name
        FROM sys.check_constraints c
        WHERE c.name IN ('chk_risk_level', 'chk_event_type')
        UNION ALL
        SELECT f.name, OBJECT_NAME(f.parent_object_id) as table_name
        FROM sys.foreign_keys f
        WHERE f.name IN ('fk_risk_events_session', 'fk_risk_events_resolver')
      `);
      
      for (const constraint of allConstraints) {
        if (constraint.table_name) {
          try {
            console.log(`  Dropping constraint ${constraint.name} from ${constraint.table_name}`);
            await queryRunner.query(`ALTER TABLE ${constraint.table_name} DROP CONSTRAINT ${constraint.name}`);
          } catch (err: any) {
            console.log(`  (Ignoring error: ${err.message})`);
          }
        }
      }
      
      // No data, just drop table directly
      await queryRunner.query(`
        IF OBJECT_ID('risk_events', 'U') IS NOT NULL
          DROP TABLE risk_events
      `);
      
      await queryRunner.query(`
        CREATE TABLE risk_events (
          id BIGINT IDENTITY(1,1) PRIMARY KEY,
          kyc_session_id BIGINT NOT NULL,
          event_type NVARCHAR(50) NOT NULL,
          risk_level NVARCHAR(20) NOT NULL,
          risk_score DECIMAL(5,2) NULL,
          description NVARCHAR(MAX) NULL,
          source NVARCHAR(100) NULL,
          metadata NVARCHAR(MAX) NULL,
          resolved BIT NOT NULL DEFAULT 0,
          resolved_at DATETIME2 NULL,
          resolved_by BIGINT NULL,
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          CONSTRAINT fk_risk_events_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE,
          CONSTRAINT fk_risk_events_resolver FOREIGN KEY (resolved_by) REFERENCES users(id) ON DELETE NO ACTION,
          CONSTRAINT chk_risk_level CHECK (risk_level IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
          CONSTRAINT chk_event_type CHECK (event_type IN ('DUPLICATE_ID', 'LIVENESS_FAILED', 'DOCUMENT_MISMATCH', 'FACE_MATCH_FAILED', 'SUSPICIOUS_ACTIVITY', 'OTHER'))
        )
      `);
    }

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_risk_events_session ON risk_events (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_risk_events_resolved ON risk_events (resolved)`);
    await queryRunner.query(`CREATE INDEX idx_risk_events_risk_level ON risk_events (risk_level)`);

    console.log('✅ risk_events table fixed:');
    console.log('   - Removed redundant user_id column (derive from kyc_sessions.user_id)');
    console.log('   - Fixed resolved_by type from NVARCHAR(64) to BIGINT FK');
    console.log('   - Added proper CHECK constraints for data integrity');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Reverting risk_events table structure...');

    // Recreate with old structure
    await queryRunner.query(`
      CREATE TABLE risk_events_old (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id NVARCHAR(64) NOT NULL,
        kyc_session_id BIGINT NOT NULL,
        event_type NVARCHAR(50) NOT NULL,
        risk_level NVARCHAR(20) NOT NULL,
        risk_score DECIMAL(5,2) NULL,
        description NVARCHAR(MAX) NULL,
        source NVARCHAR(100) NULL,
        metadata NVARCHAR(MAX) NULL,
        resolved BIT NOT NULL DEFAULT 0,
        resolved_at DATETIME2 NULL,
        resolved_by NVARCHAR(64) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Migrate data back
    await queryRunner.query(`
      INSERT INTO risk_events_old (
        user_id, kyc_session_id, event_type, risk_level, risk_score,
        description, source, metadata, resolved, resolved_at,
        resolved_by, created_at
      )
      SELECT 
        CAST(ks.user_id AS NVARCHAR(64)) as user_id,
        re.kyc_session_id,
        re.event_type,
        re.risk_level,
        re.risk_score,
        re.description,
        re.source,
        re.metadata,
        re.resolved,
        re.resolved_at,
        CAST(re.resolved_by AS NVARCHAR(64)) as resolved_by,
        re.created_at
      FROM risk_events re
      INNER JOIN kyc_sessions ks ON ks.id = re.kyc_session_id
    `);

    await queryRunner.query(`DROP TABLE risk_events`);
    await queryRunner.query(`EXEC sp_rename 'risk_events_old', 'risk_events'`);

    console.log('✅ Reverted risk_events to old structure');
  }
}

