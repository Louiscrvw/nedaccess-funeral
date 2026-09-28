/**
 * Local/demo OCR for bank statements — no AWS Textract.
 * Synthesizes Textract-shaped TABLE/LINE blocks + query results from application
 * answers so income verification (and PL vendor/Nedbank flags) can run locally.
 */
import type { QueryResultsV2 } from './textractQueries';

export type DemoBankStatementContext = {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  /** Monthly salary used for synthetic credits (defaults to 15000). */
  declaredIncome: number;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dmy(d: Date): string {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function money(n: number): string {
  return n.toFixed(2);
}

/** ~25th of each of the last 3 full calendar months (recency-safe). */
function salaryDates(): [Date, Date, Date] {
  const now = new Date();
  return [
    new Date(now.getFullYear(), now.getMonth() - 3, 25),
    new Date(now.getFullYear(), now.getMonth() - 2, 25),
    new Date(now.getFullYear(), now.getMonth() - 1, 25),
  ];
}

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

function isNedbankName(bankName: string): boolean {
  const n = bankName.toLowerCase();
  return n.includes('nedbank') || n.includes('ned bank');
}

function buildSalaryGrid(declaredIncome: number): string[][] {
  const amount = declaredIncome > 0 ? declaredIncome : 15000;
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
  const rows: string[][] = [header];
  let bal = 10000;
  for (const d of [d1, d2, d3]) {
    bal += amount;
    rows.push([dmy(d), dmy(d), 'SAL001', 'SALARY ACME PTY', '', money(amount), money(bal)]);
    const shop = new Date(d);
    shop.setDate(d.getDate() + 1);
    bal -= 500;
    rows.push([dmy(shop), dmy(shop), 'POS002', 'GROCERIES', money(500), '', money(bal)]);
  }
  return rows;
}

function q(alias: string, text: string, phrase: string): QueryResultsV2[string] {
  const winner = { text, confidence: 99, phrase };
  return { winner, phrasings: [winner] };
}

/**
 * Build demo OCR artefacts that mirror a completed Textract QUERIES job.
 * Bank type for income verification comes from bank_name (form debit bank).
 */
export function buildDemoBankStatementOcr(ctx: DemoBankStatementContext): {
  blocks: any[];
  queryResults: QueryResultsV2;
  text: string;
} {
  const bankName = (ctx.bankName || 'Unknown Bank').trim() || 'Unknown Bank';
  const holder = (ctx.accountHolder || 'Demo Account Holder').trim();
  const account = (ctx.accountNumber || '11001234567').trim();
  const income = Number.isFinite(ctx.declaredIncome) && ctx.declaredIncome > 0 ? ctx.declaredIncome : 15000;

  const lineTexts = isNedbankName(bankName)
    ? ['NEDBANK NAMIBIA', `Account holder ${holder}`, `Account number ${account}`]
    : [`${bankName.toUpperCase()} STATEMENT`, `Account holder ${holder}`, `Account number ${account}`];

  const blocks = makeBlocks(buildSalaryGrid(income), lineTexts);

  const queryResults: QueryResultsV2 = {
    bank_name: q('bank_name', bankName, 'What is the name of the bank?'),
    account_holder: q('account_holder', holder, 'What is the account holder?'),
    account_number: q('account_number', account, 'What is the account number?'),
    statement_period: q(
      'statement_period',
      `${dmy(salaryDates()[0])} - ${dmy(salaryDates()[2])}`,
      'What is the statement period?'
    ),
  };

  const text = lineTexts.join('\n');
  return { blocks, queryResults, text };
}
