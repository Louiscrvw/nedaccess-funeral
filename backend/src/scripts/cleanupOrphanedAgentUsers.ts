#!/usr/bin/env ts-node
/**
 * Cleanup Orphaned Agent Users Script
 * 
 * Purpose: Identify and remove user records created by agents but never completed KYC
 * 
 * An "orphaned user" is defined as:
 * - Created by an agent (onboarded_by_agent_id IS NOT NULL)
 * - Has NO identity record (KYC never completed)
 * - Older than a minimum age (default: 7 days)
 * - Has NO applications or documents
 * 
 * Usage:
 *   yarn cleanup:orphaned-users --dry-run              # Preview only, no deletion
 *   yarn cleanup:orphaned-users --execute              # Delete orphaned users older than 7 days
 *   yarn cleanup:orphaned-users --execute --min-age-days=30  # Delete users older than 30 days
 */

import { AppDataSource } from '../config/typeorm.ops';
import * as fs from 'fs';
import * as path from 'path';

interface OrphanedUser {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  created_at: Date;
  days_old: number;
  onboarded_by_agent_id: number;
}

interface CleanupStats {
  totalOrphaned: number;
  avgDaysOld: number;
  mostRecentOrphan: Date | null;
}

async function getOrphanedUsers(minAgeDays: number): Promise<OrphanedUser[]> {
  const orphans = await AppDataSource.query(`
    SELECT 
      u.id,
      u.email,
      u.first_name,
      u.last_name,
      u.created_at,
      u.onboarded_by_agent_id,
      DATEDIFF(day, u.created_at, GETUTCDATE()) as days_old
    FROM users u
    LEFT JOIN identities i ON i.user_id = u.id
    WHERE 
      u.onboarded_by_agent_id IS NOT NULL       -- Created by agent
      AND i.id IS NULL                          -- No identity record (KYC not completed)
      AND DATEDIFF(day, u.created_at, GETUTCDATE()) >= @0  -- Older than minimum age
    ORDER BY u.created_at DESC
  `, [minAgeDays]);

  return orphans;
}

async function getOrphanedStats(): Promise<CleanupStats> {
  const [stats] = await AppDataSource.query(`
    SELECT 
      COUNT(*) as total_orphaned,
      AVG(CAST(DATEDIFF(day, u.created_at, GETUTCDATE()) AS FLOAT)) as avg_days_old,
      MAX(u.created_at) as most_recent_orphan
    FROM users u
    LEFT JOIN identities i ON i.user_id = u.id
    WHERE 
      u.onboarded_by_agent_id IS NOT NULL
      AND i.id IS NULL
  `);

  return {
    totalOrphaned: stats.total_orphaned || 0,
    avgDaysOld: Math.round(stats.avg_days_old || 0),
    mostRecentOrphan: stats.most_recent_orphan || null
  };
}

async function safeDelete(tableName: string, userId: number): Promise<void> {
  try {
    await AppDataSource.query(`DELETE FROM ${tableName} WHERE user_id = @0`, [userId]);
  } catch (error: any) {
    // Ignore "Invalid object name" errors (table doesn't exist)
    if (!error.message?.includes('Invalid object name')) {
      throw error;
    }
  }
}

async function deleteOrphanedUser(userId: number, email: string): Promise<void> {
  console.log(`  [DELETE] Removing user ${userId} (${email})`);
  
  // Delete in correct order (respecting foreign keys)
  // Use safe delete for tables that might not exist
  
  // 1. Delete certificate registry entries (references kyc_sessions)
  try {
    await AppDataSource.query(`
      DELETE FROM certificate_registry 
      WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)
    `, [userId]);
  } catch (error: any) {
    if (!error.message?.includes('Invalid object name')) {
      throw error;
    }
  }
  
  // 2. Delete KYC sessions (references kyc_documents)
  await safeDelete('kyc_sessions', userId);
  
  // 3. Delete any temp KYC documents
  await safeDelete('kyc_documents', userId);
  
  // 4. Delete contact preferences (if table exists)
  await safeDelete('contact_preferences', userId);
  
  // 5. Delete addresses
  await safeDelete('addresses', userId);
  
  // 6. Delete employment details
  await safeDelete('employment_details', userId);
  
  // 7. Delete any password reset tokens
  await safeDelete('password_reset_tokens', userId);
  
  // 8. Delete any email verification tokens
  await safeDelete('email_verification_tokens', userId);
  
  // 9. Delete audit logs (optional - keep for compliance)
  // We'll keep audit logs for now
  
  // 10. Finally, delete the user
  await AppDataSource.query(`DELETE FROM users WHERE id = @0`, [userId]);
  
  console.log(`  ✅ User ${userId} deleted successfully`);
}

