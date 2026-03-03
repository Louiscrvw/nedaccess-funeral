const TTL_MS = 10 * 60 * 1000; // 10 minutes

interface CacheEntry {
	data: unknown;
	expiresAt: number;
}

const store = new Map<string, CacheEntry>();

export function cacheGet(key: string): unknown | null {
	const entry = store.get(key);
	if (!entry || Date.now() > entry.expiresAt) {
		store.delete(key);
		return null;
	}
	return entry.data;
}

export function cacheSet(key: string, data: unknown): void {
	store.set(key, { data, expiresAt: Date.now() + TTL_MS });
}
