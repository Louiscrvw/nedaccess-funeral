import { apiPayloadTemplates as QTemplates } from '../queries';

type CacheKey = string; // `${serviceKey}|${environment}`

type CacheEntry = {
  loadedAtMs: number;
  templatesByOperation: Record<string, string>;
};

const TTL_MS = 24 * 60 * 60 * 1000; // 24h

const cache = new Map<CacheKey, CacheEntry>();

function keyOf(serviceKey: string, environment: string): CacheKey {
  return `${serviceKey}|${String(environment || '').toUpperCase()}`;
}

export function invalidatePayloadTemplates(serviceKey: string, environment: string): void {
  cache.delete(keyOf(serviceKey, environment));
}

export async function getPayloadTemplateJson(params: {
  serviceKey: string;
  environment: string;
  operation: string;
}): Promise<string | null> {
  const serviceKey = params.serviceKey;
  const environment = String(params.environment || '').toUpperCase();
  const operation = params.operation;
  const k = keyOf(serviceKey, environment);

  const now = Date.now();
  const existing = cache.get(k);
  if (existing && now - existing.loadedAtMs < TTL_MS) {
    return existing.templatesByOperation[operation] ?? null;
  }

  const rows = await QTemplates.listPayloadTemplates(serviceKey, environment);
  const templatesByOperation: Record<string, string> = {};
  for (const r of rows) {
    templatesByOperation[r.operation] = r.template_json;
  }
  cache.set(k, { loadedAtMs: now, templatesByOperation });
  return templatesByOperation[operation] ?? null;
}

