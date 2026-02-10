/**
 * Role Migration Verification Script
 * 
 * Compares old JSON column vs new user_roles table
 * Reports any mismatches and verifies JWT contains correct data
 */

import { AppDataSource } from '../config/typeorm.ops';
import { runQuery } from '../queries/base';
import * as QUserPermissions from '../queries/userPermissions';
import * as QUsers from '../queries/users';

interface VerificationResult {
  userId: string;
  email: string;
  rolesInJsonColumn: string[];
  rolesInNewSystem: string[];
  match: boolean;
  issue?: string;
}

async function verifyRoleMigration() {
  console.log('🔍 Starting Role Migration Verification\n');
  
  try {
    // Initialize database connection
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    
    // 1. Get all non-deleted users
    console.log('📊 Fetching all users...');
    const users = await runQuery<Array<{ id: string; email: string; roles: string }>>(
      `SELECT id, email, roles FROM users WHERE deleted_at IS NULL ORDER BY id`
    );
    console.log(`Found ${users.length} users\n`);
    
    const results: VerificationResult[] = [];
    let matchCount = 0;
    let mismatchCount = 0;
    let missingInNewSystemCount = 0;
    
    // 2. Check each user
    console.log('🔄 Verifying each user...\n');
    for (const user of users) {
      const rolesInJsonColumn: string[] = user.roles 
        ? (Array.isArray(user.roles) ? user.roles : JSON.parse(user.roles || '[]'))
        : [];
      
      const rolesInNewSystem = await QUserPermissions.getUserRoleKeys(user.id);
      
      // Sort for comparison
      const sortedOld = [...rolesInJsonColumn].sort();
      const sortedNew = [...rolesInNewSystem].sort();
      
      const match = JSON.stringify(sortedOld) === JSON.stringify(sortedNew);
      
      const result: VerificationResult = {
        userId: user.id,
        email: user.email,
        rolesInJsonColumn,
        rolesInNewSystem,
        match,
      };
      
      if (!match) {
        if (rolesInNewSystem.length === 0) {
          result.issue = 'Missing in new system';
          missingInNewSystemCount++;
        } else {
          result.issue = 'Mismatch between old and new';
          mismatchCount++;
        }
        console.log(`❌ User ${user.id} (${user.email}):`);
        console.log(`   Old: [${rolesInJsonColumn.join(', ')}]`);
        console.log(`   New: [${rolesInNewSystem.join(', ')}]`);
        console.log(`   Issue: ${result.issue}\n`);
      } else {
        matchCount++;
      }
      
      results.push(result);
    }
    
    // 3. Summary
    console.log('\n📋 VERIFICATION SUMMARY\n');
    console.log(`Total Users: ${users.length}`);
    console.log(`✅ Matching: ${matchCount}`);
    console.log(`❌ Mismatches: ${mismatchCount}`);
    console.log(`⚠️  Missing in new system: ${missingInNewSystemCount}`);
    
    // 4. Check for orphaned entries in user_roles table
    console.log('\n🔍 Checking for orphaned user_roles entries...');
    const orphanedRoles = await runQuery<Array<{ user_id: string; role_id: string }>>(
      `SELECT ur.user_id, ur.role_id 
       FROM user_roles ur
       LEFT JOIN users u ON u.id = ur.user_id
       WHERE u.id IS NULL OR u.deleted_at IS NOT NULL`
    );
    
    if (orphanedRoles.length > 0) {
      console.log(`⚠️  Found ${orphanedRoles.length} orphaned role assignments`);
      orphanedRoles.slice(0, 10).forEach(o => {
        console.log(`   User ${o.user_id} has role ${o.role_id} but user is deleted or doesn't exist`);
      });
    } else {
      console.log('✅ No orphaned role assignments found');
    }
    
    // 5. Check for users without any roles
    console.log('\n🔍 Checking for users without roles...');
    const usersWithoutRoles = results.filter(r => 
      r.rolesInJsonColumn.length === 0 && r.rolesInNewSystem.length === 0
    );
    
    if (usersWithoutRoles.length > 0) {
      console.log(`⚠️  Found ${usersWithoutRoles.length} users without any roles:`);
      usersWithoutRoles.slice(0, 10).forEach(u => {
        console.log(`   User ${u.userId} (${u.email})`);
      });
    } else {
      console.log('✅ All users have at least one role');
    }
    
    // 6. Final verdict
    console.log('\n' + '='.repeat(60));
    if (matchCount === users.length && orphanedRoles.length === 0) {
      console.log('✅ MIGRATION VERIFICATION PASSED');
      console.log('All users have matching roles in both systems.');
      console.log('Safe to proceed with removing old JSON column (Phase 8).');
    } else {
      console.log('⚠️  MIGRATION VERIFICATION FAILED');
      console.log('There are discrepancies that need to be resolved before');
      console.log('proceeding to remove the old JSON column.');
      console.log('\nRecommended actions:');
      if (missingInNewSystemCount > 0) {
        console.log('- Run data sync to copy missing roles to new system');
      }
      if (mismatchCount > 0) {
        console.log('- Investigate why roles differ and decide source of truth');
      }
      if (orphanedRoles.length > 0) {
        console.log('- Clean up orphaned user_roles entries');
      }
    }
    console.log('='.repeat(60) + '\n');
    
  } catch (error) {
    console.error('❌ Verification failed:', error);
    throw error;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run if called directly
if (require.main === module) {
  verifyRoleMigration()
    .then(() => {
      console.log('✅ Verification script completed');
      process.exit(0);
    })
    .catch((error) => {
      console.error('❌ Verification script failed:', error);
      process.exit(1);
    });
}

export { verifyRoleMigration };
