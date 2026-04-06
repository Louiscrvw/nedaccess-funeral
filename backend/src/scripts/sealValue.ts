/**
 * Encrypt a plain-text value using sealSecret().
 * Prints the encrypted value so you can copy it into a SQL UPDATE.
 *
 * Usage:  yarn ts-node src/scripts/sealValue.ts "your-plain-text-secret"
 */

import 'dotenv/config';
import { sealSecret } from '../services/secrets';

const value = process.argv[2];
if (!value) {
  console.error('Usage: yarn ts-node src/scripts/sealValue.ts "value-to-encrypt"');
  process.exit(1);
}

const sealed = sealSecret(value);
console.log('\nEncrypted value:\n');
console.log(sealed);
console.log('\nSQL UPDATE:\n');
console.log(`UPDATE aws_config SET config_value = '${sealed}', is_sensitive = 1, updated_at = GETUTCDATE() WHERE config_key = 'LIVENESS_EXTERNAL_ID';`);
console.log('');
