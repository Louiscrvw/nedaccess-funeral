#!/usr/bin/env ts-node

/**
 * AWS Credentials Migration Script
 * 
 * This script helps migrate AWS credentials from environment variables to the database.
 * Run this script to store your current AWS credentials in the aws_credentials table.
 * 
 * Usage:
 *   yarn ts-node src/scripts/migrateAwsCredentials.ts
 */

import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { sealSecret } from '../services/secrets';

async function migrateAwsCredentials() {
  try {
    console.log('🔄 Initializing database connection...');
    await AppDataSource.initialize();

    // Check if credentials exist in environment
    if (!env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
      console.log('❌ No AWS credentials found in environment variables');
      console.log('   Make sure AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are set');
      process.exit(1);
    }

    console.log('🔐 Encrypting AWS secret access key...');
    const encryptedSecret = sealSecret(env.AWS_SECRET_ACCESS_KEY);

    console.log('📝 Storing credentials in database...');
    
    // Deactivate any existing active credentials
    await AppDataSource.query('UPDATE aws_credentials SET is_active=0');

    // Insert new credentials
    await AppDataSource.query(`
      INSERT INTO aws_credentials 
      (name, access_key_id, enc_secret_access_key, region, is_active, created_by) 
      VALUES (@0, @1, @2, @3, @4, @5)
    `, [
      'migrated-from-env',
      env.AWS_ACCESS_KEY_ID,
      encryptedSecret,
      env.AWS_REGION || 'us-east-1',
      1, // active
      'migration-script'
    ]);

    console.log('✅ AWS credentials successfully migrated to database!');
    console.log('');
    console.log('📋 Next steps:');
    console.log('   1. Test the credentials using the admin API:');
    console.log('      POST /admin/aws/credentials/validate');
    console.log('      Body: { "name": "migrated-from-env" }');
    console.log('');
    console.log('   2. Once confirmed working, you can remove these from your .env file:');
    console.log('      - AWS_ACCESS_KEY_ID');
    console.log('      - AWS_SECRET_ACCESS_KEY');
    console.log('');
    console.log('   3. Keep TEXTRACT_ROLE_ARN in .env if you use AssumeRole for Textract');

  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run the migration
migrateAwsCredentials();
