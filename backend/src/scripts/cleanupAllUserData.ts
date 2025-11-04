import { AppDataSource } from '../config/typeorm.ops';

interface CleanupOptions {
  keepAdmins?: boolean;
  keepAgents?: boolean;
  keepOps?: boolean;
  dryRun?: boolean;
}

async function cleanupAllUserData(options: CleanupOptions = {}): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  
  if (!options.dryRun) {
    await qr.startTransaction();
  }

  try {
    console.log('🧹 Starting database cleanup...\n');
    
    if (options.dryRun) {
      console.log('⚠️  DRY RUN MODE - No data will be deleted\n');
    }

    // Delete in reverse foreign key order to avoid constraint violations
    const tables = [
      'workflow_events',
      'workflow_instances',
      'application_documents',
      'application_section_answers',
      'application_answers',
      'applications',
      'agent_application_answers',
      'agent_applications',
      'agent_clients',
      'kyc_reviews',
      'document_ocr',
      'risk_events',
      'identities', // Must be before kyc_sessions (FK: kyc_session_id)
      'contact_details',
      'addresses',
      'employment_details',
      'selfie_comparisons',
      'kyc_sessions', // Must be before kyc_documents (FK: id_back_doc_id, etc.)
      'kyc_documents',
      'user_profiles',
      'notification_deliveries',
      'notifications'
    ];

    // Get counts before deletion
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const result = await qr.query(`SELECT COUNT(*) as count FROM ${table}`);
      counts[table] = result[0].count;
    }

    // Delete from each table
    for (const table of tables) {
      const count = counts[table] ?? 0;
      if (count > 0) {
        console.log(`   Deleting ${count} rows from ${table}...`);
        if (!options.dryRun) {
          await qr.query(`DELETE FROM ${table}`);
        }
      } else {
        console.log(`   ✓ ${table} is already empty`);
      }
    }

    // Handle users table with optional filters
    // First, NULL out self-referencing FK (onboarded_by_agent_id) to avoid constraint issues
    console.log('   Clearing self-referencing foreign keys in users table...');
    if (!options.dryRun) {
      await qr.query('UPDATE users SET onboarded_by_agent_id = NULL');
    }
    
    let userWhereClause = '1=1';
    const rolesToKeep: string[] = [];
    
    if (options.keepAdmins) {
      rolesToKeep.push('admin');
    }
    if (options.keepAgents) {
      rolesToKeep.push('agent');
    }
    if (options.keepOps) {
      rolesToKeep.push('ops');
    }

    if (rolesToKeep.length > 0) {
      // Build condition to exclude users with any of the roles to keep
      const roleConditions = rolesToKeep.map((_, idx) => `roles NOT LIKE @${idx}`).join(' AND ');
      userWhereClause = roleConditions;
      
      const [totalUsers] = await qr.query('SELECT COUNT(*) as count FROM users');
      const usersToDelete = await qr.query(
        `SELECT COUNT(*) as count FROM users WHERE ${userWhereClause}`,
        rolesToKeep.map(role => `%${role}%`)
      );
      const usersToKeep = totalUsers.count - usersToDelete[0].count;
      
      console.log(`   Deleting ${usersToDelete[0].count} users (keeping ${usersToKeep} with roles: ${rolesToKeep.join(', ')})...`);
      
      if (!options.dryRun) {
        await qr.query(
          `DELETE FROM users WHERE ${userWhereClause}`,
          rolesToKeep.map(role => `%${role}%`)
        );
      }
    } else {
      const [totalUsers] = await qr.query('SELECT COUNT(*) as count FROM users');
      console.log(`   Deleting ALL ${totalUsers.count} users...`);
      
      if (!options.dryRun) {
        await qr.query('DELETE FROM users');
      }
    }

    if (!options.dryRun) {
      await qr.commitTransaction();
      console.log('\n✅ Database cleanup complete!');
    } else {
      console.log('\n✅ Dry run complete - no data was deleted');
    }
    
    // Show summary
    console.log('\n📊 Summary:');
    let totalRowsDeleted = Object.values(counts).reduce((a, b) => a + b, 0);
    if (rolesToKeep.length > 0) {
      const usersToDelete = await qr.query(
        `SELECT COUNT(*) as count FROM users WHERE ${userWhereClause}`,
        rolesToKeep.map(role => `%${role}%`)
      );
      totalRowsDeleted += usersToDelete[0].count;
    } else {
      const [totalUsers] = await qr.query('SELECT COUNT(*) as count FROM users');
      totalRowsDeleted += totalUsers.count;
    }
    console.log(`   Total rows deleted: ${totalRowsDeleted}`);
    
  } catch (err) {
    if (!options.dryRun) {
      await qr.rollbackTransaction();
    }
    console.error('\n❌ Database cleanup failed:', err);
    throw err;
  } finally {
    await qr.release();
    await AppDataSource.destroy();
  }
}

// CLI execution
const args = process.argv.slice(2);
const options: CleanupOptions = {};

if (args.includes('--keep-admins')) {
  options.keepAdmins = true;
}
if (args.includes('--keep-agents')) {
  options.keepAgents = true;
}
if (args.includes('--keep-ops')) {
  options.keepOps = true;
}
if (args.includes('--dry-run')) {
  options.dryRun = true;
}

if (args.includes('--help') || args.includes('-h')) {
  console.log(`
Database Cleanup Script

Usage:
  yarn cleanup:users [options]

Options:
  --keep-admins    Keep users with 'admin' role
  --keep-agents    Keep users with 'agent' role
  --keep-ops       Keep users with 'ops' role
  --dry-run        Show what would be deleted without actually deleting
  --help, -h       Show this help message

Examples:
  yarn cleanup:users                              # Delete ALL users and data
  yarn cleanup:users --keep-admins                # Keep admin users only
  yarn cleanup:users --keep-admins --keep-agents  # Keep admin and agent users
  yarn cleanup:users --dry-run                    # Preview what would be deleted
`);
  process.exit(0);
}

cleanupAllUserData(options).catch((err) => {
  console.error(err);
  process.exit(1);
});

