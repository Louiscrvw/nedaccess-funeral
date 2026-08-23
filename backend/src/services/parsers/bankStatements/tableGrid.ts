/**
 * Textract TABLE/CELL block flattening, shared by the bank-specific parsers.
 *
 * Separating this from the parsers gives the layout logic a plain `string[][]`
 * seam that unit tests can drive with cell-grid fixtures instead of full
 * Textract block JSON.
 */

/** Concatenate the WORD/LINE children of a CELL block. */
export function getCellText(cell: any, blockMap: Map<string, any>): string {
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

export function buildBlockMap(blocks: any[]): Map<string, any> {
  const blockMap = new Map<string, any>();
  for (const block of blocks) {
    if (block.Id) blockMap.set(block.Id, block);
  }
  return blockMap;
}

/**
 * Flatten one TABLE block into a dense row-major grid.
 *
 * Missing cells become empty strings so every row has the same length, which is
 * what lets callers address columns positionally from either end.
 */
export function buildGridForTable(table: any, blockMap: Map<string, any>): string[][] {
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

/** Flatten every TABLE block in a Textract block set, in document order. */
export function buildTableGrids(blocks: any[]): string[][][] {
  const blockMap = buildBlockMap(blocks);
  return blocks
    .filter(b => b.BlockType === 'TABLE')
    .map(table => buildGridForTable(table, blockMap))
    .filter(grid => grid.length > 0);
}

/** Text of every LINE block, used for out-of-table column-header detection. */
export function getLineTexts(blocks: any[]): string[] {
  return blocks
    .filter(b => b.BlockType === 'LINE' && typeof b.Text === 'string')
    .map(b => b.Text as string);
}
