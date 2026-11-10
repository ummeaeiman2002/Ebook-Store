import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

async function freshDisplayModule() {
  vi.resetModules();
  return import('@/backend/currency/display');
}

const originalFetch = globalThis.fetch;

describe('local-currency price display', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('builds a local primary price with the exact USD charge note', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        result: 'success',
        rates: { AED: 3.6725, GBP: 0.79 },
      }),
    })) as unknown as typeof fetch;

    const { buildLocalPriceDisplay } = await freshDisplayModule();

    const display = await buildLocalPriceDisplay(499, 'AE');

    expect(display).not.toBeNull();
    expect(display?.primary).toContain('AED');
    expect(display?.primary).toContain('18.33');
    expect(display?.note).toBe('Charged in USD ($4.99)');
  });

  it('returns null for the US, unmapped countries, and no geo data', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { USD: 1 } }),
    })) as unknown as typeof fetch;

    const { buildLocalPriceDisplay, localCurrencyForCountry } =
      await freshDisplayModule();

    expect(await buildLocalPriceDisplay(499, 'US')).toBeNull();
    expect(await buildLocalPriceDisplay(499, 'ZZ')).toBeNull();
    expect(await buildLocalPriceDisplay(499, null)).toBeNull();
    expect(localCurrencyForCountry('ZZ')).toBeNull();
    expect(localCurrencyForCountry(null)).toBeNull();
  });

  it('drops whole-unit formatting for large-value currencies', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { INR: 84 } }),
    })) as unknown as typeof fetch;

    const { buildLocalPriceDisplay } = await freshDisplayModule();

    const display = await buildLocalPriceDisplay(499, 'IN');

    expect(display?.primary).toBe('₹419');
    expect(display?.primary).not.toContain('419.');
  });

  it('formats small-value currencies with two decimals', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { GBP: 0.79 } }),
    })) as unknown as typeof fetch;

    const { buildLocalPriceDisplay } = await freshDisplayModule();

    const display = await buildLocalPriceDisplay(499, 'GB');

    expect(display?.primary).toBe('£3.94');
  });

  it('always shows the exact USD amount in the charge note', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ result: 'success', rates: { GBP: 0.79 } }),
    })) as unknown as typeof fetch;

    const { buildLocalPriceDisplay } = await freshDisplayModule();

    const display = await buildLocalPriceDisplay(2599, 'GB');

    expect(display?.primary).toBe('£21');
    expect(display?.note).toBe('Charged in USD ($25.99)');
  });
});
