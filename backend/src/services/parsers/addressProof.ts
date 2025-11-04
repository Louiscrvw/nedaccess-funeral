export type AddressProofFields = {
  name?: string | undefined;
  address?: string | undefined;
  provider?: string | undefined; // utility company, landlord, registrar
  issueDate?: string | undefined; // YYYY-MM-DD if parsed
  type?: 'UTILITY_BILL' | 'RENTAL_AGREEMENT' | 'DEED' | undefined;
};

function norm(s: string): string { return s.replace(/\s+/g, ' ').trim(); }

export function parseAddressProof(text: string): AddressProofFields {
  const lines = text.split(/\r?\n/).map((l) => norm(l)).filter(Boolean);
  const full = lines.join('\n');
  const out: AddressProofFields = {};

  // Detect type by keywords
  const upper = full.toUpperCase();
  if (upper.includes('UTILITY') || upper.includes('ELECTRIC') || upper.includes('WATER') || upper.includes('BILL')) out.type = 'UTILITY_BILL';
  else if (upper.includes('RENTAL') || upper.includes('LEASE') || upper.includes('TENANCY')) out.type = 'RENTAL_AGREEMENT';
  else if (upper.includes('DEED') || upper.includes('TITLE') || upper.includes('TRANSFER')) out.type = 'DEED';

  // Provider
  let m = full.match(/\b(Provider|Company|Issuer|Landlord|Utility|Bank|Municipality)\s*[:\-]?\s*([^\n]+)/i);
  if (m) out.provider = (m[2] ?? '').trim();
  else if (lines.length) out.provider = lines[0];

  // Name
  m = full.match(/\b(Name|Customer Name|Tenant Name)\s*[:\-]?\s*([^\n]+)/i);
  if (m) out.name = (m[2] ?? '').trim();

  // Address (naive: first line that looks like street and number)
  const addrLine = lines.find((l) => /\d+\s+.+/.test(l)) || lines.find((l) => /(Street|Road|Avenue|Ave\.|Rd\.|St\.|Block|Plot|Erf)/i.test(l));
  if (addrLine) out.address = addrLine;

  // Issue date
  m = full.match(/\b(Date|Issue Date|Issued)\s*[:\-]?\s*(\d{2}[\/\-]\d{2}[\/\-]\d{4}|\d{4}[\/\-]\d{2}[\/\-]\d{2})/i);
  if (m) {
    const s = m[2];
    const dmy = s?.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    const ymd = s?.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/);
    if (dmy) out.issueDate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`; else if (ymd) out.issueDate = `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  }

  return out;
}


