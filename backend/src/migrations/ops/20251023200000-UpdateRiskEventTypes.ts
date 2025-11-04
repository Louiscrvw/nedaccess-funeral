import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateRiskEventTypes20251023200000 implements MigrationInterface {
  name = 'UpdateRiskEventTypes20251023200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Updating risk_events.event_type CHECK constraint...');

    // Drop existing chk_event_type constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.check_constraints 
        WHERE name = 'chk_event_type' 
        AND parent_object_id = OBJECT_ID('risk_events')
      )
      BEGIN
        ALTER TABLE risk_events DROP CONSTRAINT chk_event_type;
      END
    `);

    // Add new CHECK constraint with all event types from RiskEventType enum
    await queryRunner.query(`
      ALTER TABLE risk_events
      ADD CONSTRAINT chk_event_type CHECK (event_type IN (
        -- Identity Risks
        'IDENTITY_MISMATCH',
        'DUPLICATE_IDENTITY',
        'FAKE_DOCUMENT_SUSPECTED',
        'EXPIRED_DOCUMENT',
        -- Behavioral Risks
        'MULTIPLE_FAILED_ATTEMPTS',
        'RAPID_RESUBMISSION',
        'SUSPICIOUS_PATTERN',
        'VELOCITY_BREACH',
        -- Technical Risks
        'VPN_DETECTED',
        'DEVICE_FINGERPRINT_CHANGE',
        'LOCATION_MISMATCH',
        'BOT_SUSPECTED',
        -- Compliance Risks
        'WATCHLIST_MATCH',
        'PEP_IDENTIFIED',
        'HIGH_RISK_COUNTRY',
        'AGE_RESTRICTION',
        -- Legacy values (for backwards compatibility)
        'DUPLICATE_ID',
        'LIVENESS_FAILED',
        'DOCUMENT_MISMATCH',
        'FACE_MATCH_FAILED',
        'SUSPICIOUS_ACTIVITY',
        'OTHER'
      ))
    `);

    console.log('✅ Updated risk_events.event_type CHECK constraint with all RiskEventType values');

    // Also check and fix audit_log action constraint if it exists
    const hasAuditActionConstraint = await queryRunner.query(`
      SELECT name FROM sys.check_constraints 
      WHERE name = 'chk_action' 
      AND parent_object_id = OBJECT_ID('audit_log')
    `);

    if (hasAuditActionConstraint.length > 0) {
      console.log('🔄 Found chk_action constraint on audit_log, removing it...');
      await queryRunner.query(`
        ALTER TABLE audit_log DROP CONSTRAINT chk_action
      `);
      console.log('✅ Removed restrictive chk_action constraint from audit_log');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Reverting risk_events.event_type CHECK constraint...');

    // Drop the new constraint
    await queryRunner.query(`
      IF EXISTS (
        SELECT 1 FROM sys.check_constraints 
        WHERE name = 'chk_event_type' 
        AND parent_object_id = OBJECT_ID('risk_events')
      )
      BEGIN
        ALTER TABLE risk_events DROP CONSTRAINT chk_event_type;
      END
    `);

    // Restore original constraint
    await queryRunner.query(`
      ALTER TABLE risk_events
      ADD CONSTRAINT chk_event_type CHECK (event_type IN (
        'DUPLICATE_ID',
        'LIVENESS_FAILED',
        'DOCUMENT_MISMATCH',
        'FACE_MATCH_FAILED',
        'SUSPICIOUS_ACTIVITY',
        'OTHER'
      ))
    `);

    console.log('✅ Reverted to original risk_events.event_type CHECK constraint');
  }
}

