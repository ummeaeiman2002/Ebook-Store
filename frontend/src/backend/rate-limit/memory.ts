type RateLimitEntry = {
  count: number;
  limit: number;
  resetAt: number;
  lastAccessAt: number;
};

const buckets = new Map<string, RateLimitEntry>();
const MAX_TRACKED_KEYS = 5_000;
const SWEEP_INTERVAL_CALLS = 1_000;

let callsSinceSweep = 0;

function sweepExpired(now: number): void {
  for (const [key, entry] of buckets) {
    if (entry.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

/**
 * Evicts the least recently used bucket. Evicting by nearest reset would
 * let an attacker flood junk keys to drop a victim's bucket (for example
 * the admin-login account bucket) and reset its count; LRU eviction drops
 * the stalest keys instead, and actively-used buckets stay protected.
 * Note: counters are per-instance memory. On multi-instance serverless
 * deployments limits multiply per instance; move to a shared store
 * (Supabase/Upstash) if abuse appears.
 */
function evictLeastRecentlyUsed(excludeKey: string): void {
  let evictKey: string | null = null;
  let oldestAccess = Number.POSITIVE_INFINITY;

  for (const [key, entry] of buckets) {
    if (key === excludeKey) {
      continue;
    }

    if (entry.lastAccessAt < oldestAccess) {
      oldestAccess = entry.lastAccessAt;
      evictKey = key;
    }
  }

  if (evictKey !== null) {
    buckets.delete(evictKey);
  }
}

function makeRoom(key: string, now: number): void {
  if (buckets.size < MAX_TRACKED_KEYS) {
    return;
  }

  sweepExpired(now);

  if (buckets.size < MAX_TRACKED_KEYS) {
    return;
  }

  evictLeastRecentlyUsed(key);
}

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterMs: number };

export type RateLimitPeek = { blocked: boolean; retryAfterMs: number };

export function rateLimit(
  key: string,
  limit = 5,
  windowMs = 10 * 60 * 1000,
): RateLimitResult {
  const now = Date.now();

  callsSinceSweep += 1;

  if (callsSinceSweep >= SWEEP_INTERVAL_CALLS) {
    callsSinceSweep = 0;
    sweepExpired(now);
  }

  const entry = buckets.get(key);

  if (!entry || entry.resetAt <= now) {
    makeRoom(key, now);
    buckets.set(key, {
      count: 1,
      limit,
      resetAt: now + windowMs,
      lastAccessAt: now,
    });
    return { ok: true, remaining: limit - 1 };
  }

  entry.lastAccessAt = now;

  if (entry.count >= entry.limit) {
    return { ok: false, retryAfterMs: entry.resetAt - now };
  }

  entry.count += 1;
  return { ok: true, remaining: limit - entry.count };
}

export function peekRateLimit(key: string): RateLimitPeek {
  const entry = buckets.get(key);

  if (!entry) {
    return { blocked: false, retryAfterMs: 0 };
  }

  const now = Date.now();

  if (entry.resetAt <= now) {
    return { blocked: false, retryAfterMs: 0 };
  }

  return {
    blocked: entry.count >= entry.limit,
    retryAfterMs: entry.resetAt - now,
  };
}

export function trackedBucketCount(): number {
  return buckets.size;
}

/** Clears one bucket (for example after a successful admin sign-in). */
export function resetRateLimit(key: string): void {
  buckets.delete(key);
}
