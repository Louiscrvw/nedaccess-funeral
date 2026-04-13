import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

interface WorkflowMismatch {
  applicationId: number;
  appStatus: string;
  workflowState: string;
  workflowInstanceId: number;
  submittedAt: Date;
  workflowUpdatedAt: Date;
  productKey: string;
}

/**
 * Detect applications where status doesn't match workflow state
 */
async function detectWorkflowMismatches(): Promise<WorkflowMismatch[]> {
  const query = `
    SELECT 
      a.id as applicationId,
      a.status as appStatus,
      wi.current_state as workflowState,
      wi.id as workflowInstanceId,
      a.submitted_at as submittedAt,
      wi.updated_at as workflowUpdatedAt,
      p.key_slug as productKey
    FROM applications a
    JOIN workflow_instances wi ON wi.application_id = a.id
    JOIN products p ON p.id = a.product_id
    WHERE a.status != wi.current_state
      AND a.status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'OFFERED', 'ACCEPTED', 'CREDIT_DECLINED', 'COMPLETED', 'ONBOARDED', 'OFFER_REJECTED')
    ORDER BY a.submitted_at DESC
  `;
  
  const results = await AppDataSource.query(query);
  return results;
}

/**
 * Fix a single workflow instance to match application status
 */
async function syncWorkflowForApplication(
  applicationId: number,
  queryRunner?: QueryRunner
): Promise<{ applicationId: number; from: string; to: string }> {
  const shouldRelease = !queryRunner;
  const qr = queryRunner || AppDataSource.createQueryRunner();
  
  if (!queryRunner) {
    await qr.connect();
    await qr.startTransaction();
  }
  
  try {
    // Get current mismatch info
    const mismatchQuery = `
      SELECT 
        a.id as applicationId,
        a.status as appStatus,
        wi.current_state as workflowState,
        wi.id as workflowInstanceId,
        a.user_id as userId
      FROM applications a
      JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE a.id = @0
        AND a.status != wi.current_state
    `;
    
    const [mismatch] = await qr.query(mismatchQuery, [applicationId]);
    
    if (!mismatch) {
      if (!queryRunner) {
        await qr.commitTransaction();
      }
      return {
        applicationId,
        from: 'N/A',
        to: 'N/A'
      };
    }
    
    const fromState = mismatch.workflowState;
    const toState = mismatch.appStatus;
    const workflowInstanceId = mismatch.workflowInstanceId;
    const userId = mismatch.userId;
    
    console.log(`[WORKFLOW_SYNC] Syncing app ${applicationId}: ${fromState} → ${toState}`);
    
    // Validate that the target state is valid for the workflow
    const productKeyQuery = await qr.query(
      'SELECT p.key_slug FROM products p JOIN applications a ON a.product_id = p.id WHERE a.id = @0',
      [applicationId]
    );
    
    if (productKeyQuery.length > 0) {
      const productKey = productKeyQuery[0].key_slug;
      const { getWorkflowDefinition } = await import('../services/workflow');
      const def = await getWorkflowDefinition(productKey);
      const stateExists = def.states.some((s: any) => s.key === toState);
      
      if (!stateExists) {
        console.warn(`[WORKFLOW_SYNC] ⚠️  Target state '${toState}' is not valid for ${productKey} workflow. Using initial state instead.`);
        // Use the workflow's initial state instead of the invalid application status
        const validState = def.initial || 'APPLICATION';
        console.log(`[WORKFLOW_SYNC] Using '${validState}' instead of '${toState}'`);
        
        await qr.query(
          `UPDATE workflow_instances 
           SET current_state = @0, updated_at = GETUTCDATE() 
           WHERE id = @1`,
          [validState, workflowInstanceId]
        );
        
        await qr.query(
          `INSERT INTO workflow_events 
           (workflow_instance_id, from_state, to_state, action, actor_id, actor_roles_json, created_at)
           VALUES (@0, @1, @2, 'auto_sync_corrected', @3, '["system"]', GETUTCDATE())`,
          [workflowInstanceId, fromState, validState, userId ? String(userId) : 'system']
        );
        
        console.log(`[WORKFLOW_SYNC] ✓ Synced app ${applicationId}: ${fromState} → ${validState} (corrected from invalid state ${toState})`);
        
        if (!queryRunner) {
          await qr.commitTransaction();
        }
        
        return {
          applicationId,
          from: fromState,
          to: validState
        };
      }
    }
    
    // Update workflow instance to match application status
    await qr.query(
      `UPDATE workflow_instances 
       SET current_state = @0, updated_at = GETUTCDATE() 
       WHERE id = @1`,
      [toState, workflowInstanceId]
    );
    
    // Create workflow event for the missed transition
    await qr.query(
      `INSERT INTO workflow_events 
       (workflow_instance_id, from_state, to_state, action, actor_id, actor_roles_json, created_at)
       VALUES (@0, @1, @2, 'auto_sync', @3, '["system"]', GETUTCDATE())`,
      [workflowInstanceId, fromState, toState, userId ? String(userId) : 'system']
    );
    
    console.log(`[WORKFLOW_SYNC] ✓ Synced app ${applicationId}: ${fromState} → ${toState}`);
    
    if (!queryRunner) {
      await qr.commitTransaction();
    }
    
    return {
      applicationId,
      from: fromState,
      to: toState
    };
  } catch (err) {
    if (!queryRunner) {
      await qr.rollbackTransaction();
    }
    console.error(`[WORKFLOW_SYNC] Failed to sync app ${applicationId}:`, err);
    throw err;
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Fix all detected workflow mismatches
 */
async function syncAllMismatchedWorkflows(): Promise<Array<{ applicationId: number; from: string; to: string }>> {
  const mismatches = await detectWorkflowMismatches();
  
  console.log(`\n[WORKFLOW_SYNC] Found ${mismatches.length} workflow state mismatches\n`);
  
  if (mismatches.length === 0) {
    console.log('[WORKFLOW_SYNC] No mismatches found - all workflows are in sync ✓');
    return [];
  }
  
  const results: Array<{ applicationId: number; from: string; to: string }> = [];
  
  for (const mismatch of mismatches) {
    try {
      const result = await syncWorkflowForApplication(mismatch.applicationId);
      results.push(result);
    } catch (err) {
      console.error(`[WORKFLOW_SYNC] Failed to sync app ${mismatch.applicationId}:`, err);
      results.push({
        applicationId: mismatch.applicationId,
        from: mismatch.workflowState,
        to: 'FAILED'
      });
    }
  }
  
  console.log(`\n[WORKFLOW_SYNC] Summary:`);
  console.log(`  Total mismatches: ${mismatches.length}`);
  console.log(`  Successfully fixed: ${results.filter(r => r.to !== 'FAILED').length}`);
  console.log(`  Failed: ${results.filter(r => r.to === 'FAILED').length}\n`);
  
  return results;
}

/**
 * Main execution function
 */
async function main() {
  const args = process.argv.slice(2);
  const appIdArg = args.find(arg => arg.startsWith('--app-id='));
  const detectOnlyArg = args.includes('--detect-only');
  
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    
    if (detectOnlyArg) {
      // Just detect and report mismatches
      console.log('\n=== WORKFLOW STATE MISMATCH DETECTION ===\n');
      const mismatches = await detectWorkflowMismatches();
      
      if (mismatches.length === 0) {
        console.log('✓ No workflow state mismatches found!\n');
      } else {
        console.log(`Found ${mismatches.length} workflow state mismatch(es):\n`);
        console.table(mismatches.map(m => ({
          'App ID': m.applicationId,
          'DB Status': m.appStatus,
          'Workflow State': m.workflowState,
          'Product': m.productKey,
          'Submitted': m.submittedAt ? new Date(m.submittedAt).toISOString().split('T')[0] : 'N/A'
        })));
        console.log('\nRun without --detect-only to fix these mismatches.\n');
      }
    } else if (appIdArg) {
      // Fix specific application
      const appIdValue = appIdArg.split('=')[1];
      if (!appIdValue) {
        throw new Error('Invalid --app-id argument format. Use: --app-id=305');
      }
      const appId = parseInt(appIdValue);
      console.log(`\n=== FIXING APPLICATION ${appId} ===\n`);
      
      const result = await syncWorkflowForApplication(appId);
      
      if (result.from === 'N/A') {
        console.log(`\n✓ Application ${appId} is already in sync (no mismatch found)\n`);
      } else {
        console.log(`\n✓ Successfully synced application ${appId}: ${result.from} → ${result.to}\n`);
      }
    } else {
      // Fix all mismatches
      console.log('\n=== FIXING ALL WORKFLOW STATE MISMATCHES ===\n');
      await syncAllMismatchedWorkflows();
    }
    
    await AppDataSource.destroy();
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Error:', err);
    await AppDataSource.destroy();
    process.exit(1);
  }
}

// Export functions for use in other modules
export { detectWorkflowMismatches, syncWorkflowForApplication, syncAllMismatchedWorkflows };

// Run if called directly
if (require.main === module) {
  main();
}
