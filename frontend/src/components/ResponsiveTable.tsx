import { useResponsive } from '../hooks/useResponsive';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableContainer, 
  TableHead, 
  TableRow, 
  Paper,
  Card,
  Stack,
} from '@mui/material';

/**
 * Column definition for ResponsiveTable
 */
export interface Column {
  key: string;
  label: string;
  hideOnMobile?: boolean; // Hide this column on mobile
  mobileLabel?: string; // Alternative label for mobile card view
}

/**
 * ResponsiveTable Props
 */
export interface ResponsiveTableProps<T = any> {
  columns: Column[];
  rows: T[];
  onRowClick?: (row: T, index: number) => void;
  renderMobileCard?: (row: T, index: number) => React.ReactNode; // Custom mobile card renderer
  minWidth?: number; // Minimum table width for horizontal scroll
}

/**
 * ResponsiveTable - Mobile-friendly table component
 * 
 * Features:
 * - Horizontal scroll on mobile (default)
 * - Custom card layout option for mobile (via renderMobileCard)
 * - Hide specific columns on mobile (via hideOnMobile)
 * - Touch-optimized row padding
 * 
 * Usage:
 * ```tsx
 * <ResponsiveTable
 *   columns={[
 *     { key: 'name', label: 'Name' },
 *     { key: 'email', label: 'Email' },
 *     { key: 'created', label: 'Created', hideOnMobile: true },
 *   ]}
 *   rows={data}
 *   onRowClick={(row) => navigate(`/detail/${row.id}`)}
 * />
 * ```
 */
export function ResponsiveTable<T = any>(props: ResponsiveTableProps<T>) {
  const { columns, rows, onRowClick, renderMobileCard, minWidth = 650 } = props;
  const { isMobile } = useResponsive();
  
  // Mobile: Use card layout if custom renderer provided
  if (isMobile && renderMobileCard) {
    return (
      <Stack spacing={2}>
        {rows.map((row, index) => (
          <Card 
            key={index}
            onClick={() => onRowClick?.(row, index)}
            sx={{ 
              cursor: onRowClick ? 'pointer' : 'default',
              '&:active': {
                transform: 'scale(0.98)',
              },
            }}
          >
            {renderMobileCard(row, index)}
          </Card>
        ))}
      </Stack>
    );
  }
  
  // Desktop or fallback: Standard table with horizontal scroll on mobile
  return (
    <TableContainer 
      component={Paper}
      sx={{ 
        overflowX: { xs: 'auto', md: 'visible' },
        maxWidth: '100%',
      }}
    >
      <Table sx={{ minWidth: { xs: minWidth, md: 750 } }}>
        <TableHead>
          <TableRow>
            {columns.map((col) => (
              <TableCell 
                key={col.key}
                sx={{ 
                  display: col.hideOnMobile 
                    ? { xs: 'none', sm: 'table-cell' } 
                    : 'table-cell',
                  fontWeight: 600,
                }}
              >
                {col.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow
              key={index}
              hover
              onClick={() => onRowClick?.(row, index)}
              sx={{
                cursor: onRowClick ? 'pointer' : 'default',
                '& td': { py: { xs: 2, sm: 1.5 } },
              }}
            >
              {columns.map((col) => (
                <TableCell
                  key={col.key}
                  sx={{ 
                    display: col.hideOnMobile 
                      ? { xs: 'none', sm: 'table-cell' } 
                      : 'table-cell',
                  }}
                >
                  {(row as any)[col.key]}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default ResponsiveTable;
