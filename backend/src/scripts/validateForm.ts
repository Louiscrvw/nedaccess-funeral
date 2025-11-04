import { readFileSync } from 'node:fs';
import { formJsonSchema } from '../validation/formSchema';

function die(msg: string): never {
  // eslint-disable-next-line no-console
  console.error(msg);
  process.exit(1);
}

const jsonPath = process.argv[2];
if (!jsonPath) die('Usage: ts-node scripts/validateForm.ts <path-to-json>');

let raw: string;
try {
  raw = readFileSync(jsonPath, 'utf8');
} catch (e) {
  die(`Cannot read file: ${jsonPath}`);
}

let data: unknown;
try {
  data = JSON.parse(raw);
} catch (e) {
  die('Invalid JSON');
}

const parsed = formJsonSchema.safeParse(data);
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid form JSON');
  // eslint-disable-next-line no-console
  console.error(parsed.error.format());
  process.exit(1);
}

// eslint-disable-next-line no-console
console.log('Valid form JSON:', { version: parsed.data.version, productKey: parsed.data.productKey });
