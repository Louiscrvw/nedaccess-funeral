require('dotenv').config({ path: '.env' });
const { AppDataSource } = require('./dist/config/typeorm.ops');

async function listApiKeys() {
  try {
    await AppDataSource.initialize();
    
    const keys = await AppDataSource.query(`
      SELECT 
        id, 
        name, 
        key_prefix, 
        scopes, 
        is_active, 
        expires_at, 
        created_at, 
        last_used_at, 
        revoked_at,
        revoked_reason
      FROM api_keys 
      ORDER BY created_at DESC
    `);
    
    console.log('\n📋 All API Keys in Database:');
    console.log('='.repeat(80));
    
    if (keys.length === 0) {
      console.log('\n❌ No API keys found in database\n');
      console.log('💡 Create one via: POST /admin/api-keys\n');
    } else {
      keys.forEach((k, i) => {
        const isExpired = k.expires_at && new Date(k.expires_at) < new Date();
        const isRevoked = !!k.revoked_at;
        const isActive = k.is_active && !isExpired && !isRevoked;
        
        console.log(`\n${i + 1}. ${isActive ? '✅' : '❌'} ${k.name}`);
        console.log(`   Prefix:     ${k.key_prefix}`);
        console.log(`   Scopes:     ${k.scopes}`);
        console.log(`   Status:     ${k.is_active ? 'Active' : 'Inactive'}${isExpired ? ' | EXPIRED' : ''}${isRevoked ? ' | REVOKED' : ''}`);
        console.log(`   Created:    ${k.created_at}`);
        console.log(`   Last Used:  ${k.last_used_at || 'Never'}`);
        if (k.expires_at) {
          console.log(`   Expires:    ${k.expires_at}`);
        }
        if (isRevoked && k.revoked_reason) {
          console.log(`   Reason:     ${k.revoked_reason}`);
        }
      });
      
      console.log(`\n${'='.repeat(80)}`);
      
      const activeCount = keys.filter(k => {
        const isExpired = k.expires_at && new Date(k.expires_at) < new Date();
        const isRevoked = !!k.revoked_at;
        return k.is_active && !isExpired && !isRevoked;
      }).length;
      
      console.log(`\nTotal: ${keys.length} | Active: ${activeCount} | Inactive: ${keys.length - activeCount}\n`);
      
      if (activeCount > 0) {
        console.log('💡 To check a specific key:');
        console.log('   node backend/check-api-key.js <key_prefix>\n');
        console.log('💡 To test a key:');
        console.log('   node backend/test-api-key.js <full_api_key>\n');
      }
    }
    
    await AppDataSource.destroy();
  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
}

listApiKeys();

