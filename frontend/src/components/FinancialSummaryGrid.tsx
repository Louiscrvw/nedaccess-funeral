import React, { useMemo } from 'react';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Card,
  CardContent,
} from '@mui/material';
import type { BaseSection, FinancialSourceGroup } from '../types/form';

interface FormSchema {
  sections: BaseSection[];
}

interface FinancialSummaryGridProps {
  section: BaseSection;
  formData: Record<string, unknown>;
  sectionDataMap: Record<string, any[]>;
  formSchema: FormSchema | null;
}

interface LineItem {
  label: string;
  value: number;
}

interface GroupResult {
  label: string;
  style: 'positive' | 'negative';
  items: LineItem[];
  subtotal: number;
}

function formatCurrency(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `(N$ ${formatted})`;
  return `N$ ${formatted}`;
}

function findSectionOrGroup(
  formSchema: FormSchema | null,
  key: string
): { fields: any[]; type?: string; title?: string; groupType?: string } | null {
  if (!formSchema) return null;
  const topLevel = formSchema.sections.find((s) => s.key === key);
  if (topLevel) return topLevel;
  for (const s of formSchema.sections) {
    if (s.type === 'multi_group' && s.groups) {
      const group = s.groups.find((g) => g.key === key);
      if (group) return group;
    }
  }
  return null;
}

function resolveFieldLabel(
  sectionKey: string,
  fieldKey: string,
  formSchema: FormSchema | null
): string {
  if (!formSchema) return fieldKey;
  const def = findSectionOrGroup(formSchema, sectionKey);
  if (!def?.fields) return fieldKey;
  const field = def.fields.find((f: any) => f.key === fieldKey);
  return field?.label || fieldKey;
}

function getNumericValue(val: unknown): number {
  if (val == null || val === '') return 0;
  const n = Number(val);
  return isNaN(n) ? 0 : n;
}

function computeGroupResults(
  sourceGroups: FinancialSourceGroup[],
  formData: Record<string, unknown>,
  sectionDataMap: Record<string, any[]>,
  formSchema: FormSchema | null
): GroupResult[] {
  return sourceGroups.map((group) => {
    const items: LineItem[] = [];

    for (const source of group.sources) {
      const def = findSectionOrGroup(formSchema, source.section);
      const isRepeater = def?.type === 'repeater' || def?.groupType === 'repeater';

      if (isRepeater) {
        const rows = sectionDataMap[source.section] || [];
        const valueField = source.valueField || 'value';
        let repeaterTotal = 0;
        for (const row of rows) {
          repeaterTotal += getNumericValue(row[valueField]);
        }
        const sectionTitle = (def?.title || source.section).replace('Balance Sheet: ', '');
        items.push({ label: sectionTitle, value: repeaterTotal });
      } else {
        const fields = def?.fields || [];
        let targetFields: typeof fields;

        if (source.fields === '*') {
          targetFields = fields.filter(
            (f) => f.type === 'numeric' && f.key !== 'net_salary'
          );
        } else if (source.numericOnly) {
          targetFields = fields.filter((f) => f.type === 'numeric');
        } else if (Array.isArray(source.fields)) {
          targetFields = fields.filter((f) => source.fields!.includes(f.key));
        } else {
          targetFields = [];
        }

        for (const field of targetFields) {
          const path = `${source.section}.${field.key}`;
          const val = getNumericValue(formData[path]);
          if (val !== 0 || true) {
            items.push({
              label: field.label || field.key,
              value: val,
            });
          }
        }
      }
    }

    const subtotal = items.reduce((sum, item) => sum + item.value, 0);
    return { label: group.label, style: group.style, items, subtotal };
  });
}

const groupHeaderColors: Record<string, { bg: string; color: string }> = {
  positive: { bg: '#a9d18e', color: '#111' },
  negative: { bg: '#f4b183', color: '#111' },
};

