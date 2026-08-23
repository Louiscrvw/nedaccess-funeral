/**
 * Read-only: dump the Textract TABLE/CELL grid for a document_ocr row.
 *
 * Reads document_ocr.features (stored as { blocks: [...] }) untruncated, rebuilds
 * the row/column grid exactly as the bank parsers see it, and writes it to a JSON
 * fixture that unit tests can drive directly.
 *
 * Usage:
 *   yarn ts-node src/scripts/dump-textract-grid.ts --ocr-id 154
 *   yarn ts-node src/scripts/dump-textract-grid.ts --ocr-id 154 --out my-fixture.json
 *   yarn ts-node src/scripts/dump-textract-grid.ts --ocr-id 154 --tables 0,2,12,16,17 --redact
 *
 * An unredacted dump is raw statement data. Use --redact (which rewrites every
 * digit run of 6+ to a stable placeholder, preserving length) plus --tables to
 * produce a file that is safe to commit as a test fixture.
 */

import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

interface OcrRow {
  id: number;
  application_id: number | null;
  application_document_id: number | null;
  status: string;
  page_count: number | null;
  features: string | null;
}

/** Digit runs this long in a cell are references/account numbers, never money. */
const SUSPICIOUS_DIGIT_RUN = 9;

function parseArgs(argv: string[]): {
  ocrId: number;
  out: string | null;
  tables: number[] | null;
  redact: boolean;
  lines: boolean;
} {
  let ocrId = 0;
  let out: string | null = null;
  let tables: number[] | null = null;
  let redact = false;
  let lines = false;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ocr-id' && argv[i + 1]) {
      ocrId = parseInt(argv[i + 1] as string, 10);
      i++;
    } else if (argv[i] === '--out' && argv[i + 1]) {
      out = argv[i + 1] as string;
      i++;
    } else if (argv[i] === '--tables' && argv[i + 1]) {
      tables = (argv[i + 1] as string).split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
      i++;
    } else if (argv[i] === '--redact') {
      redact = true;
    } else if (argv[i] === '--lines') {
      lines = true;
    }
  }

  return { ocrId, out, tables, redact, lines };
}

/**
 * Replace long digit runs with stable placeholders of identical length.
 *
 * Length is what the parser reasons about (a 12-digit run is a reference, never
 * money), so it has to survive redaction. Amounts are left alone: they carry a
 * decimal separator or are shorter than the threshold.
 */
function redactCell(cell: string, mapping: Map<string, string>): string {
  return cell.replace(/\d{6,}/g, (run) => {
    let replacement = mapping.get(run);
    if (!replacement) {
      const seq = String(mapping.size + 1).padStart(2, '0');
      replacement = (seq + '0'.repeat(Math.max(0, run.length - 2))).slice(0, run.length);
      mapping.set(run, replacement);
    }
    return replacement;
  });
}

/**
 * Matches an honorific title followed by upper-case name words.
 * Used to anonymise account-holder names in --lines fixtures.
 */
const NAME_RE = /\b(MR|MRS|MS|DR|MISS|PROF)\.?\s+[A-Z][A-Z\s\.]{2,}/g;

/**
 * Redact a LINE block text string:
 *   1. Long digit runs (6+) → stable length-preserving placeholder.
 *   2. Name patterns (title + uppercase words) → "MR ACCOUNT HOLDER".
 */
function redactLineText(text: string, mapping: Map<string, string>): string {
  const digitRedacted = redactCell(text, mapping);
  return digitRedacted.replace(NAME_RE, 'MR ACCOUNT HOLDER');
}

function getCellText(cell: any, blockMap: Map<string, any>): string {
  if (!cell.Relationships) return '';

  const childRel = cell.Relationships.find((r: any) => r.Type === 'CHILD');
  if (!childRel) return '';

  const words: string[] = [];
  for (const id of childRel.Ids || []) {
    const block = blockMap.get(id);
    if (block && (block.BlockType === 'WORD' || block.BlockType === 'LINE')) {
      words.push(block.Text || '');
    }
  }

  return words.join(' ').trim();
}

function buildGrid(table: any, blockMap: Map<string, any>): string[][] {
  const cellRel = table.Relationships?.find((r: any) => r.Type === 'CHILD');
  if (!cellRel) return [];

  const rows = new Map<number, Map<number, string>>();
  let maxCol = 0;

  for (const id of cellRel.Ids || []) {
    const cell = blockMap.get(id);
    if (!cell || cell.BlockType !== 'CELL') continue;

    const rowIdx = cell.RowIndex || 1;
    const colIdx = cell.ColumnIndex || 1;
    maxCol = Math.max(maxCol, colIdx);

    if (!rows.has(rowIdx)) rows.set(rowIdx, new Map());
    rows.get(rowIdx)?.set(colIdx, getCellText(cell, blockMap));
  }

  const grid: string[][] = [];
  for (const rowIdx of Array.from(rows.keys()).sort((a, b) => a - b)) {
    const row = rows.get(rowIdx);
    if (!row) continue;

    const rowData: string[] = [];
    for (let col = 1; col <= maxCol; col++) {
      rowData.push(row.get(col) || '');
    }
    grid.push(rowData);
  }

  return grid;
}

