type Jsonish = null | boolean | number | string | Jsonish[] | { [k: string]: Jsonish };

const MASK = '***';

const SENSITIVE_KEY_PARTS = [
  'idnumber',
  'identificationnumber',
  'govtid',
  'id_number',
  'accountnumber',
  'account_number',
  'bankaccount',
  'phone',
  'phonevalue',
  'cell',
  'mobile',
  'email',
  'addrline',
  'clientsecret',
  'secret',
  'password',
  'token',
  'authorization',
  'x-ibm-client-secret',
];

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase();
  return SENSITIVE_KEY_PARTS.some((p) => k.includes(p));
}

function maskStringByPattern(s: string): string {
  // Mask long digit sequences that are likely to be ID/account numbers.
  // Keep last 3 digits for debugging.
  return s.replace(/\d{8,}/g, (m) => `${MASK}${m.slice(-3)}`);
}

export function maskPii(value: unknown): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') return maskStringByPattern(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;

  if (Array.isArray(value)) return value.map((v) => maskPii(v));

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (isSensitiveKey(k)) {
        out[k] = v == null ? v : MASK;
      } else {
        out[k] = maskPii(v);
      }
    }
    return out;
  }

  return value;
}

export function safeJsonStringify(value: unknown): string | null {
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