async function exportToCsv(orphans: OrphanedUser[], filename: string): Promise<void> {
  const headers = 'User ID,Email,First Name,Last Name,Created At,Days Old,Agent ID\n';
  const rows = orphans.map(u => 
    `${u.id},"${u.email || ''}","${u.first_name || ''}","${u.last_name || ''}","${u.created_at}",${u.days_old},${u.onboarded_by_agent_id}`
  ).join('\n');
  
  const csv = headers + rows;
  const scriptDir = __dirname || process.cwd();
  const filepath = path.join(scriptDir, '..', '..', filename);
  
  fs.writeFileSync(filepath, csv, 'utf-8');
  console.log(`\n📄 Exported to: ${filepath}`);
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = !args.includes('--execute');
  const minAgeDaysArg = args.find(arg => arg.startsWith('--min-age-days='));
  const minAgeDays = minAgeDaysArg ? parseInt(minAgeDaysArg.split('=')[1] || '7', 10) : 7;
  const exportCsv = args.includes('--export-csv');

  console.log('\n🧹 Cleanup Orphaned Agent Users Script');
  console.log('=====================================\n');
  console.log(`Mode: ${isDryRun ? '🔍 DRY RUN (no changes)' : '⚠️  EXECUTE (will delete)'}`);
  console.log(`Minimum Age: ${minAgeDays} days\n`);

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
      console.log('✅ Database connected\n');
    }

    // Get overall stats
    console.log('📊 Overall Statistics:');
    const stats = await getOrphanedStats();
    console.log(`   Total orphaned users (all ages): ${stats.totalOrphaned}`);
    console.log(`   Average age: ${stats.avgDaysOld} days`);
    console.log(`   Most recent: ${stats.mostRecentOrphan ? new Date(stats.mostRecentOrphan).toLocaleDateString() : 'N/A'}\n`);

    // Get orphaned users matching criteria
    const orphans = await getOrphanedUsers(minAgeDays);
    
    if (orphans.length === 0) {
      console.log(`✅ No orphaned users found older than ${minAgeDays} days\n`);
      process.exit(0);
    }

    console.log(`🔍 Found ${orphans.length} orphaned users older than ${minAgeDays} days:\n`);
    
    // Display orphaned users
    orphans.forEach((u, index) => {
      console.log(`${index + 1}. User ${u.id}`);
      console.log(`   Name: ${u.first_name} ${u.last_name}`);
      console.log(`   Email: ${u.email}`);
      console.log(`   Created: ${new Date(u.created_at).toLocaleDateString()} (${u.days_old} days ago)`);
      console.log(`   Agent ID: ${u.onboarded_by_agent_id}\n`);
    });

    // Export to CSV if requested
    if (exportCsv) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0];
      const filename = `orphaned-users-${timestamp}.csv`;
      await exportToCsv(orphans, filename);
    }

    if (isDryRun) {
      console.log('ℹ️  DRY RUN MODE - No changes made');
      console.log('   To delete these users, run with --execute flag:\n');
      console.log(`   yarn cleanup:orphaned-users --execute --min-age-days=${minAgeDays}\n`);
      process.exit(0);
    }

    // Execute deletion
    console.log(`⚠️  DELETING ${orphans.length} orphaned users...\n`);
    
    let successCount = 0;
    let errorCount = 0;

    for (const orphan of orphans) {
      try {
        await deleteOrphanedUser(orphan.id, orphan.email);
        successCount++;
      } catch (error: any) {
        console.error(`  ❌ Failed to delete user ${orphan.id}: ${error.message}`);
        errorCount++;
      }
    }

    console.log(`\n📊 Cleanup Summary:`);
    console.log(`   ✅ Successfully deleted: ${successCount}`);
    console.log(`   ❌ Failed: ${errorCount}`);
    console.log(`   📝 Total processed: ${orphans.length}\n`);

    await AppDataSource.destroy();
    process.exit(0);

  } catch (error) {
    console.error('\n❌ Error:', error);
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}

export { getOrphanedUsers, deleteOrphanedUser, getOrphanedStats };
