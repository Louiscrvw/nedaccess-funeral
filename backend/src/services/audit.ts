import { LogsDataSource } from '../config/typeorm.logs';
import { AuditLog } from '../entities/logs/AuditLog';

export type AuditParams = {
  actorId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  applicationId?: string | null;
  ip?: string | null;
  meta?: Record<string, unknown> | null;
};

// Expanded PII protection guard
const KEY_DENYLIST: RegExp[] = [
  /^(email|e-?mail|contact(_?email)?|mail)$/i,
  /^(phone|mobile|mobi|tel|whats(app)?|contact(_?number)?|msisdn)$/i,
  /^(id(_?number)?|national[_-]?id|nid|nin|ssn|sin|nric|passport|driver(_?s)?[_-]?license|pan|aadhaar|aadhar|tax(_?id)?)$/i,
  /^(first|last|full|given|sur)name$/i,
  /^(dob|date[_-]?of[_-]?birth|birth(day|date))$/i,
  /^(address|street|city|state|province|region|postal|zip(code)?|country)$/i,
];

const VALUE_PII_DETECTORS: Array<(v: unknown) => boolean> = [
  // email-like
  (v) => typeof v === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
  // phone-like (10–15 digits after stripping formatting)
  (v) => typeof v === 'string' && (() => { const digits = v.replace(/[^0-9]/g, ''); return digits.length >= 10 && digits.length <= 15; })(),
  // id-like (long alphanum with few separators)
  (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,}$/.test(v) && !/^(true|false|null|undefined)$/i.test(v),
];

const KEY_ALLOWLIST: RegExp[] = [
  /^(count|total|attempts?|success(es)?|failed)$/i,
  /^doc_(key|type)$/i,
  /^duration_ms$/i,
  /^(bytes|size|status|code)$/i,
];

function isSensitiveKey(key: string): boolean {
  return KEY_DENYLIST.some((rx) => rx.test(key));
}

function looksLikePIIValue(value: unknown): boolean {
  return VALUE_PII_DETECTORS.some((fn) => fn(value));
}

function isAllowedKey(key: string): boolean {
  return KEY_ALLOWLIST.some((rx) => rx.test(key));
}

function sanitizeMeta(meta: unknown, depth = 0): Record<string, unknown> | null {
  if (!meta || typeof meta !== 'object' || depth > 3) return null;

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta as Record<string, unknown>)) {
    if (isSensitiveKey(key)) continue;

    if (Array.isArray(value)) {
      const cleanedArray = value
        .map((item) => (typeof item === 'object' ? sanitizeMeta(item, depth + 1) : (looksLikePIIValue(item) ? undefined : item)))
        .filter((v) => v !== undefined && v !== null);
      if (cleanedArray.length > 0 && isAllowedKey(key)) out[key] = cleanedArray;
      continue;
    }

    if (value && typeof value === 'object') {
      const nested = sanitizeMeta(value, depth + 1);
      if (nested && (isAllowedKey(key) || Object.keys(nested).length > 0)) out[key] = nested;
      continue;
    }

    if (looksLikePIIValue(value)) continue;

    // Only keep safe primitives or allowed keys; trim very long strings
    if (typeof value === 'string') {
      const trimmed = value.length > 256 ? value.slice(0, 256) : value;
      if (isAllowedKey(key) || /^[A-Za-z0-9_.-]{1,256}$/.test(trimmed)) out[key] = trimmed;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return Object.keys(out).length ? out : null;
}

export async function audit(params: AuditParams): Promise<AuditLog> {
  if (!LogsDataSource.isInitialized) {
    await LogsDataSource.initialize();
  }
  const repo = LogsDataSource.getRepository(AuditLog);
  const entry = repo.create({
    actorId: params.actorId,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    applicationId: params.applicationId ?? null,
    ip: params.ip ?? null,
    meta: sanitizeMeta(params.meta),
  });
  return await repo.save(entry);
}
