import { analyzeDocument } from '../services/textract';
import { parsePayslip } from '../services/parsers/payslip';
import { parseBankStatement } from '../services/parsers/bankStatement';
import { parseAddressProof } from '../services/parsers/addressProof';

type Args = { payslip?: string; bank?: string; address?: string };

function parseArgs(argv: string[]): Args {
  const out: Args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--payslip') {
      const v = argv[++i];
      if (v !== undefined) out.payslip = v;
    } else if (a === '--bank') {
      const v = argv[++i];
      if (v !== undefined) out.bank = v;
    } else if (a === '--address') {
      const v = argv[++i];
      if (v !== undefined) out.address = v;
    }
  }
  return out;
}

(async () => {
  const args = parseArgs(process.argv.slice(2));
  const results: Record<string, unknown> = {};

  if (args.payslip) {
    const ocr = await analyzeDocument({ kind: 'local', path: args.payslip });
    results.payslip = parsePayslip(ocr.text);
  }
  if (args.bank) {
    const ocr = await analyzeDocument({ kind: 'local', path: args.bank });
    results.bank = parseBankStatement(ocr.text);
  }
  if (args.address) {
    const ocr = await analyzeDocument({ kind: 'local', path: args.address });
    results.address = parseAddressProof(ocr.text);
  }

  // eslint-disable-next-line no-console
  console.log(JSON.stringify(results, null, 2));
})().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});


