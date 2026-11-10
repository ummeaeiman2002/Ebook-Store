import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function freshDisplayModule() {
  vi.resetModules();
  return import('@/backend/currency/display');
}

const originalFetch = globalThis.fetch;

describe('approximate local-currency display notes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('builds a labeled approximate note for a mapped country', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        result: 'success',
        rates: { AED: 3.6725, GBP: 0.79 },
      }),
    })) as unknown as typeof fetch;

    const { buildApproxLocalNote } = await freshDisplayModule();

    const note = await buildApproxLocalNote(499, 'AE');

    expect(note).toContain('AED');
    expect(note).toContain('approx.');
    expect(note).toContain('≈');
  });

  it('returns null for the US, unmapped countries, and no geo data', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { USD: 1 } }),
    })) as unknown as typeof fetch;

    const { buildApproxLocalNote, localCurrencyForCountry } =
      await freshDisplayModule();

    expect(await buildApproxLocalNote(499, 'US')).toBeNull();
    expect(await buildApproxLocalNote(499, 'ZZ')).toBeNull();
    expect(await buildApproxLocalNote(499, null)).toBeNull();
    expect(localCurrencyForCountry('ZZ')).toBeNull();
    expect(localCurrencyForCountry(null)).toBeNull();
  });

  it('drops whole-unit formatting for large-value currencies', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { INR: 84 } }),
    })) as unknown as typeof fetch;

    const { buildApproxLocalNote } = await freshDisplayModule();

    const note = await buildApproxLocalNote(499, 'IN');

    expect(note).toContain('₹419');
    expect(note).not.toContain('419.');
  });

  it('formats small-value currencies with two decimals', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { GBP: 0.79 } }),
    })) as unknown as typeof fetch;

    const { buildApproxLocalNote } = await freshDisplayModule();

    const note = await buildApproxLocalNote(499, 'GB');

    expect(note).toContain('£3.94');
  });
});
