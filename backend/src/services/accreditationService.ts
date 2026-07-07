import { funeralInsuranceService } from './funeralInsuranceService';
import { logger } from '../utils/logger';

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CHECK_TIMEOUT_MS = 10_000; // don't block /products more than 10s on a cold cache miss

interface CacheEntry {
  accredited: boolean;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

/**
 * Check whether a broker is accredited to sell funeral products,
 * with a 30-minute in-memory cache keyed by agent number.
 *
 * Throws on API error — callers should catch and fail closed.
 */
export async function checkBrokerAccreditation(agentNumber: string): Promise<{ accredited: boolean }> {
  const now = Date.now();
  const cached = cache.get(agentNumber);
  if (cached && cached.expiresAt > now) {
    logger.info('[Accreditation] Cache hit', { agentNumber, accredited: cached.accredited });
    return { accredited: cached.accredited };
  }

  logger.info('[Accreditation] Cache miss — calling Nedbank API', { agentNumber });

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Accreditation check timed out after ${CHECK_TIMEOUT_MS}ms`)), CHECK_TIMEOUT_MS)
  );
  const result = await Promise.race([
    funeralInsuranceService.checkBrokerAccreditation(agentNumber),
    timeout,
  ]);

  cache.set(agentNumber, { accredited: result.accredited, expiresAt: now + CACHE_TTL_MS });
  logger.info('[Accreditation] Result cached', { agentNumber, accredited: result.accredited });

  return result;
}

/**
 * Evict a specific agent (or all agents) from the accreditation cache.
 * Useful if accreditation status needs to be re-checked immediately.
 */
export function clearAccreditationCache(agentNumber?: string): void {
  if (agentNumber) {
    cache.delete(agentNumber);
    logger.info('[Accreditation] Cache cleared for agent', { agentNumber });
  } else {
    cache.clear();
    logger.info('[Accreditation] Entire accreditation cache cleared');
  }
}
