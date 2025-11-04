// Utilities for parsing/normalizing dates and currency amounts

export function normalizeAmount(input?: string | number | null): number | undefined {
  if (input === null || input === undefined) return undefined;
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  const s = String(input)
    .replace(/\s+/g, '')
    .replace(/[,·]/g, '')
    .replace(/(NAD|ZAR|R|N\$|\$)/gi, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

// Accepts DD/MM/YYYY, YYYY-MM-DD, DD-MM-YYYY; returns ISO YYYY-MM-DD if recognized
export function parseDateToISO(input?: string | null): string | undefined {
  if (!input) return undefined;
  const s = input.trim();
  let m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/); // DD/MM/YYYY
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/); // YYYY-MM-DD
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return undefined;
}


