import 'server-only';

import { cookies, headers } from 'next/headers';

import type { StoreCurrency } from '@/types/domain';

export const CURRENCY_COOKIE = 'store_currency';
export const CURRENCY_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

const GEO_COUNTRY_HEADERS = [
  'x-vercel-ip-country',
  'cf-ipcountry',
  'x-country-code',
];

export function parseStoreCurrency(
  value: string | null | undefined,
): StoreCurrency | null {
  const normalized = value?.trim().toUpperCase();

  return normalized === 'PKR' || normalized === 'USD' ? normalized : null;
}

/** Best-effort buyer country from edge/CDN headers. Never trusted for authz. */
export function detectRequestCountry(requestHeaders: Headers): string | null {
  for (const name of GEO_COUNTRY_HEADERS) {
    const value = requestHeaders.get(name)?.trim().toUpperCase();

    if (value && /^[A-Z]{2}$/.test(value)) {
      return value;
    }
  }

  return null;
}

/**
 * Pakistan is charged in PKR; every other known country defaults to USD.
 * Without geo information the store assumes its home market (PKR).
 */
export function defaultCurrencyForCountry(country: string | null): StoreCurrency {
  return country && country !== 'PK' ? 'USD' : 'PKR';
}

export type ResolvedStoreCurrency = {
  currency: StoreCurrency;
  country: string | null;
  source: 'cookie' | 'geo' | 'default';
};

/**
 * Pure resolution core: an explicit buyer choice (cookie) always wins, geo is
 * only the display default, and the store falls back to its home currency.
 */
export function resolveStoreCurrencyFrom(
  cookieValue: string | null | undefined,
  country: string | null,
): ResolvedStoreCurrency {
  const cookieCurrency = parseStoreCurrency(cookieValue);

  if (cookieCurrency) {
    return { currency: cookieCurrency, country, source: 'cookie' };
  }

  if (country) {
    return {
      currency: defaultCurrencyForCountry(country),
      country,
      source: 'geo',
    };
  }

  return { currency: 'PKR', country: null, source: 'default' };
}

export async function resolveStoreCurrency(): Promise<ResolvedStoreCurrency> {
  const [cookieStore, requestHeaders] = await Promise.all([
    cookies(),
    headers(),
  ]);

  return resolveStoreCurrencyFrom(
    cookieStore.get(CURRENCY_COOKIE)?.value,
    detectRequestCountry(requestHeaders),
  );
}
