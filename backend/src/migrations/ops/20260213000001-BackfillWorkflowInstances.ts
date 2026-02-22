import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackfillWorkflowInstances20260213000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('Starting workflow instances backfill...');

    // Find all applications without workflow instances
    const appsWithoutWorkflow = await queryRunner.query(`
      SELECT 
        a.id as application_id,
        a.user_id,
        a.product_id,
        a.status,
        a.application_type,
        p.key_slug as product_key
      FROM applications a
      JOIN products p ON p.id = a.product_id
      LEFT JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE wi.id IS NULL
    `);

    console.log(`Found ${appsWithoutWorkflow.length} applications without workflow instances`);

    if (appsWithoutWorkflow.length === 0) {
      console.log('All applications already have workflow instances. Skipping backfill.');
      return;
    }

    // Map old status values to workflow states
    // DRAFT -> APPLICATION (the initial state in most workflows)
    // All others map directly (SUBMITTED, UNDER_REVIEW, APPROVED, REJECTED, CANCELLED)
    const mapStatusToState = (status: string): string => {
      if (status === 'DRAFT') {
        return 'APPLICATION';
      }
      return status;
    };

    // Insert workflow instances
    let successCount = 0;
    let errorCount = 0;

    for (const app of appsWithoutWorkflow) {
      try {
        const currentState = mapStatusToState(app.status);
        const isAgentApp = app.application_type === 'AGENT' ? 1 : 0;
        
        await queryRunner.query(`
          INSERT INTO workflow_instances (
            product_key,
            application_id,
            user_id,
            current_state,
            is_agent_application,
            context_json,
            created_at,
            updated_at
          )
          VALUES (
            @0,
            @1,
            @2,
            @3,
            @4,
            @5,
            GETUTCDATE(),
            GETUTCDATE()
          )
        `, [
          app.product_key,
          app.application_id,
          app.user_id,
          currentState,
          isAgentApp,
          JSON.stringify({ backfilled: true, originalStatus: app.status })
        ]);

        successCount++;
        
        if (successCount % 100 === 0) {
          console.log(`Backfilled ${successCount}/${appsWithoutWorkflow.length} workflow instances...`);
        }
      } catch (error) {
        console.error(`Error backfilling workflow for application ${app.application_id}:`, error);
        errorCount++;
      }
    }

    console.log(`Backfill complete: ${successCount} success, ${errorCount} errors`);

    // Verify backfill
    const remainingAppsWithoutWorkflow = await queryRunner.query(`
      SELECT COUNT(*) as count
      FROM applications a
      LEFT JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE wi.id IS NULL
    `);

    const remainingCount = remainingAppsWithoutWorkflow[0].count;
    if (remainingCount > 0) {
      console.warn(`Warning: ${remainingCount} applications still without workflow instances`);
    } else {
      console.log('✓ All applications now have workflow instances');
    }

    // Create indexes for performance
    console.log('Creating indexes on workflow_instances...');

    // Index for filtering by state
    await queryRunner.query(`
      CREATE INDEX idx_workflow_instances_current_state 
      ON workflow_instances (current_state);
    `);
    console.log('✓ Created idx_workflow_instances_current_state');

    // Composite index for application joins
    await queryRunner.query(`
      CREATE INDEX idx_workflow_instances_app_state 
      ON workflow_instances (application_id, current_state);
    `);
    console.log('✓ Created idx_workflow_instances_app_state');

    // Index for product-specific queries
    await queryRunner.query(`
      CREATE INDEX idx_workflow_instances_product_state 
      ON workflow_instances (product_key, current_state);
    `);
    console.log('✓ Created idx_workflow_instances_product_state');

    console.log('Backfill migration complete!');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('Rolling back workflow instances backfill...');

    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS idx_workflow_instances_product_state ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_workflow_instances_app_state ON workflow_instances;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_workflow_instances_current_state ON workflow_instances;`);

    // Delete backfilled workflow instances
    const result = await queryRunner.query(`
      DELETE FROM workflow_instances
      WHERE context_json LIKE '%"backfilled":true%'
    `);

    console.log(`Deleted ${result.affectedRows || 0} backfilled workflow instances`);
    console.log('Rollback complete');
  }
}
