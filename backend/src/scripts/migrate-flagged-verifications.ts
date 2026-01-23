/**
 * Migration Script: Transition existing flagged applications to PENDING_CORRECTION state
 * 
 * This script:
 * 1. Finds all applications with verification.status = 'FLAGGED'
 * 2. Transitions them to PENDING_CORRECTION workflow state
 * 3. Optionally sends notification emails
 * 
 * Usage:
 *   yarn ts-node src/scripts/migrate-flagged-verifications.ts [--send-emails]
 */

import { AppDataSource } from '../config/typeorm.ops';
import { attemptAutoTransition } from '../services/workflow';
import { sendIncomeVerificationFlaggedEmail } from '../services/emailTemplates';
import { isAgentInitiatedApplication } from '../queries/applications';

interface FlaggedApplication {
  application_id: number;
  field_value: string; // JSON stringified flags array
  status: string;
  product_key: string;
  created_by_agent_id: number | null;
}

async function main() {
  const sendEmails = process.argv.includes('--send-emails');
  
  console.log('\n🔍 Starting migration of flagged verifications...\n');
  console.log(`📧 Email notifications: ${sendEmails ? 'ENABLED' : 'DISABLED'}`);
  console.log('   (Use --send-emails flag to enable email notifications)\n');

  try {
    // Initialize database connection
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
      console.log('✅ Database connected\n');
    }

    // Find all applications with flagged income verifications
    // Check income_verifications table directly (more reliable than application_answers)
    const flaggedApps = await AppDataSource.query<FlaggedApplication[]>(
      `SELECT 
        iv.application_id,
        iv.flags as field_value,
        wi.current_state as status,
        p.key_slug as product_key,
        a.created_by_agent_id
       FROM income_verifications iv
       JOIN applications a ON a.id = iv.application_id
       JOIN products p ON p.id = a.product_id
       JOIN workflow_instances wi ON wi.application_id = a.id
       WHERE iv.status = 'FLAGGED'
       AND wi.current_state != 'PENDING_CORRECTION'
       AND p.key_slug = 'personal_loan'
       ORDER BY iv.application_id`
    );

    if (flaggedApps.length === 0) {
      console.log('✅ No flagged applications found that need migration.\n');
      return;
    }

    console.log(`📋 Found ${flaggedApps.length} flagged application(s) to migrate:\n`);
    
    // Display applications that will be migrated
    flaggedApps.forEach((app, idx) => {
      const isAgent = app.created_by_agent_id !== null;
      console.log(`   ${idx + 1}. Application #${app.application_id} (${app.status} → PENDING_CORRECTION) - ${isAgent ? 'Agent-initiated' : 'User-initiated'}`);
    });
    
    console.log('\n⏳ Starting migration...\n');

    let successCount = 0;
    let errorCount = 0;
    const errors: Array<{ appId: number; error: string }> = [];

    for (const app of flaggedApps) {
      try {
        console.log(`   Processing application #${app.application_id}...`);
        
        // First, ensure verification.status is stored in application_answers
        const { upsertApplicationAnswer } = await import('../queries/applicationAnswers');
        await upsertApplicationAnswer(app.application_id, 'verification.status', 'FLAGGED');
        
        // Store flags if we have them
        if (app.field_value) {
          await upsertApplicationAnswer(app.application_id, 'verification.flags', app.field_value);
        }
        
        // Manually transition to PENDING_CORRECTION
        // Use transitionWorkflow with 'to' parameter to force the transition
        // System actor needs admin role to bypass workflow restrictions
        const { transitionWorkflow } = await import('../services/workflow');
        
        await transitionWorkflow({
          productKey: app.product_key,
          applicationId: app.application_id,
          actorId: 'system',
          actorRoles: ['admin', 'ops'], // System migrations bypass role restrictions
          to: 'PENDING_CORRECTION'
        });

        console.log(`   ✅ Transitioned #${app.application_id} from ${app.status} to PENDING_CORRECTION`);
        successCount++;

        // Send email notification if enabled
        if (sendEmails) {
            try {
              // Get verification details for email
              const verificationDetails = await AppDataSource.query(
                `SELECT 
                  iv.status,
                  iv.declared_income,
                  iv.extracted_average,
                  iv.variance_percent,
                  aa.field_value as flags
                 FROM income_verifications iv
                 LEFT JOIN application_answers aa ON aa.application_id = iv.application_id 
                   AND aa.field_key = 'verification.flags'
                 WHERE iv.application_id = @0
                 ORDER BY iv.created_at DESC`,
                [app.application_id]
              );

              if (verificationDetails.length > 0) {
                const details = verificationDetails[0];
                let flags: string[] = [];
                
                try {
                  flags = details.flags ? JSON.parse(details.flags) : [];
                } catch (err) {
                  console.warn(`   ⚠️  Could not parse flags for #${app.application_id}`);
                }

                const isAgentApp = await isAgentInitiatedApplication(app.application_id);

                await sendIncomeVerificationFlaggedEmail({
                  applicationId: app.application_id,
                  isAgentApplication: isAgentApp,
                  flags,
                  declaredIncome: Number(details.declared_income) || 0,
                  extractedAverage: Number(details.extracted_average) || 0,
                  variancePercent: Number(details.variance_percent) || 0
                });

                console.log(`   📧 Email sent for #${app.application_id}`);
            }
          } catch (emailErr) {
            console.warn(`   ⚠️  Email failed for #${app.application_id}: ${emailErr instanceof Error ? emailErr.message : String(emailErr)}`);
            // Don't count email failures as migration errors
          }
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        console.error(`   ❌ Failed to migrate #${app.application_id}: ${errorMsg}`);
        errors.push({ appId: app.application_id, error: errorMsg });
        errorCount++;
      }
    }

    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('📊 Migration Summary:');
    console.log('='.repeat(60));
    console.log(`Total applications found:    ${flaggedApps.length}`);
    console.log(`Successfully migrated:       ${successCount}`);
    console.log(`Errors:                      ${errorCount}`);
    console.log('='.repeat(60));

    if (errors.length > 0) {
      console.log('\n❌ Errors encountered:\n');
      errors.forEach(({ appId, error }) => {
        console.log(`   Application #${appId}: ${error}`);
      });
    }

    if (successCount > 0) {
      console.log('\n✅ Migration completed successfully!');
      console.log('\nNext steps:');
      console.log('   1. Users/agents will see correction banners on their application pages');
      console.log('   2. They can click "Edit Application" to make corrections');
      console.log('   3. Upon resubmission, OCR and verification will run again');
      if (!sendEmails) {
        console.log('\n💡 Tip: Run again with --send-emails flag to notify users/agents');
      }
    }

    console.log('\n');

  } catch (error) {
    console.error('\n❌ Migration failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run the script
main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
