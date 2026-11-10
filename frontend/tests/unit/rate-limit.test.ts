import { afterEach, describe, expect, it, vi } from 'vitest';

import { rateLimit } from '@/backend/rate-limit/memory';

afterEach(() => {
  vi.useRealTimers();
});

describe('in-memory rate limiting', () => {
  it('allows requests up to the limit, then reports retry time', () => {
    const key = `test:${Math.random()}`;

    expect(rateLimit(key, 2, 60_000)).toMatchObject({ ok: true });
    expect(rateLimit(key, 2, 60_000)).toMatchObject({ ok: true });

    const blocked = rateLimit(key, 2, 60_000);

    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.retryAfterMs).toBeGreaterThan(0);
    }
  });

  it('uses independent buckets per key', () => {
    const first = `test:${Math.random()}`;
    const second = `test:${Math.random()}`;

    rateLimit(first, 1, 60_000);
    expect(rateLimit(first, 1, 60_000).ok).toBe(false);
    expect(rateLimit(second, 1, 60_000).ok).toBe(true);
  });

  it('resets after the window elapses', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-03T12:00:00.000Z'));
    const key = `test:${Math.random()}`;

    expect(rateLimit(key, 1, 1_000).ok).toBe(true);
    expect(rateLimit(key, 1, 1_000).ok).toBe(false);

    vi.setSystemTime(new Date('2026-11-03T12:00:02.000Z'));
    expect(rateLimit(key, 1, 1_000).ok).toBe(true);
  });
});

describe('in-memory rate limiting internals', () => {
  // These tests assert exact bucket counts, so they run against a fresh
  // module instance to stay independent of buckets from earlier tests.
  async function freshModule() {
    vi.resetModules();
    return import('@/backend/rate-limit/memory');
  }

  it('bounds tracked buckets at the hard cap', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-03T12:00:00.000Z'));
    const { rateLimit, trackedBucketCount } = await freshModule();

    for (let i = 0; i < 5_000; i += 1) {
      expect(rateLimit(`cap:${i}`, 5, 60_000).ok).toBe(true);
    }

    expect(trackedBucketCount()).toBe(5_000);

    expect(rateLimit('cap:fresh', 5, 60_000).ok).toBe(true);
    expect(trackedBucketCount()).toBeLessThanOrEqual(5_000);

    // The bucket closest to reset (the first inserted) was evicted, so it
    // starts a fresh window instead of staying blocked.
    expect(rateLimit('cap:0', 5, 60_000)).toMatchObject({ ok: true });
  });

  it('sweeps stale buckets once enough calls accumulate', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-03T12:00:00.000Z'));
    const { rateLimit, trackedBucketCount } = await freshModule();

    for (let i = 0; i < 100; i += 1) {
      rateLimit(`sweep:${i}`, 5, 1_000);
    }

    expect(trackedBucketCount()).toBeGreaterThanOrEqual(100);

    vi.setSystemTime(new Date('2026-11-03T12:01:00.000Z'));

    for (let i = 0; i < 1_000; i += 1) {
      rateLimit(`sweep:trigger:${i}`, 5, 60_000);
    }

    // The periodic sweep removed the expired buckets; only the live
    // trigger buckets remain.
    expect(trackedBucketCount()).toBe(1_000);
  });

  it('peek reports blocked state without counting a new request', async () => {
    const { peekRateLimit, rateLimit } = await freshModule();
    const key = `peek:${Math.random()}`;

    expect(peekRateLimit(key)).toEqual({ blocked: false, retryAfterMs: 0 });

    rateLimit(key, 2, 60_000);
    expect(peekRateLimit(key).blocked).toBe(false);
    expect(rateLimit(key, 2, 60_000).ok).toBe(true);

    const peeked = peekRateLimit(key);

    expect(peeked.blocked).toBe(true);
    expect(peeked.retryAfterMs).toBeGreaterThan(0);
  });
});
