import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The rates module caches its fetch result in module state, so every test
 * re-imports a fresh copy (lesson from the rate-limit tests).
 */
async function freshRatesModule() {
  vi.resetModules();
  return import('@/backend/currency/rates');
}

function successfulRatesResponse(rates: Record<string, number>) {
  return {
    ok: true,
    json: async () => ({ result: 'success', rates }),
  };
}

const originalFetch = globalThis.fetch;

describe('USD exchange rates', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('fetches live rates and merges them over the fallback table', async () => {
    const fetchMock = vi.fn(async () =>
      successfulRatesResponse({ AED: 3.7, GBP: 0.78, PKR: 281 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { getUsdRates } = await freshRatesModule();
    const rates = await getUsdRates();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rates.GBP).toBe(0.78);
    expect(rates.INR).toBeGreaterThan(0); // from the fallback table
    expect(rates.USD).toBe(1);
  });

  it('serves cached rates without refetching within the TTL', async () => {
    const fetchMock = vi.fn(async () => successfulRatesResponse({}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { getUsdRates } = await freshRatesModule();

    await getUsdRates();
    await getUsdRates();
    vi.advanceTimersByTime(11 * 60 * 60 * 1000);
    await getUsdRates();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60 * 60 * 1000);
    await getUsdRates();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the static table when the API fails', async () => {
    const fetchMock = vi.fn(async () => {
      throw new DOMException('network down', 'AbortError');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { FALLBACK_USD_RATES, getUsdRates } = await freshRatesModule();
    const rates = await getUsdRates();

    expect(rates).toEqual({ ...FALLBACK_USD_RATES });
  });

  it('falls back when the API returns a malformed payload', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'error' }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { FALLBACK_USD_RATES, getUsdRates } = await freshRatesModule();

    expect(await getUsdRates()).toEqual({ ...FALLBACK_USD_RATES });
  });

  it('retries the API after a failure instead of waiting the full TTL', async () => {
    let failing = true;
    const fetchMock = vi.fn(async () => {
      if (failing) {
        throw new Error('temporary outage');
      }
      return successfulRatesResponse({ GBP: 0.8 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { getUsdRates } = await freshRatesModule();

    expect((await getUsdRates()).GBP).not.toBe(0.8);

    failing = false;
    vi.advanceTimersByTime(11 * 60 * 1000);
    expect((await getUsdRates()).GBP).toBe(0.8);
  });

  it('converts USD cents for display and rejects unknown currencies', async () => {
    globalThis.fetch = vi.fn(async () =>
      successfulRatesResponse({ AED: 3.6725, GBP: 0.79 }),
    ) as unknown as typeof fetch;

    const { convertUsdCents } = await freshRatesModule();

    expect(await convertUsdCents(499, 'aed')).toBeCloseTo(18.325775, 6);
    expect(await convertUsdCents(499, 'gbp')).toBeCloseTo(3.9421, 6);
    expect(await convertUsdCents(499, 'XYZ')).toBeNull();
  });
});
