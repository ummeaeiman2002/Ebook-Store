import 'server-only';

import { z } from 'zod';

import { logWarn } from '@/backend/lib/logger';

const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
const RATES_TTL_MS = 12 * 60 * 60 * 1000;
const RATES_FAILURE_RETRY_MS = 10 * 60 * 1000;
const RATES_TIMEOUT_MS = 4_000;

/**
 * Static USD rates used when the live table cannot be fetched (offline, API
 * outage, cold start). Approximate display only — never used for charging.
 */
export const FALLBACK_USD_RATES: Readonly<Record<string, number>> = {
  AED: 3.67,
  AUD: 1.52,
  BDT: 118,
  CAD: 1.37,
  EUR: 0.92,
  GBP: 0.79,
  INR: 84,
  KES: 129,
  LKR: 300,
  MYR: 4.45,
  NGN: 1550,
  NPR: 134,
  NZD: 1.66,
  PKR: 278,
  QAR: 3.64,
  SAR: 3.75,
  SGD: 1.34,
  TRY: 34,
  USD: 1,
  ZAR: 18,
};

const ratesResponseSchema = z.object({
  result: z.string(),
  rates: z.record(z.string(), z.number()),
});

type RatesCache = {
  rates: Record<string, number>;
  fetchedAt: number;
  ttlMs: number;
};

let ratesCache: RatesCache | null = null;
let inflightRates: Promise<Record<string, number>> | null = null;

async function fetchUsdRates(): Promise<Record<string, number> | null> {
  try {
    const response = await fetch(RATES_URL, {
      cache: 'no-store',
      signal: AbortSignal.timeout(RATES_TIMEOUT_MS),
    });

    if (!response.ok) {
      logWarn('Exchange rates request rejected', { status: response.status });
      return null;
    }

    const payload: unknown = await response.json();
    const parsed = ratesResponseSchema.safeParse(payload);

    if (!parsed.success || parsed.data.result !== 'success') {
      logWarn('Exchange rates payload was invalid');
      return null;
    }

    return parsed.data.rates;
  } catch (error) {
    logWarn('Exchange rates request failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

async function fetchAndCacheUsdRates(): Promise<Record<string, number>> {
  const fetched = await fetchUsdRates();

  ratesCache = fetched
    ? {
        rates: { ...FALLBACK_USD_RATES, ...fetched },
        fetchedAt: Date.now(),
        ttlMs: RATES_TTL_MS,
      }
    : {
        rates: { ...FALLBACK_USD_RATES },
        fetchedAt: Date.now(),
        ttlMs: RATES_FAILURE_RETRY_MS,
      };

  return ratesCache.rates;
}

/**
 * USD-to-local-currency rates for approximate display. Backed by a module
 * cache with in-flight de-duplication; failures fall back to the static
 * table and retry after a short delay instead of on every render.
 */
export async function getUsdRates(): Promise<Record<string, number>> {
  if (ratesCache && Date.now() - ratesCache.fetchedAt < ratesCache.ttlMs) {
    return ratesCache.rates;
  }

  if (!inflightRates) {
    inflightRates = fetchAndCacheUsdRates().finally(() => {
      inflightRates = null;
    });
  }

  return inflightRates;
}

/**
 * Converts USD cents to an amount in the target currency for display.
 * Returns null when no usable rate exists.
 */
export async function convertUsdCents(
  usdCents: number,
  currencyCode: string,
): Promise<number | null> {
  const rates = await getUsdRates();
  const rate = rates[currencyCode.toUpperCase()];

  if (!Number.isFinite(rate) || rate <= 0) {
    return null;
  }

  return (usdCents / 100) * rate;
}
