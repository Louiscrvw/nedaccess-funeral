import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drop incorrect UQ_workflow_user constraint that prevents users
 * from having multiple applications for the same product.
 * 
 * KEEP: UQ_workflow_app (product_key, application_id) - ensures one workflow per application
 * DROP: UQ_workflow_user (product_key, user_id) - incorrectly limits users to one app per product
 */
export class DropWorkflowUserConstraint20260118100000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Checking for UQ_workflow_user constraint...');
    
    // Check if constraint exists
    const constraintExists = await queryRunner.query(`
      SELECT 1 
      FROM sys.indexes 
      WHERE name = 'UQ_workflow_user' 
      AND object_id = OBJECT_ID('workflow_instances')
    `);
    
    if (constraintExists && constraintExists.length > 0) {
      console.log('[MIGRATION] Dropping UQ_workflow_user constraint...');
      await queryRunner.query(`
        DROP INDEX UQ_workflow_user ON workflow_instances
      `);
      console.log('[MIGRATION] ✅ UQ_workflow_user constraint dropped');
    } else {
      console.log('[MIGRATION] UQ_workflow_user constraint does not exist, skipping');
    }
    
    // Verify the correct constraint still exists
    const correctConstraint = await queryRunner.query(`
      SELECT 1 
      FROM sys.indexes 
      WHERE name = 'UQ_workflow_app' 
      AND object_id = OBJECT_ID('workflow_instances')
    `);
    
    if (!correctConstraint || correctConstraint.length === 0) {
      throw new Error('[MIGRATION] ERROR: UQ_workflow_app constraint is missing! This should not happen.');
    }
    
    console.log('[MIGRATION] ✅ UQ_workflow_app constraint verified (still exists)');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Re-create the constraint if rolling back (though this is unlikely to be needed)
    console.log('[MIGRATION ROLLBACK] Re-creating UQ_workflow_user constraint...');
    
    await queryRunner.query(`
      CREATE UNIQUE INDEX UQ_workflow_user 
      ON workflow_instances(product_key, user_id) 
      WHERE user_id IS NOT NULL
    `);
    
    console.log('[MIGRATION ROLLBACK] ✅ UQ_workflow_user constraint re-created');
  }
}