async function main() {
  const { ocrId, out, tables: wantedTables, redact, lines: linesMode } = parseArgs(process.argv.slice(2));

  if (!ocrId) {
    console.error('Missing --ocr-id. Example: yarn ts-node src/scripts/dump-textract-grid.ts --ocr-id 154');
    process.exit(1);
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const rows = await AppDataSource.query<OcrRow[]>(
      `SELECT id, application_id, application_document_id, status, page_count, features
       FROM document_ocr
       WHERE id = @0`,
      [ocrId]
    );

    const row = rows[0];
    if (!row) {
      console.error(`No document_ocr row with id ${ocrId}`);
      process.exit(1);
    }

    console.log(`document_ocr id=${row.id} application_id=${row.application_id} status=${row.status} pages=${row.page_count}`);

    if (!row.features) {
      console.error('features column is NULL - the raw blocks were never stored. Re-OCR the source PDF instead.');
      process.exit(1);
    }

    console.log(`features length: ${row.features.length} chars`);

    const parsed = JSON.parse(row.features);
    const blocks: any[] = Array.isArray(parsed?.blocks) ? parsed.blocks : [];

    if (blocks.length === 0) {
      console.error('features parsed but contained no blocks array.');
      process.exit(1);
    }

    const byType = new Map<string, number>();
    for (const b of blocks) {
      byType.set(b.BlockType, (byType.get(b.BlockType) || 0) + 1);
    }
    console.log('block types:', Object.fromEntries(byType));

    const blockMap = new Map<string, any>();
    for (const b of blocks) {
      if (b.Id) blockMap.set(b.Id, b);
    }

    const tables = blocks.filter(b => b.BlockType === 'TABLE');
    console.log(`TABLE blocks: ${tables.length}`);

    const redactionMap = new Map<string, string>();

    // ------------------------------------------------------------------
    // --lines mode: dump LINE blocks with geometry instead of TABLE grids
    // ------------------------------------------------------------------
    if (linesMode) {
      const lineBlocks = blocks
        .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string' && b.Geometry?.BoundingBox)
        .map(b => {
          const bb = b.Geometry.BoundingBox;
          let text = (b.Text as string).trim();
          if (redact) text = redactLineText(text, redactionMap);
          return {
            text,
            page: b.Page ?? 1,
            left: bb.Left,
            top: bb.Top,
            width: bb.Width,
          };
        });

      const outPath = path.resolve(
        process.cwd(),
        out || path.join('src', '__tests__', 'fixtures', `ocr-${ocrId}-lines.json`),
      );
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(
        outPath,
        JSON.stringify({ ocrId, applicationId: row.application_id, lines: lineBlocks }, null, 2),
      );

      console.log(`\nWrote ${lineBlocks.length} LINE token(s) to ${outPath}`);
      if (redact) {
        console.log(`Redacted ${redactionMap.size} distinct digit run(s) and name pattern(s).`);
      } else {
        console.log('UNREDACTED — contains real account-holder and transaction data. Re-run with --redact.');
      }
      return;
    }

    const grids = tables
      .map((table, idx) => {
        let grid = buildGrid(table, blockMap);
        if (redact) {
          grid = grid.map(row => row.map(cell => redactCell(cell, redactionMap)));
        }
        return {
          tableIndex: idx,
          page: table.Page ?? null,
          rowCount: grid.length,
          colCount: grid[0]?.length ?? 0,
          rows: grid,
        };
      })
      .filter(g => !wantedTables || wantedTables.includes(g.tableIndex));

    // The whole point of the dump: show which column the long digit runs land in.
    console.log('\nCells containing a digit run of >= ' + SUSPICIOUS_DIGIT_RUN + ' digits:');
    let suspicious = 0;
    const digitRun = new RegExp(`\\d{${SUSPICIOUS_DIGIT_RUN},}`);

    for (const g of grids) {
      g.rows.forEach((row, rowIdx) => {
        row.forEach((cell, colIdx) => {
          if (digitRun.test(cell)) {
            suspicious++;
            console.log(`  table ${g.tableIndex} row ${rowIdx} col ${colIdx} (of ${g.colCount}): "${cell}"`);
            console.log(`    full row: ${JSON.stringify(row)}`);
          }
        });
      });
    }
    if (suspicious === 0) {
      console.log('  none');
    }

    // The header labels sit in LINE blocks above the table on this layout, which is
    // exactly why the in-table header lookup fails.
    const headerLabels = ['date', 'description', 'debit', 'credit', 'balance', 'amount'];
    console.log('\nLINE blocks matching column labels (with geometry):');
    for (const b of blocks) {
      if (b.BlockType !== 'LINE' || typeof b.Text !== 'string') continue;
      const t = b.Text.trim().toLowerCase();
      if (headerLabels.some(label => t === label || t === label + 's')) {
        const bb = b.Geometry?.BoundingBox;
        console.log(`  page ${b.Page ?? '?'} "${b.Text}" left=${bb?.Left?.toFixed(4)} top=${bb?.Top?.toFixed(4)}`);
      }
    }

    const outPath = path.resolve(
      process.cwd(),
      out || path.join('src', '__tests__', 'fixtures', `ocr-${ocrId}-grid.json`)
    );
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify({ ocrId, applicationId: row.application_id, tables: grids }, null, 2));

    console.log(`\nWrote ${grids.length} table grid(s) to ${outPath}`);
    if (redact) {
      console.log(`Redacted ${redactionMap.size} distinct digit run(s), lengths preserved.`);
    } else {
      console.log('UNREDACTED - contains real account and transaction data. Do not commit; re-run with --redact.');
    }
  } catch (error) {
    console.error('Dump failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
