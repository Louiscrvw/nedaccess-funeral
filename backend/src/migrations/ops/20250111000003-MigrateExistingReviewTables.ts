import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateExistingReviewTables20250111000003 implements MigrationInterface {
  name = 'MigrateExistingReviewTables20250111000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ==============================
    // Migrate kyc_reviews table
    // ==============================
    
    // Check if old 'status' column exists (from manual migration)
    const hasOldStatus = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'kyc_reviews' AND COLUMN_NAME = 'status'
    `);
    
    if (hasOldStatus[0].count > 0) {
      // Old schema exists, migrate it
      
      // Add new columns
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ADD user_id NVARCHAR(64) NULL,
            review_status NVARCHAR(20) NULL,
            review_type NVARCHAR(50) NULL,
            review_notes NVARCHAR(MAX) NULL,
            risk_level NVARCHAR(20) NULL,
            decision_reason NVARCHAR(MAX) NULL,
            reviewed_at DATETIME2 NULL
      `);
      
      // Copy data from old columns to new columns
      await queryRunner.query(`
        UPDATE kyc_reviews 
        SET review_status = status,
            decision_reason = reason,
            review_notes = notes,
            review_type = 'MANUAL'
      `);
      
      // Find and drop ALL constraints on old columns (CHECK, DEFAULT, etc.)
      const constraints = await queryRunner.query(`
        SELECT DISTINCT o.name
        FROM sys.objects o
        INNER JOIN sys.columns c ON o.parent_object_id = c.object_id
        WHERE o.parent_object_id = OBJECT_ID('kyc_reviews')
        AND o.type IN ('C', 'D') -- CHECK and DEFAULT constraints
        AND c.name IN ('status', 'reason', 'notes')
      `);
      
      for (const constraint of constraints) {
        await queryRunner.query(`ALTER TABLE kyc_reviews DROP CONSTRAINT ${constraint.name}`);
      }
      
      // Drop old columns
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN status`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN reason`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN notes`);
      
      // Make required columns NOT NULL
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ALTER COLUMN user_id NVARCHAR(64) NOT NULL
      `);
      
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ALTER COLUMN review_status NVARCHAR(20) NOT NULL
      `);
      
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ALTER COLUMN review_type NVARCHAR(50) NOT NULL
      `);
      
      // Set default for review_status
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ADD CONSTRAINT DF_kyc_reviews_review_status DEFAULT 'PENDING' FOR review_status
      `);
      
      console.log('✅ Migrated kyc_reviews table from old schema to new schema');
    } else {
      // New schema already exists (shouldn't happen, but just in case)
      console.log('ℹ️ kyc_reviews already has new schema');
    }
    
    // Add indexes for kyc_reviews
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_review_session')
      CREATE INDEX idx_kyc_review_session ON kyc_reviews (kyc_session_id)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_review_user')
      CREATE INDEX idx_kyc_review_user ON kyc_reviews (user_id)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_review_status')
      CREATE INDEX idx_kyc_review_status ON kyc_reviews (review_status)
    `);
    
    // ==============================
    // Add indexes for risk_events (only if columns exist)
    // ==============================
    
    // Check if risk_level column exists in risk_events
    const hasRiskLevel = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'risk_events' AND COLUMN_NAME = 'risk_level'
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_risk_event_user')
      CREATE INDEX idx_risk_event_user ON risk_events (user_id)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_risk_event_session')
      CREATE INDEX idx_risk_event_session ON risk_events (kyc_session_id)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_risk_event_type')
      CREATE INDEX idx_risk_event_type ON risk_events (event_type)
    `);
    
    // Only create risk_level index if the column exists
    if (hasRiskLevel[0].count > 0) {
      await queryRunner.query(`
        IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_risk_event_level')
        CREATE INDEX idx_risk_event_level ON risk_events (risk_level)
      `);
    } else {
      console.log('ℹ️ risk_events.risk_level column does not exist, skipping index');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS idx_risk_event_level ON risk_events`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_risk_event_type ON risk_events`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_risk_event_session ON risk_events`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_risk_event_user ON risk_events`);
    
    await queryRunner.query(`DROP INDEX IF EXISTS idx_kyc_review_status ON kyc_reviews`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_kyc_review_user ON kyc_reviews`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_kyc_review_session ON kyc_reviews`);
    
    // Revert kyc_reviews schema (if needed)
    const hasNewStatus = await queryRunner.query(`
      SELECT COUNT(*) as count 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'kyc_reviews' AND COLUMN_NAME = 'review_status'
    `);
    
    if (hasNewStatus[0].count > 0) {
      // Add old columns back
      await queryRunner.query(`
        ALTER TABLE kyc_reviews 
        ADD status NVARCHAR(20) NULL,
            reason NVARCHAR(MAX) NULL,
            notes NVARCHAR(MAX) NULL
      `);
      
      // Copy data back
      await queryRunner.query(`
        UPDATE kyc_reviews 
        SET status = review_status,
            reason = decision_reason,
            notes = review_notes
      `);
      
      // Drop new columns
      await queryRunner.query(`
        ALTER TABLE kyc_reviews DROP CONSTRAINT IF EXISTS DF_kyc_reviews_review_status
      `);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN review_status`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN review_type`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN review_notes`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN risk_level`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN decision_reason`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN reviewed_at`);
      await queryRunner.query(`ALTER TABLE kyc_reviews DROP COLUMN user_id`);
    }
  }
}

