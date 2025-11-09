/**
 * Check API Key Status
 * Usage: node backend/check-api-key.js <key_prefix>
 * Example: node backend/check-api-key.js sk_a1b2c3d4
 */

require('dotenv').config({ path: 'backend/.env' });
const { AppDataSource } = require('./dist/config/typeorm.ops');

async function checkApiKey(keyPrefix) {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected\n');

    const keys = await AppDataSource.query(`
      SELECT 
        id,
        name,
        key_prefix,
        scopes,
        is_active,
        last_used_at,
        expires_at,
        created_at,
        revoked_at,
        revoked_reason
      FROM api_keys
      WHERE key_prefix = @0
      ORDER BY created_at DESC
    `, [keyPrefix]);

    if (keys.length === 0) {
      console.log(`❌ No API key found with prefix: ${keyPrefix}\n`);
      console.log('Available key prefixes:');
      const allKeys = await AppDataSource.query(`
        SELECT key_prefix, name, is_active 
        FROM api_keys 
        ORDER BY created_at DESC
      `);
      allKeys.forEach(k => {
        console.log(`  ${k.is_active ? '✅' : '❌'} ${k.key_prefix} - ${k.name}`);
      });
      return;
    }

    const key = keys[0];
    const now = new Date();
    const isExpired = key.expires_at && new Date(key.expires_at) < now;
    const isRevoked = !!key.revoked_at;
    const isActive = key.is_active && !isExpired && !isRevoked;

    console.log('📋 API Key Details:');
    console.log('==================');
    console.log(`Name:         ${key.name}`);
    console.log(`Prefix:       ${key.key_prefix}`);
    console.log(`Scopes:       ${key.scopes}`);
    console.log(`Active:       ${key.is_active ? '✅ Yes' : '❌ No'}`);
    console.log(`Expired:      ${isExpired ? '❌ Yes' : '✅ No'}`);
    console.log(`Revoked:      ${isRevoked ? '❌ Yes' : '✅ No'}`);
    console.log(`Status:       ${isActive ? '✅ VALID' : '❌ INVALID'}`);
    console.log(`\nCreated:      ${key.created_at}`);
    console.log(`Last Used:    ${key.last_used_at || 'Never'}`);
    console.log(`Expires:      ${key.expires_at || 'Never'}`);
    
    if (isRevoked) {
      console.log(`\n❌ Revoked at:  ${key.revoked_at}`);
      console.log(`Reason:       ${key.revoked_reason || 'No reason provided'}`);
    }

    console.log('\n' + '='.repeat(50));

    if (!isActive) {
      console.log('\n❌ PROBLEM: This API key is INVALID');
      if (!key.is_active) console.log('   - Key is deactivated');
      if (isExpired) console.log('   - Key has expired');
      if (isRevoked) console.log('   - Key has been revoked');
      console.log('\n💡 Solution: Create a new API key via the admin portal');
    } else {
      console.log('\n✅ This API key is VALID and should work');
      console.log('\nTest it with:');
      console.log(`  curl -H "X-API-Key: sk_your_full_key" \\`);
      console.log(`       https://nedaccess.today-ww.net/api/integrations/applications`);
    }

    await AppDataSource.destroy();
  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
}

const keyPrefix = process.argv[2];
if (!keyPrefix) {
  console.log('Usage: node backend/check-api-key.js <key_prefix>');
  console.log('Example: node backend/check-api-key.js sk_a1b2c3d4');
  process.exit(1);
}

checkApiKey(keyPrefix);

