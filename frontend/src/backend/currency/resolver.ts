import 'server-only';

import { cookies, headers } from 'next/headers';

import type { StoreCurrency } from '@/types/domain';

export const CURRENCY_COOKIE = 'store_currency';
export const CURRENCY_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

// Only platform-set geo headers are trusted. The deployment platform
// (Vercel/Cloudflare) overwrites these at the edge; a generic
// "x-country-code" header is client-spoofable and is not accepted.
const GEO_COUNTRY_HEADERS = ['x-vercel-ip-country', 'cf-ipcountry'];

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
 * Unknown geo fails closed in production: without a platform geo header
 * the visitor is treated as international (USD, card only), so a stripped
 * or missing header can never unlock PKR pricing or manual payments.
 * Outside production (local development) the home market is assumed.
 */
function unknownGeoIsPakistan(): boolean {
  return process.env.NODE_ENV !== 'production';
}

/**
 * Pakistan is charged in PKR; every other known country defaults to USD.
 */
export function defaultCurrencyForCountry(country: string | null): StoreCurrency {
  if (country) {
    return country === 'PK' ? 'PKR' : 'USD';
  }

  return unknownGeoIsPakistan() ? 'PKR' : 'USD';
}

/**
 * Owner rule (2026-12-11): PKR pricing and the JazzCash/Easypaisa manual
 * payment route are Pakistan-only. A known non-PK country is never treated
 * as the Pakistan market, and in production unknown geo fails closed.
 */
export function isPakistanMarket(country: string | null): boolean {
  if (country) {
    return country === 'PK';
  }

  return unknownGeoIsPakistan();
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

  return {
    currency: defaultCurrencyForCountry(null),
    country: null,
    source: 'default',
  };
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