const FinancialSummaryGrid: React.FC<FinancialSummaryGridProps> = ({
  section,
  formData,
  sectionDataMap,
  formSchema,
}) => {
  const sourceGroups = (section as any).sourceGroups as FinancialSourceGroup[] | undefined;

  const groups = useMemo(() => {
    if (!sourceGroups) return [];
    return computeGroupResults(sourceGroups, formData, sectionDataMap, formSchema);
  }, [sourceGroups, formData, sectionDataMap, formSchema]);

  const { totalPositive, totalNegative, surplus } = useMemo(() => {
    let pos = 0;
    let neg = 0;
    for (const g of groups) {
      if (g.style === 'positive') pos += g.subtotal;
      else neg += g.subtotal;
    }
    return { totalPositive: pos, totalNegative: neg, surplus: pos - neg };
  }, [groups]);

  const summaryType = (section as any).summaryType as string | undefined;
  const isBalanceSheet = summaryType === 'balance_sheet';

  const positiveLabel = isBalanceSheet ? 'Total Assets' : 'Total Income';
  const negativeLabel = isBalanceSheet ? 'Total Liabilities' : 'Total Expenses';
  const surplusLabel = isBalanceSheet ? 'Net Worth (Assets - Liabilities)' : 'Monthly Surplus / (Deficit)';

  if (!sourceGroups || sourceGroups.length === 0) {
    return (
      <Card>
        <CardContent>
          <Typography variant="h6">{section.title}</Typography>
          <Typography color="text.secondary">No data sources configured.</Typography>
        </CardContent>
      </Card>
    );
  }

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>
        {section.title}
      </Typography>
      {section.description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {section.description}
        </Typography>
      )}

      <TableContainer
        component={Paper}
        variant="outlined"
        sx={{ borderRadius: 1, overflow: 'hidden' }}
      >
        <Table size="small">
          <TableHead>
            <TableRow sx={{ '& th': { fontWeight: 700, bgcolor: '#e6e6e6', borderColor: '#111' } }}>
              <TableCell sx={{ width: '65%' }}>Description</TableCell>
              <TableCell align="right" sx={{ width: '35%' }}>
                Amount (N$)
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {groups.map((group, gIdx) => {
              const headerStyle = groupHeaderColors[group.style] || groupHeaderColors.positive;
              return (
                <React.Fragment key={gIdx}>
                  <TableRow>
                    <TableCell
                      colSpan={2}
                      sx={{
                        bgcolor: headerStyle.bg,
                        color: headerStyle.color,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        fontSize: '0.8rem',
                        borderColor: '#111',
                        py: 0.75,
                      }}
                    >
                      {group.label}
                    </TableCell>
                  </TableRow>
                  {group.items.map((item, iIdx) => (
                    <TableRow key={`${gIdx}-${iIdx}`}>
                      <TableCell sx={{ pl: 3, borderColor: '#ddd', py: 0.5 }}>
                        {item.label}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{ borderColor: '#ddd', py: 0.5, fontVariantNumeric: 'tabular-nums' }}
                      >
                        {formatCurrency(item.value)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow>
                    <TableCell
                      sx={{
                        fontWeight: 700,
                        borderColor: '#111',
                        borderTop: '1px solid #111',
                        py: 0.75,
                      }}
                    >
                      Subtotal: {group.label}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{
                        fontWeight: 700,
                        borderColor: '#111',
                        borderTop: '1px solid #111',
                        py: 0.75,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {formatCurrency(group.subtotal)}
                    </TableCell>
                  </TableRow>
                </React.Fragment>
              );
            })}

            <TableRow>
              <TableCell colSpan={2} sx={{ borderColor: '#111', py: 0 }} />
            </TableRow>

            <TableRow sx={{ bgcolor: '#e2f0d9' }}>
              <TableCell sx={{ fontWeight: 700, borderColor: '#111', py: 0.75 }}>
                {positiveLabel}
              </TableCell>
              <TableCell
                align="right"
                sx={{
                  fontWeight: 700,
                  borderColor: '#111',
                  py: 0.75,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatCurrency(totalPositive)}
              </TableCell>
            </TableRow>
            <TableRow sx={{ bgcolor: '#fce4d6' }}>
              <TableCell sx={{ fontWeight: 700, borderColor: '#111', py: 0.75 }}>
                {negativeLabel}
              </TableCell>
              <TableCell
                align="right"
                sx={{
                  fontWeight: 700,
                  borderColor: '#111',
                  py: 0.75,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {formatCurrency(totalNegative)}
              </TableCell>
            </TableRow>
            <TableRow
              sx={{
                bgcolor: surplus >= 0 ? '#a9d18e' : '#f4b183',
              }}
            >
              <TableCell
                sx={{
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  borderColor: '#111',
                  borderTop: '2px solid #111',
                  py: 1,
                }}
              >
                {surplusLabel}
              </TableCell>
              <TableCell
                align="right"
                sx={{
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  borderColor: '#111',
                  borderTop: '2px solid #111',
                  py: 1,
                  fontVariantNumeric: 'tabular-nums',
                  color: surplus >= 0 ? '#1b5e20' : '#b71c1c',
                }}
              >
                {formatCurrency(surplus)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
};

export default FinancialSummaryGrid;
