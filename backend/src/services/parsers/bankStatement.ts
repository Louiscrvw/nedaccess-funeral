export type BankStatementFields = {
  bankName?: string | undefined;
  accountNumber?: string | undefined;
  accountHolder?: string | undefined;
  periodStart?: string | undefined;
  periodEnd?: string | undefined;
  openingBalance?: number | undefined;
  closingBalance?: number | undefined;
};

function normLine(l: string): string { return l.replace(/\s+/g, ' ').trim(); }

export function parseBankStatement(text: string): BankStatementFields {
  const lines = text.split(/\r?\n/).map(normLine).filter(Boolean);
  const full = lines.join('\n');
  const out: BankStatementFields = {};

  let m = full.match(/\b(Bank|Bank Name)\s*[:\-]?\s*([^\n]+)/i);
  if (m) out.bankName = (m[2] ?? '').trim();
  else if (lines.length) out.bankName = lines[0];

  m = full.match(/\b(Account\s*(Number|No\.?))\s*[:\-]?\s*([A-Z0-9\- ]{6,})/i);
  if (m) out.accountNumber = (m[3] ?? '').trim();

  m = full.match(/\b(Account\s*Holder|Name)\s*[:\-]?\s*([^\n]+)/i);
  if (m) out.accountHolder = (m[2] ?? '').trim();

  // Period (e.g., 01/01/2024 - 31/01/2024)
  m = full.match(/(Period|From)\s*[:\-]?\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4}).{0,20}(To|-)\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4})/i);
  if (m) {
    const s = m[2];
    const e = m[4];
    const toIso = (d: string) => {
      const x = d.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
      return x ? `${x[3]}-${x[2]}-${x[1]}` : d;
    };
    out.periodStart = s ? toIso(s) : undefined;
    out.periodEnd = e ? toIso(e) : undefined;
  }

  // Opening/Closing balances (best effort)
  m = full.match(/Opening\s*Balance[^\n]*?([N\$ZARR ]?[0-9][0-9,\s]*\.?\d{0,2})/i);
  if (m) out.openingBalance = Number((m[1] || '').replace(/[N\$ZARR,\s]/gi, '')) || undefined;
  m = full.match(/Closing\s*Balance[^\n]*?([N\$ZARR ]?[0-9][0-9,\s]*\.?\d{0,2})/i);
  if (m) out.closingBalance = Number((m[1] || '').replace(/[N\$ZARR,\s]/gi, '')) || undefined;

  return out;
}


