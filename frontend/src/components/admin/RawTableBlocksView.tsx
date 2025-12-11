import { Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper, Typography } from '@mui/material';

interface Props {
  tableBlocks: any[];
}

export function RawTableBlocksView({ tableBlocks }: Props) {
  if (!tableBlocks || tableBlocks.length === 0) {
    return <Typography color="text.secondary">No table blocks found</Typography>;
  }

  const tables = tableBlocks.filter(b => b.BlockType === 'TABLE');
  const blockMap = new Map(tableBlocks.map(b => [b.Id, b]));

  const getCellText = (cell: any): string => {
    if (!cell.Relationships) return '';
    const wordRel = cell.Relationships.find((r: any) => r.Type === 'CHILD');
    if (!wordRel) return '';
    const words = wordRel.Ids
      .map((id: string) => blockMap.get(id))
      .filter((b: any) => b && b.BlockType === 'WORD')
      .sort((a: any, b: any) => (a.Geometry?.BoundingBox?.Left || 0) - (b.Geometry?.BoundingBox?.Left || 0))
      .map((b: any) => b.Text || '');
    return words.join(' ').trim();
  };

  return (
    <Stack spacing={3}>
      {tables.map((table, tableIdx) => {
        const cellRel = table.Relationships?.find((r: any) => r.Type === 'CHILD');
        const cells = (cellRel?.Ids || [])
          .map((id: string) => blockMap.get(id))
          .filter((cell: any) => cell && cell.BlockType === 'CELL');

        const rows = new Map<number, Map<number, string>>();
        let maxCol = 0;
        
        cells.forEach((cell: any) => {
          const rowIdx = cell.RowIndex || 1;
          const colIdx = cell.ColumnIndex || 1;
          maxCol = Math.max(maxCol, colIdx);
          if (!rows.has(rowIdx)) rows.set(rowIdx, new Map());
          rows.get(rowIdx)!.set(colIdx, getCellText(cell));
        });

        return (
          <TableContainer key={tableIdx} component={Paper} variant="outlined">
            <Table size="small">
              <TableHead>
                <TableRow>
                  {Array.from({ length: maxCol }, (_, i) => (
                    <TableCell key={i} sx={{ fontWeight: 700 }}>Col {i + 1}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {Array.from(rows.keys()).sort((a, b) => a - b).map(rowIdx => (
                  <TableRow key={rowIdx}>
                    {Array.from({ length: maxCol }, (_, colIdx) => (
                      <TableCell key={colIdx}>
                        {rows.get(rowIdx)?.get(colIdx + 1) || ''}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        );
      })}
    </Stack>
  );
}

