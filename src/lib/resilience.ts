/**
 * Resilience, Rate-Limiting & In-Memory TTL Cache helpers for high-concurrency Me&U sessions.
 * Prevents duplicate rapid taps (likes, follows, poll votes, message sends) and absorbs
 * brief network drops gracefully with exponential backoff.
 */

const actionTimestamps = new Map<string, number>();

/** Returns true if an action key is allowed to run right now (throttle window in ms). */
export function allowThrottledAction(key: string, cooldownMs = 650): boolean {
  const now = Date.now();
  const prev = actionTimestamps.get(key) || 0;
  if (now - prev < cooldownMs) return false;
  actionTimestamps.set(key, now);
  return true;
}

/** Retries transient failures (network drops / 502 / 503 / 504) using exponential backoff. */
export async function withBackoffRetry<T>(
  task: () => Promise<T>,
  retries = 2,
  baseDelayMs = 450,
  shouldRetry?: (err: unknown) => boolean
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await task();
    } catch (err) {
      lastErr = err;
      const canRetry = shouldRetry ? shouldRetry(err) : true;
      if (!canRetry || i === retries) throw err;
      const wait = baseDelayMs * Math.pow(2, i);
      await new Promise((r) => window.setTimeout(r, wait));
    }
  }
  throw lastErr;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/** Simple bounded in-memory TTL cache to avoid redundant feed reads on rapid tab switches. */
export function createMemoryCache<T>(defaultTtlMs = 20_000, maxEntries = 50) {
  const store = new Map<string, CacheEntry<T>>();
  return {
    get(key: string): T | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (Date.now() > entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    set(key: string, value: T, ttlMs = defaultTtlMs) {
      if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey) store.delete(oldestKey);
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    invalidate(prefix?: string) {
      if (!prefix) {
        store.clear();
        return;
      }
      for (const key of Array.from(store.keys())) {
        if (key.startsWith(prefix)) store.delete(key);
      }
    },
  };
}
