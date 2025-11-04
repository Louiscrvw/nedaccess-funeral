import { compareFaces } from '../services/rekognition';
import { detectText } from '../services/textract';

function parseArgs(argv: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1];
      if (val && !val.startsWith('--')) { args[key] = val; i++; } else { args[key] = 'true'; }
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const selfie = args['selfie'];
  const idFront = args['id-front'];
  if (!selfie || !idFront) {
    // eslint-disable-next-line no-console
    console.error('Usage: ts-node src/scripts/run-kyc-local.ts --selfie path --id-front path');
    process.exit(1);
  }
  const match = await compareFaces({ kind: 'local', path: selfie }, { kind: 'local', path: idFront }, 85);
  const ocr = await detectText({ kind: 'local', path: idFront });
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ match, ocr: { text: ocr.text.slice(0, 200), pages: ocr.pages } }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });


