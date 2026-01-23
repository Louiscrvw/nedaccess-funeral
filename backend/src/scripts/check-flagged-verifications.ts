/**
 * Check Script: View all flagged applications without making changes
 * 
 * This script shows which applications would be affected by the migration.
 * 
 * Usage:
 *   yarn ts-node src/scripts/check-flagged-verifications.ts
 */

import { AppDataSource } from '../config/typeorm.ops';

interface FlaggedApplication {
  application_id: number;
  status: string;
  product_key: string;
  product_name: string;
  user_email: string;
  user_name: string;
  agent_email: string | null;
  agent_name: string | null;
  declared_income: number;
  extracted_average: number;
  variance_percent: number;
  flags: string;
  created_at: string;
  updated_at: string;
}

async function main() {
  console.log('\n🔍 Checking for flagged applications...\n');

  try {
    // Initialize database connection
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Find all applications with flagged income verifications
    // Check both income_verifications table AND application_answers for verification.status
    const flaggedApps = await AppDataSource.query<FlaggedApplication[]>(
      `SELECT 
        a.id as application_id,
        wi.current_state as status,
        p.key_slug as product_key,
        p.name as product_name,
        u.email as user_email,
        CONCAT(u.first_name, ' ', u.last_name) as user_name,
        au.email as agent_email,
        CONCAT(au.first_name, ' ', au.last_name) as agent_name,
        iv.declared_income,
        iv.extracted_average,
        iv.variance_percent,
        COALESCE(aa_flags.field_value, iv.flags) as flags,
        a.created_at,
        a.updated_at
       FROM income_verifications iv
       JOIN applications a ON a.id = iv.application_id
       JOIN products p ON p.id = a.product_id
       JOIN users u ON u.id = a.user_id
       JOIN workflow_instances wi ON wi.application_id = a.id
       LEFT JOIN users au ON au.id = a.created_by_agent_id
       LEFT JOIN application_answers aa_flags ON aa_flags.application_id = a.id 
         AND aa_flags.field_key = 'verification.flags'
       WHERE iv.status = 'FLAGGED'
       AND wi.current_state != 'PENDING_CORRECTION'
       AND p.key_slug = 'personal_loan'
       ORDER BY a.id DESC`
    );

    if (flaggedApps.length === 0) {
      console.log('✅ No flagged applications found.\n');
      console.log('All income verifications are either:');
      console.log('  • Passing verification checks');
      console.log('  • Already in PENDING_CORRECTION state');
      console.log('  • Not Personal Loan applications\n');
      return;
    }

    console.log(`📋 Found ${flaggedApps.length} flagged application(s):\n`);
    console.log('='.repeat(100));

    flaggedApps.forEach((app, idx) => {
      const isAgent = app.agent_email !== null;
      const recipient = isAgent 
        ? `${app.agent_name} (${app.agent_email})` 
        : `${app.user_name} (${app.user_email})`;
      
      let flags: string[] = [];
      try {
        flags = app.flags ? JSON.parse(app.flags) : [];
      } catch (err) {
        flags = ['Unable to parse flags'];
      }

      console.log(`\n${idx + 1}. Application #${app.application_id}`);
      console.log(`   Product:        ${app.product_name} (${app.product_key})`);
      console.log(`   Current Status: ${app.status} → Will transition to: PENDING_CORRECTION`);
      console.log(`   Type:           ${isAgent ? '👤 Agent-initiated' : '👥 User-initiated'}`);
      console.log(`   Recipient:      ${recipient}`);
      console.log(`   Created:        ${new Date(app.created_at).toLocaleString()}`);
      console.log(`   Updated:        ${new Date(app.updated_at).toLocaleString()}`);
      console.log(`\n   Income Details:`);
      console.log(`     Declared:     N$ ${Number(app.declared_income || 0).toLocaleString('en-NA', { minimumFractionDigits: 2 })}`);
      console.log(`     Extracted:    N$ ${Number(app.extracted_average || 0).toLocaleString('en-NA', { minimumFractionDigits: 2 })}`);
      console.log(`     Variance:     ${Number(app.variance_percent || 0).toFixed(1)}%`);
      console.log(`\n   Flags (${flags.length}):`);
      flags.forEach((flag, i) => {
        console.log(`     ${i + 1}. ${flag}`);
      });
      console.log('\n' + '-'.repeat(100));
    });

    console.log('\n' + '='.repeat(100));
    console.log('📊 Summary:');
    console.log('='.repeat(100));
    console.log(`Total flagged applications:  ${flaggedApps.length}`);
    console.log(`User-initiated:              ${flaggedApps.filter(a => !a.agent_email).length}`);
    console.log(`Agent-initiated:             ${flaggedApps.filter(a => a.agent_email).length}`);
    console.log('='.repeat(100));

    console.log('\n📝 Next Steps:\n');
    console.log('To migrate these applications to PENDING_CORRECTION state, run:');
    console.log('\n   yarn ts-node src/scripts/migrate-flagged-verifications.ts\n');
    console.log('To also send email notifications, add the --send-emails flag:');
    console.log('\n   yarn ts-node src/scripts/migrate-flagged-verifications.ts --send-emails\n');

  } catch (error) {
    console.error('\n❌ Check failed:', error);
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
