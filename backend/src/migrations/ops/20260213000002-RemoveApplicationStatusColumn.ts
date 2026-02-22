import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveApplicationStatusColumn20260213000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('Removing applications.status column...');
    
    // IMPORTANT: This migration should ONLY run after:
    // 1. All code changes are deployed to use workflow_instances.current_state
    // 2. Backfill migration has run (20260213000001-BackfillWorkflowInstances)
    // 3. System has been verified to work correctly without status column
    
    // Drop the DEFAULT constraint first
    console.log('Dropping DEFAULT constraint on status column...');
    const constraintResult = await queryRunner.query(`
      SELECT name 
      FROM sys.default_constraints 
      WHERE parent_object_id = OBJECT_ID('applications') 
      AND parent_column_id = (
        SELECT column_id 
        FROM sys.columns 
        WHERE object_id = OBJECT_ID('applications') 
        AND name = 'status'
      )
    `);
    
    if (constraintResult.length > 0) {
      const constraintName = constraintResult[0].name;
      console.log(`Dropping constraint: ${constraintName}`);
      await queryRunner.query(`ALTER TABLE applications DROP CONSTRAINT ${constraintName}`);
      console.log('✓ DEFAULT constraint dropped');
    }
    
    // Drop ALL indexes on the status column
    console.log('Dropping all indexes on status column...');
    const statusIndexes = await queryRunner.query(`
      SELECT i.name AS index_name
      FROM sys.indexes i
      INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      INNER JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      WHERE i.object_id = OBJECT_ID('applications')
      AND c.name = 'status'
      AND i.is_primary_key = 0
      AND i.is_unique_constraint = 0
    `);
    
    for (const idx of statusIndexes) {
      console.log(`Dropping index: ${idx.index_name}`);
      await queryRunner.query(`DROP INDEX ${idx.index_name} ON applications`);
    }
    console.log(`✓ ${statusIndexes.length} index(es) dropped`);
    
    // Drop the status column
    console.log('Dropping status column from applications table...');
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('applications') AND name = 'status')
      BEGIN
        ALTER TABLE applications DROP COLUMN status;
      END
    `);
    console.log('✓ Status column dropped');
    
    // Verify workflow instances exist for all applications
    const appsWithoutWorkflow = await queryRunner.query(`
      SELECT COUNT(*) as count
      FROM applications a
      LEFT JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE wi.id IS NULL
    `);
    
    const missingCount = appsWithoutWorkflow[0].count;
    if (missingCount > 0) {
      console.warn(`⚠ WARNING: ${missingCount} applications still without workflow instances!`);
    } else {
      console.log('✓ All applications have workflow instances');
    }
    
    console.log('Migration complete! Applications now use workflow_instances.current_state exclusively.');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('Rolling back: Re-adding applications.status column...');
    
    // Re-add the status column
    console.log('Adding status column back to applications table...');
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.columns WHERE object_id = OBJECT_ID('applications') AND name = 'status')
      BEGIN
        ALTER TABLE applications ADD status NVARCHAR(20) NULL;
      END
    `);
    console.log('✓ Status column added');
    
    // Backfill status from workflow instances
    console.log('Backfilling status from workflow_instances.current_state...');
    await queryRunner.query(`
      UPDATE a
      SET a.status = wi.current_state
      FROM applications a
      INNER JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE a.status IS NULL
    `);
    
    // Set default for any remaining NULLs
    await queryRunner.query(`
      UPDATE applications
      SET status = 'APPLICATION'
      WHERE status IS NULL
    `);
    
    // Make column NOT NULL with default
    await queryRunner.query(`
      ALTER TABLE applications ALTER COLUMN status NVARCHAR(20) NOT NULL;
    `);
    
    await queryRunner.query(`
      ALTER TABLE applications ADD CONSTRAINT DF_applications_status DEFAULT 'APPLICATION' FOR status;
    `);
    console.log('✓ Status column backfilled');
    
    // Re-create the index
    console.log('Re-creating idx_app_status index...');
    await queryRunner.query(`
      CREATE INDEX idx_app_status ON applications (status);
    `);
    console.log('✓ Index recreated');
    
    console.log('Rollback complete! Status column restored.');
  }
}
