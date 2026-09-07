/**
 * Offline full-process tests for overdraft income verification.
 *
 * No AWS Textract: a synthetic Nedbank table (the same CELL/WORD shape Textract
 * stores) is parsed, then the same flag + routing rules as production.
 *
 * Thresholds match env defaults: 20% continue variance, 200% bounce variance,
 * 3 unpaid debit orders, 3 months salary, recency within 3 months.
 */
import { describe, it, expect } from 'vitest';
import {
  parseBankStatementForVerification,
  calculateVariance,
  validateStatementPeriod,
  validateStatementRecency,
  resolveAccountHolder,
  DEFAULT_PAY_CYCLE_CONFIG,
  DEFAULT_OUTLIER_CONFIG,
  DEFAULT_INCOME_SANITY_CONFIG,
} from '../services/bankStatementParser';
import {
  compareAccountNumbers,
  detectUnpaidDebitOrders,
  overdraftNonNedbankStatementFlag,
} from '../services/incomeVerification';
import { classifyFlags, type ClassifiedFlag } from '../services/incomeVerificationRouting';

const TOLERANCE_PERCENT = 20;
const BOUNCE_VARIANCE_PERCENT = 200;
const UNPAID_THRESHOLD = 3;
const FACILITY_ACCOUNT = '11001234567';
const APPLICANT_NAME = 'John Tester';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dmy(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Salary dates ~25th of each of the last 3 full calendar months (recency-safe). */
function salaryDates(): [Date, Date, Date] {
  const now = new Date();
  const m1 = new Date(now.getFullYear(), now.getMonth() - 3, 25);
  const m2 = new Date(now.getFullYear(), now.getMonth() - 2, 25);
  const m3 = new Date(now.getFullYear(), now.getMonth() - 1, 25);
  return [m1, m2, m3];
}

function money(n: number): string {
  return n.toFixed(2);
}

/** Minimal Textract TABLE/CELL/WORD set from a cell grid (same helper as parser tests). */
function makeBlocks(grid: string[][], lineTexts: string[] = []): any[] {
  const blocks: any[] = [];
  const cellIds: string[] = [];

  grid.forEach((row, r) => {
    row.forEach((text, c) => {
      const wordId = `w-${r}-${c}`;
      const cellId = `c-${r}-${c}`;
      if (text) blocks.push({ Id: wordId, BlockType: 'WORD', Text: text });
      blocks.push({
        Id: cellId,
        BlockType: 'CELL',
        RowIndex: r + 1,
        ColumnIndex: c + 1,
        Relationships: text ? [{ Type: 'CHILD', Ids: [wordId] }] : [],
      });
      cellIds.push(cellId);
    });
  });

  blocks.push({ Id: 'table-1', BlockType: 'TABLE', Relationships: [{ Type: 'CHILD', Ids: cellIds }] });
  lineTexts.forEach((t, i) => blocks.push({ Id: `line-${i}`, BlockType: 'LINE', Text: t }));
  return blocks;
}

function nedbankGrid(opts?: { extraUnpaid?: number; onlyFirstMonth?: boolean }): string[][] {
  const [d1, d2, d3] = salaryDates();
  const header = [
    'Transaction Date',
    'Value Date',
    'Reference No.',
    'Description',
    'Debit',
    'Credit',
    'Balance',
  ];

  // Opening 10_000; each salary +15_000; grocery -500 after each salary.
  const rows: string[][] = [header];
  let bal = 10000;
  const months = opts?.onlyFirstMonth ? [d1] : [d1, d2, d3];
  for (const d of months) {
    bal += 15000;
    rows.push([dmy(d), dmy(d), 'SAL001', 'SALARY ACME PTY', '', money(15000), money(bal)]);
    const shop = new Date(d);
    shop.setDate(d.getDate() + 1);
    bal -= 500;
    rows.push([dmy(shop), dmy(shop), 'POS002', 'GROCERIES', money(500), '', money(bal)]);
  }

  const extra = opts?.extraUnpaid ?? 0;
  for (let i = 0; i < extra; i++) {
    const d = new Date(months[months.length - 1]!);
    d.setDate(d.getDate() + 2 + i);
    bal -= 100;
    rows.push([
      dmy(d),
      dmy(d),
      `UDO${i}`,
      `UNPAID DEBIT ORDER INSURER ${i}`,
      money(100),
      '',
      money(bal),
    ]);
  }

  return rows;
}

function nedbankBlocks(opts?: { extraUnpaid?: number; onlyFirstMonth?: boolean }) {
  return makeBlocks(nedbankGrid(opts), [
    'NEDBANK NAMIBIA',
    `Account holder ${APPLICANT_NAME}`,
    `Account number ${FACILITY_ACCOUNT}`,
  ]);
}

function runOverdraftProcess(params: {
  declaredIncome: number;
  declaredName: string;
  declaredAccount: string;
  ocrAccount: string;
  ocrHolder: string;
  bankNameHint: string;
  blocks: any[];
}): {
  bankType: string;
  extractedAverage: number;
  variancePercent: number;
  flags: ClassifiedFlag[];
  outcome: string;
  status: 'PASSED' | 'FLAGGED';
  periodValid: boolean;
  recencyValid: boolean;
  accountMatch: boolean;
  nameMatch: boolean;
  unpaidCount: number;
} {
  const parsed = parseBankStatementForVerification(
    params.blocks,
    params.bankNameHint,
    {
      bank_name: { text: params.bankNameHint },
      account_holder: { text: params.ocrHolder },
      account_number: { text: params.ocrAccount },
    },
    DEFAULT_PAY_CYCLE_CONFIG,
    DEFAULT_OUTLIER_CONFIG,
    1,
    { ...DEFAULT_INCOME_SANITY_CONFIG, declaredIncome: params.declaredIncome },
    'salary',
  );

  const classifiedFlags: ClassifiedFlag[] = [];
  const requiredMonths = 3;
  const period = validateStatementPeriod(parsed.transactions, requiredMonths);
  const recency = validateStatementRecency(parsed.transactions);
  const resolved = resolveAccountHolder({
    queryAnswer: params.ocrHolder,
    blocks: params.blocks,
    declaredName: params.declaredName,
    detectedBankName: parsed.bankType ?? '',
  });

  if (!period.valid && period.message) {
    classifiedFlags.push({ code: 'period_too_short', class: 'BOUNCE', message: period.message });
  }
  if (!recency.valid && recency.message) {
    classifiedFlags.push({ code: 'period_too_old', class: 'BOUNCE', message: recency.message });
  }
  if (!resolved.match) {
    classifiedFlags.push({
      code: 'name_mismatch',
      class: 'CONTINUE',
      message: `Name mismatch: declared "${params.declaredName}" vs statement "${resolved.name || params.ocrHolder || '(none)'}"`,
    });
  }

  const accountComparison = compareAccountNumbers(params.declaredAccount, params.ocrAccount);
  if (!accountComparison.match && accountComparison.message) {
    classifiedFlags.push({ code: 'account_mismatch', class: 'CONTINUE', message: accountComparison.message });
  }

  const nedbankFlag = overdraftNonNedbankStatementFlag('overdraft', parsed.bankType);
  if (nedbankFlag) classifiedFlags.push(nedbankFlag);

  const variance = calculateVariance(params.declaredIncome, parsed.averageIncome);
  if (variance > BOUNCE_VARIANCE_PERCENT) {
    classifiedFlags.push({
      code: 'variance_exceeds_bounce_threshold',
      class: 'BOUNCE',
      message: `Income variance ${variance.toFixed(1)}% exceeds bounce threshold ${BOUNCE_VARIANCE_PERCENT}%`,
    });
  } else if (variance > TOLERANCE_PERCENT) {
    classifiedFlags.push({
      code: 'variance_exceeds_tolerance',
      class: 'CONTINUE',
      message: `Income variance ${variance.toFixed(1)}% exceeds tolerance ${TOLERANCE_PERCENT}%`,
    });
  }

  if (parsed.largestCreditsPerMonth.length === 0) {
    classifiedFlags.push({
      code: parsed.bankType === 'generic' ? 'no_credits_generic_bank' : 'no_credits_known_bank',
      class: parsed.bankType === 'generic' ? 'CONTINUE' : 'BOUNCE',
      message: 'No credit transactions found in statement',
    });
  }

  const unpaid = detectUnpaidDebitOrders(parsed.transactions);
  if (unpaid.count >= UNPAID_THRESHOLD) {
    classifiedFlags.push({
      code: 'unpaid_debit_orders',
      class: 'CONTINUE',
      message: `${unpaid.count} unpaid/dishonored debit orders detected (flag threshold: ${UNPAID_THRESHOLD})`,
    });
  }

  const { outcome } = classifyFlags(classifiedFlags);
  return {
    bankType: parsed.bankType,
    extractedAverage: parsed.averageIncome,
    variancePercent: variance,
    flags: classifiedFlags,
    outcome,
    status: outcome === 'CLEAR' ? 'PASSED' : 'FLAGGED',
    periodValid: period.valid,
    recencyValid: recency.valid,
    accountMatch: accountComparison.match,
    nameMatch: resolved.match,
    unpaidCount: unpaid.count,
  };
}

const matchingBase = {
  declaredIncome: 15000,
  declaredName: APPLICANT_NAME,
  declaredAccount: FACILITY_ACCOUNT,
  ocrAccount: FACILITY_ACCOUNT,
  ocrHolder: APPLICANT_NAME,
  bankNameHint: 'Nedbank Namibia',
  blocks: nedbankBlocks(),
};

describe('overdraft IV full process (synthetic Nedbank statement, no AWS)', () => {
  it('CLEAR: matching Nedbank facility account, name, 3 months salary ≈ declared', () => {
    const r = runOverdraftProcess(matchingBase);
    expect(r.bankType).toBe('nedbank');
    expect(r.accountMatch).toBe(true);
    expect(r.nameMatch).toBe(true);
    expect(r.periodValid).toBe(true);
    expect(r.recencyValid).toBe(true);
    expect(r.extractedAverage).toBeGreaterThan(14000);
    expect(r.extractedAverage).toBeLessThan(16000);
    expect(r.variancePercent).toBeLessThanOrEqual(TOLERANCE_PERCENT);
    expect(r.outcome).toBe('CLEAR');
    expect(r.status).toBe('PASSED');
    expect(r.flags.filter(f => f.class !== 'INFO').map(f => f.code)).toEqual([]);
  });

  it('CONTINUE: facility account vs OCR account mismatch (spaces/dashes still match)', () => {
    const spaced = runOverdraftProcess({
      ...matchingBase,
      declaredAccount: '1100-123-4567',
      ocrAccount: '11001234567',
    });
    expect(spaced.accountMatch).toBe(true);
    expect(spaced.outcome).toBe('CLEAR');

    const mismatch = runOverdraftProcess({
      ...matchingBase,
      declaredAccount: FACILITY_ACCOUNT,
      ocrAccount: '99999999999',
    });
    expect(mismatch.accountMatch).toBe(false);
    expect(mismatch.outcome).toBe('CONTINUE_FLAGGED');
    expect(mismatch.status).toBe('FLAGGED');
    expect(mismatch.flags.some(f => f.code === 'account_mismatch')).toBe(true);
  });

  it('CONTINUE: statement parsed as FNB, not Nedbank', () => {
    const r = runOverdraftProcess({
      ...matchingBase,
      bankNameHint: 'First National Bank',
    });
    expect(r.bankType).not.toBe('nedbank');
    expect(r.bankType).not.toBe('nedbank_otc');
    expect(r.flags.some(f => f.code === 'not_nedbank_statement')).toBe(true);
    expect(r.outcome === 'CONTINUE_FLAGGED' || r.outcome === 'BOUNCE').toBe(true);
  });

  it('BOUNCE: statement covers only one month', () => {
    const r = runOverdraftProcess({
      ...matchingBase,
      blocks: nedbankBlocks({ onlyFirstMonth: true }),
    });
    expect(r.periodValid).toBe(false);
    expect(r.flags.some(f => f.code === 'period_too_short' && f.class === 'BOUNCE')).toBe(true);
    expect(r.outcome).toBe('BOUNCE');
    expect(r.status).toBe('FLAGGED');
  });

  it('BOUNCE: declared income far below extracted (variance > 200%)', () => {
    const r = runOverdraftProcess({
      ...matchingBase,
      declaredIncome: 1000,
    });
    expect(r.variancePercent).toBeGreaterThan(BOUNCE_VARIANCE_PERCENT);
    expect(r.flags.some(f => f.code === 'variance_exceeds_bounce_threshold')).toBe(true);
    expect(r.outcome).toBe('BOUNCE');
  });

  it('CONTINUE: three unpaid debit orders', () => {
    const r = runOverdraftProcess({
      ...matchingBase,
      blocks: nedbankBlocks({ extraUnpaid: 3 }),
    });
    expect(r.unpaidCount).toBeGreaterThanOrEqual(UNPAID_THRESHOLD);
    expect(r.flags.some(f => f.code === 'unpaid_debit_orders' && f.class === 'CONTINUE')).toBe(true);
    expect(r.outcome).toBe('CONTINUE_FLAGGED');
  });

  it('CONTINUE: applicant name does not match statement holder', () => {
    const r = runOverdraftProcess({
      ...matchingBase,
      declaredName: 'Mary Applicant',
      ocrHolder: 'John Tester',
    });
    expect(r.nameMatch).toBe(false);
    expect(r.flags.some(f => f.code === 'name_mismatch')).toBe(true);
    expect(r.outcome).toBe('CONTINUE_FLAGGED');
  });
});
