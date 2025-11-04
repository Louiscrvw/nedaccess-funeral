export type PayslipFields = {
  employer?: string | undefined;
  employeeName?: string | undefined;
  grossPay?: number | undefined;
  netPay?: number | undefined;
  payDate?: string | undefined; // YYYY-MM-DD if parsed
  period?: string | undefined; // raw period string
  taxation?: number | undefined;
  unionFees?: number | undefined;
  pensionProvident?: number | undefined;
  medicalAid?: number | undefined;
  assurance?: number | undefined;
  payslipAdminOrders?: number | undefined;
  garnisheeOrders?: number | undefined;
  otherDeductions?: number | undefined;
  housingDeductions?: number | undefined;
  vehicleDeductions?: number | undefined;
  nonCurrentMonthDeductions?: number | undefined;
};

function toAmount(s?: string): number | undefined {
  if (!s) return undefined;
  const cleaned = s
    .replace(/[\s]/g, '')
    .replace(/[,·]/g, '')
    .replace(/(NAD|ZAR|R|N\$|\$)/gi, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function normLine(l: string): string { return l.replace(/\s+/g, ' ').trim(); }

export function parsePayslip(text: string): PayslipFields {
  const lines = text.split(/\r?\n/).map(normLine).filter(Boolean);
  const full = lines.join('\n');
  const out: PayslipFields = {};

  // Employer
  let m = full.match(/\b(Employer|Company|Employer Name|Organisation)\s*[:\-]?\s*(.+)/i);
  if (m) out.employer = (m[2] ?? '').split('\n')[0]?.trim();

  // Employee name
  m = full.match(/\b(Employee Name|Employee|Name)\s*[:\-]?\s*(.+)/i);
  if (m) out.employeeName = (m[2] ?? '').split('\n')[0]?.trim();

  // Gross
  m = full.match(/\b(Gross\s*(Pay|Salary|Earnings|Income))\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  if (m) out.grossPay = toAmount(m[3]);
  // Net
  m = full.match(/\b(Net\s*(Pay|Salary|Earnings|Income))\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  if (m) out.netPay = toAmount(m[3]);

  // Pay Date (DD/MM/YYYY or YYYY-MM-DD)
  m = full.match(/\b(Pay\s*Date|Payment\s*Date|Date|Period\s*End)\s*[:\-]?\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})/i);
  if (m) {
    const s = m[2];
    const dmy = s?.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    const ymd = s?.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/);
    if (dmy) out.payDate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`; else if (ymd) out.payDate = `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }

  // Period: prefer explicit date range
  const pr = full.match(/(Pay\s*Period|Period|For\s*the\s*period)\s*[:\-]?\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4}).{0,20}(to|-)\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4})/i);
  if (pr) {
    const toIso = (s: string | undefined) => {
      if (!s) return '';
      const a = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
      return a ? `${a[3]}-${a[2]}-${a[1]}` : s;
    };
    const start = pr[2] ?? '';
    const end = pr[4] ?? '';
    out.period = `${toIso(start)} to ${toIso(end)}`;
  } else {
    m = full.match(/\b(Pay\s*Period|Period|For\s*the\s*period)\s*[:\-]?\s*([^\n]+)/i);
    if (m) out.period = (m[2] ?? '').trim();
  }

  // Deductions (best-effort patterns matching label then amount on same line)
  const firstNonYtd = (re: RegExp): number | undefined => {
    const rx = new RegExp(re, 'ig');
    let match: RegExpExecArray | null;
    while ((match = rx.exec(full))) {
      const lineStart = Math.max(0, full.lastIndexOf('\n', match.index));
      const line = full.slice(lineStart, full.indexOf('\n', match.index) === -1 ? undefined : full.indexOf('\n', match.index));
      if (!/\b(YTD|Year\s*to\s*Date)\b/i.test(line)) {
        return toAmount(match[2] || match[1]);
      }
    }
    return undefined;
  };
  const getAmt = (re: RegExp): number | undefined => {
    const mm = full.match(re);
    return mm ? toAmount(mm[2] || mm[1]) : undefined;
  };
  out.taxation = firstNonYtd(/\b(Tax|Taxation|PAYE)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/);
  out.unionFees = getAmt(/\b(Union\s*Fees?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.pensionProvident = getAmt(/\b(Pension|Provident|Retirement)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.medicalAid = getAmt(/\b(Medical\s*(Aid|Insurance))\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.assurance = getAmt(/\b(Assurance|Life\s*Cover)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.payslipAdminOrders = getAmt(/\b(Admin(istrative)?\s*Orders?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.garnisheeOrders = getAmt(/\b(Garnishee\s*Orders?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.otherDeductions = getAmt(/\b(Other\s*Deductions?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.housingDeductions = getAmt(/\b(Housing\s*Deductions?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.vehicleDeductions = getAmt(/\b(Vehicle\s*Deductions?|Car\s*Allowance)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);
  out.nonCurrentMonthDeductions = getAmt(/\b(Non[-\s]*current\s*Month\s*Deductions?)\b[^\n]*?((?:NAD|ZAR|R|N\$|\$)?\s*[0-9][0-9,·\s]*\.?\d{0,2})/i);

  return out;
}


