/**
 * Test API Key
 * Usage: node backend/test-api-key.js <full_api_key>
 * Example: node backend/test-api-key.js sk_a1b2c3d4e5f6...
 */

const https = require('https');

async function testApiKey(apiKey) {
  const options = {
    hostname: 'nedaccess.today-ww.net',
    port: 443,
    path: '/api/integrations/applications?limit=1',
    method: 'GET',
    headers: {
      'X-API-Key': apiKey,
      'Accept': 'application/json'
    }
  };

  console.log('🔄 Testing API Key...\n');
  console.log(`Endpoint: https://${options.hostname}${options.path}`);
  console.log(`Method:   ${options.method}`);
  console.log(`Key:      ${apiKey.substring(0, 15)}...`);
  console.log('\n' + '='.repeat(60) + '\n');

  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        console.log(`Status: ${res.statusCode} ${res.statusMessage}\n`);
        
        if (res.statusCode === 401) {
          console.log('❌ UNAUTHORIZED - API Key Authentication Failed\n');
          try {
            const error = JSON.parse(data);
            console.log('Error Details:');
            console.log(`  Code: ${error.error}`);
            if (error.message) console.log(`  Message: ${error.message}`);
            
            console.log('\n💡 Possible Issues:');
            console.log('  1. API key is invalid or incorrect');
            console.log('  2. API key is inactive, expired, or revoked');
            console.log('  3. API key was not copied correctly (missing characters)');
            console.log('\n🔧 Solution:');
            console.log('  Run: node backend/check-api-key.js <key_prefix>');
            console.log('  Then check if key is active and valid');
            
          } catch (e) {
            console.log('Response:', data);
          }
        } else if (res.statusCode === 403) {
          console.log('❌ FORBIDDEN - Insufficient Scope\n');
          try {
            const error = JSON.parse(data);
            console.log('Error Details:');
            console.log(`  Code: ${error.error}`);
            console.log(`  Required Scopes: ${JSON.stringify(error.requiredScopes)}`);
            
            console.log('\n💡 Solution:');
            console.log('  Your API key doesn\'t have the required scope.');
            console.log('  You need: applications:read');
            console.log('  Create a new key with the correct scopes in admin portal.');
            
          } catch (e) {
            console.log('Response:', data);
          }
        } else if (res.statusCode === 200) {
          console.log('✅ SUCCESS - API Key Works!\n');
          try {
            const result = JSON.parse(data);
            console.log('Response Preview:');
            if (result.items && Array.isArray(result.items)) {
              console.log(`  Found ${result.items.length} application(s)`);
              if (result.pagination) {
                console.log(`  Total: ${result.pagination.total}`);
                console.log(`  Page: ${result.pagination.page}`);
              }
            }
            console.log('\n✅ Your API key is working correctly!');
          } catch (e) {
            console.log('Response:', data);
          }
        } else {
          console.log(`Response (${res.statusCode}):`, data);
        }
        
        resolve();
      });
    });
    
    req.on('error', (error) => {
      console.error('❌ Request Error:', error.message);
      reject(error);
    });
    
    req.end();
  });
}

const apiKey = process.argv[2];
if (!apiKey) {
  console.log('Usage: node backend/test-api-key.js <full_api_key>');
  console.log('Example: node backend/test-api-key.js sk_a1b2c3d4e5f6...');
  console.log('\n⚠️  Make sure to use your FULL API key, not just the prefix!');
  process.exit(1);
}

if (!apiKey.startsWith('sk_')) {
  console.log('⚠️  Warning: API key should start with "sk_"');
}

if (apiKey.length < 20) {
  console.log('⚠️  Warning: API key seems too short. Make sure you copied the full key.');
}

testApiKey(apiKey).catch(err => {
  console.error('Error:', err);
  process.exit(1);
});

