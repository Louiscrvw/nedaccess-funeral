#!/usr/bin/env ts-node

/**
 * AWS Credentials Diagnostic Script
 * 
 * This script checks the state of AWS credentials in the database
 * and helps activate them if they exist but are inactive.
 * 
 * Usage:
 *   yarn ts-node src/scripts/checkAwsCredentials.ts
 *   yarn ts-node src/scripts/checkAwsCredentials.ts --activate <name>
 */

import { AppDataSource } from '../config/typeorm.ops';

interface AwsCredentialRow {
  id: string;
  name: string;
  access_key_id: string;
  region: string;
  service: string;
  is_active: number;
  created_at: Date;
  rotated_at: Date | null;
}

async function checkAwsCredentials() {
  try {
    console.log('🔍 Checking AWS credentials in database...\n');
    
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Get all credentials
    const allCreds = await AppDataSource.query<AwsCredentialRow[]>(
      'SELECT id, name, access_key_id, region, service, is_active, created_at, rotated_at FROM aws_credentials ORDER BY created_at DESC'
    );

    if (allCreds.length === 0) {
      console.log('❌ No AWS credentials found in database');
      console.log('\n💡 To add credentials, use one of these methods:');
      console.log('   1. Admin UI: POST /admin/aws/credentials');
      console.log('   2. Migration script: yarn ts-node src/scripts/migrateAwsCredentials.ts');
      console.log('   3. Manual SQL:');
      console.log('      INSERT INTO aws_credentials (name, access_key_id, secret_access_key, region, service, is_active)');
      console.log('      VALUES (\'main\', \'YOUR_ACCESS_KEY\', \'ENCRYPTED_SECRET\', \'us-east-1\', \'general\', 1);');
      process.exit(1);
    }

    console.log(`📋 Found ${allCreds.length} credential(s):\n`);

    // Display all credentials
    for (const cred of allCreds) {
      const status = cred.is_active ? '✅ ACTIVE' : '❌ INACTIVE';
      const keyPreview = `${cred.access_key_id.substring(0, 8)}...`;
      
      console.log(`${status}`);
      console.log(`  ID:          ${cred.id}`);
      console.log(`  Name:        ${cred.name || '(unnamed)'}`);
      console.log(`  Access Key:  ${keyPreview}`);
      console.log(`  Region:      ${cred.region}`);
      console.log(`  Service:     ${cred.service || 'general'}`);
      console.log(`  Created:     ${cred.created_at}`);
      console.log(`  Last Rotated: ${cred.rotated_at || 'Never'}`);
      console.log('');
    }

    // Check active credentials
    const activeCreds = allCreds.filter(c => c.is_active === 1);
    
    if (activeCreds.length === 0) {
      console.log('⚠️  WARNING: No credentials are marked as active!');
      console.log('   This is why you\'re seeing "No active AWS credentials found" in the logs.\n');
      
      if (allCreds.length === 1 && allCreds[0]) {
        console.log(`💡 You have exactly one credential. To activate it, run:`);
        console.log(`   yarn ts-node src/scripts/checkAwsCredentials.ts --activate "${allCreds[0].name || allCreds[0].id}"\n`);
      } else {
        console.log(`💡 To activate a credential, run:`);
        console.log(`   yarn ts-node src/scripts/checkAwsCredentials.ts --activate <name>\n`);
        console.log(`   Available names:`);
        allCreds.forEach(c => console.log(`   - ${c.name || c.id}`));
        console.log('');
      }
      process.exit(1);
    }

    if (activeCreds.length > 1) {
      console.log(`⚠️  WARNING: Multiple credentials are marked as active (${activeCreds.length})`);
      console.log('   Only the most recently rotated one will be used.\n');
    }

    const activeCred = activeCreds[0];
    if (!activeCred) {
      console.log('❌ No active credential found');
      await AppDataSource.destroy();
      process.exit(1);
    }
    console.log(`✅ Active credential: ${activeCred.name || activeCred.id}`);
    console.log(`   Region: ${activeCred.region || 'N/A'}`);
    console.log(`   Access Key: ${activeCred.access_key_id ? activeCred.access_key_id.substring(0, 8) + '...' : 'N/A'}\n`);

    await AppDataSource.destroy();
    process.exit(0);

  } catch (error) {
    console.error('❌ Error checking AWS credentials:', error);
    process.exit(1);
  }
}

async function activateCredential(nameOrId: string) {
  try {
    console.log(`🔄 Activating credential: ${nameOrId}\n`);
    
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Find the credential
    const creds = await AppDataSource.query(
      'SELECT TOP 1 id, name, access_key_id, region FROM aws_credentials WHERE name=@0 OR id=@0',
      [nameOrId]
    );

    if (creds.length === 0) {
      console.log(`❌ Credential not found: ${nameOrId}`);
      console.log('\n💡 Run without --activate to see all available credentials');
      process.exit(1);
    }

    const cred = creds[0];

    // Deactivate all credentials
    await AppDataSource.query('UPDATE aws_credentials SET is_active=0');
    console.log('   ✓ Deactivated all existing credentials');

    // Activate the selected one
    await AppDataSource.query(
      'UPDATE aws_credentials SET is_active=1, rotated_at=GETUTCDATE() WHERE id=@0',
      [cred.id]
    );
    console.log(`   ✓ Activated credential: ${cred.name || cred.id}`);

    console.log('\n✅ Credential activated successfully!');
    console.log(`   Name:        ${cred.name || '(unnamed)'}`);
    console.log(`   Access Key:  ${cred.access_key_id.substring(0, 8)}...`);
    console.log(`   Region:      ${cred.region}`);
    console.log('\n💡 Restart your application for changes to take effect (cache clears after 5 minutes)');

    await AppDataSource.destroy();
    process.exit(0);

  } catch (error) {
    console.error('❌ Error activating credential:', error);
    process.exit(1);
  }
}

// Main
const args = process.argv.slice(2);

if (args.length === 0) {
  checkAwsCredentials();
} else if (args[0] === '--activate' && args[1]) {
  activateCredential(args[1]);
} else {
  console.log('Usage:');
  console.log('  yarn ts-node src/scripts/checkAwsCredentials.ts                    # Check all credentials');
  console.log('  yarn ts-node src/scripts/checkAwsCredentials.ts --activate <name>  # Activate specific credential');
  process.exit(1);
}

