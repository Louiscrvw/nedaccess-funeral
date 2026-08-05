/**
 * Shared in-memory cache for GET /lookups/:category (public read path).
 *
 * Extracted from routes/lookups.ts so admin write endpoints (dropdown categories/values
 * maintenance) can invalidate a category's cached entries immediately after a mutation,
 * instead of end users seeing stale options for up to TEN_MIN_MS.
 */

export type LookupCacheEntry = { data: Array<{ value: string; label: string }>; expiresAt: number };

const cache = new Map<string, LookupCacheEntry>();

export const TEN_MIN_MS = 10 * 60 * 1000;

function keyFor(category: string, parentValue?: string | null): string {
	return parentValue ? `${category}:parent:${parentValue}` : category;
}

export function getCachedLookup(category: string, parentValue?: string | null): LookupCacheEntry | undefined {
	const entry = cache.get(keyFor(category, parentValue));
	if (entry && entry.expiresAt > Date.now()) return entry;
	return undefined;
}

export function setCachedLookup(
	category: string,
	parentValue: string | null | undefined,
	data: Array<{ value: string; label: string }>
): void {
	cache.set(keyFor(category, parentValue), { data, expiresAt: Date.now() + TEN_MIN_MS });
}

/**
 * Evict every cached entry for a category (including per-parentValue cascading
 * entries) after an admin write, so the next read is served fresh from the DB.
 */
export function invalidateLookupCategory(category: string): void {
	const prefix = `${category}:parent:`;
	for (const key of cache.keys()) {
		if (key === category || key.startsWith(prefix)) {
			cache.delete(key);
		}
	}
}
