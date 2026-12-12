import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  allowedCurrenciesForCountry,
  canUseManualPayments,
  CURRENCY_COOKIE,
  defaultCurrencyForCountry,
  detectRequestCountry,
  isPakistanMarket,
  parseStoreCurrency,
  resolveStoreCurrencyFrom,
} from '@/backend/currency/resolver';

describe('parseStoreCurrency', () => {
  it('accepts PKR and USD in any casing', () => {
    expect(parseStoreCurrency('PKR')).toBe('PKR');
    expect(parseStoreCurrency('usd')).toBe('USD');
    expect(parseStoreCurrency(' Usd ')).toBe('USD');
  });

  it('rejects everything else', () => {
    expect(parseStoreCurrency('EUR')).toBeNull();
    expect(parseStoreCurrency('pkr-usd')).toBeNull();
    expect(parseStoreCurrency('')).toBeNull();
    expect(parseStoreCurrency(null)).toBeNull();
    expect(parseStoreCurrency(undefined)).toBeNull();
  });
});

describe('detectRequestCountry', () => {
  it('reads the country only from platform-set headers', () => {
    expect(
      detectRequestCountry(new Headers({ 'x-vercel-ip-country': 'PK' })),
    ).toBe('PK');
    expect(detectRequestCountry(new Headers({ 'cf-ipcountry': 'AE' }))).toBe(
      'AE',
    );
    // A generic client-set header must never unlock the Pakistan market.
    expect(
      detectRequestCountry(new Headers({ 'x-country-code': 'PK' })),
    ).toBeNull();
  });

  it('ignores malformed values and missing headers', () => {
    expect(detectRequestCountry(new Headers())).toBeNull();
    expect(
      detectRequestCountry(new Headers({ 'x-vercel-ip-country': 'PAK' })),
    ).toBeNull();
    expect(
      detectRequestCountry(new Headers({ 'x-vercel-ip-country': '' })),
    ).toBeNull();
  });

  it('prefers the first available header in order', () => {
    expect(
      detectRequestCountry(
        new Headers({
          'x-vercel-ip-country': 'PK',
          'cf-ipcountry': 'US',
        }),
      ),
    ).toBe('PK');
  });
});

describe('defaultCurrencyForCountry', () => {
  it('charges Pakistan in PKR and other countries in USD', () => {
    expect(defaultCurrencyForCountry('PK')).toBe('PKR');
    expect(defaultCurrencyForCountry('US')).toBe('USD');
    expect(defaultCurrencyForCountry('AE')).toBe('USD');
    expect(defaultCurrencyForCountry('IN')).toBe('USD');
  });

  it('falls back to the home market without geo data', () => {
    expect(defaultCurrencyForCountry(null)).toBe('PKR');
  });
});

describe('Pakistan market gating', () => {
  it('treats PK and missing geo data as the Pakistan market', () => {
    expect(isPakistanMarket('PK')).toBe(true);
    expect(isPakistanMarket(null)).toBe(true);
    expect(isPakistanMarket('US')).toBe(false);
    expect(isPakistanMarket('AE')).toBe(false);
  });

  it('allows manual payments for Pakistan only', () => {
    expect(canUseManualPayments('PK')).toBe(true);
    expect(canUseManualPayments(null)).toBe(true);
    expect(canUseManualPayments('GB')).toBe(false);
    expect(canUseManualPayments('IN')).toBe(false);
  });

  it('offers PKR checkout to Pakistan only', () => {
    expect(allowedCurrenciesForCountry('PK')).toEqual(['PKR', 'USD']);
    expect(allowedCurrenciesForCountry(null)).toEqual(['PKR', 'USD']);
    expect(allowedCurrenciesForCountry('US')).toEqual(['USD']);
  });

  it('fails closed for unknown geo in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(isPakistanMarket(null)).toBe(false);
    expect(canUseManualPayments(null)).toBe(false);
    expect(allowedCurrenciesForCountry(null)).toEqual(['USD']);
    expect(defaultCurrencyForCountry(null)).toBe('USD');
    expect(isPakistanMarket('PK')).toBe(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });
});

describe('resolveStoreCurrencyFrom', () => {
  it('lets a Pakistan buyer choice beat geo detection', () => {
    expect(resolveStoreCurrencyFrom('usd', 'PK')).toEqual({
      currency: 'USD',
      country: 'PK',
      source: 'cookie',
    });
  });

  it('forces USD for a known non-PK country, ignoring a PKR cookie', () => {
    expect(resolveStoreCurrencyFrom('PKR', 'US')).toEqual({
      currency: 'USD',
      country: 'US',
      source: 'geo',
    });
    expect(resolveStoreCurrencyFrom('PKR', 'AE')).toEqual({
      currency: 'USD',
      country: 'AE',
      source: 'geo',
    });
  });

  it('ignores a malformed cookie and falls back to geo', () => {
    expect(resolveStoreCurrencyFrom('EUR', 'US')).toEqual({
      currency: 'USD',
      country: 'US',
      source: 'geo',
    });
    expect(resolveStoreCurrencyFrom(null, 'PK')).toEqual({
      currency: 'PKR',
      country: 'PK',
      source: 'geo',
    });
  });

  it('defaults to PKR when neither cookie nor geo are available', () => {
    expect(resolveStoreCurrencyFrom(null, null)).toEqual({
      currency: 'PKR',
      country: null,
      source: 'default',
    });
    expect(resolveStoreCurrencyFrom('bogus', null)).toEqual({
      currency: 'PKR',
      country: null,
      source: 'default',
    });
  });

  it('production: PKR cookie honoured only with confirmed PK geo', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(resolveStoreCurrencyFrom('PKR', null)).toEqual({
      currency: 'USD',
      country: null,
      source: 'default',
    });
    expect(resolveStoreCurrencyFrom('PKR', 'PK')).toEqual({
      currency: 'PKR',
      country: 'PK',
      source: 'cookie',
    });
    expect(resolveStoreCurrencyFrom('USD', null).currency).toBe('USD');
    vi.unstubAllEnvs();
  });

  it('uses the documented cookie name', () => {
    expect(CURRENCY_COOKIE).toBe('store_currency');
  });
});
