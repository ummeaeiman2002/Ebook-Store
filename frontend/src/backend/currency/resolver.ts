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

/**
 * Owner rule (2026-12-11): PKR pricing and the JazzCash/Easypaisa manual
 * payment route are Pakistan-only. A known non-PK country is never treated
 * as the Pakistan market; missing geo data (local development, headerless
 * proxies) falls back to the home market so the store stays usable.
 */
export function isPakistanMarket(country: string | null): boolean {
  return country === null || country === 'PK';
}

/** Manual bank/JazzCash/Easypaisa payment is offered to Pakistan only. */
export function canUseManualPayments(country: string | null): boolean {
  return isPakistanMarket(country);
}

/** Currencies a visitor from this country may check out in. */
export function allowedCurrenciesForCountry(
  country: string | null,
): StoreCurrency[] {
  return isPakistanMarket(country) ? ['PKR', 'USD'] : ['USD'];
}

export type ResolvedStoreCurrency = {
  currency: StoreCurrency;
  country: string | null;
  source: 'cookie' | 'geo' | 'default';
};

/**
 * Pure resolution core. A known non-PK country is always charged in USD:
 * the cookie can never move an international visitor into PKR checkout or
 * the Pakistan-only manual payment route. Pakistan (or unknown geo) keeps
 * the buyer's explicit cookie choice, then the geo default, then PKR.
 */
export function resolveStoreCurrencyFrom(
  cookieValue: string | null | undefined,
  country: string | null,
): ResolvedStoreCurrency {
  if (country && country !== 'PK') {
    return { currency: 'USD', country, source: 'geo' };
  }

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
