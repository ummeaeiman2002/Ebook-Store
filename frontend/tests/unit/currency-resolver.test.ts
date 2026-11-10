import { describe, expect, it } from 'vitest';

import {
  CURRENCY_COOKIE,
  defaultCurrencyForCountry,
  detectRequestCountry,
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
  it('reads the country from Vercel, Cloudflare, or custom headers', () => {
    expect(
      detectRequestCountry(new Headers({ 'x-vercel-ip-country': 'PK' })),
    ).toBe('PK');
    expect(detectRequestCountry(new Headers({ 'cf-ipcountry': 'AE' }))).toBe(
      'AE',
    );
    expect(detectRequestCountry(new Headers({ 'x-country-code': 'gb' }))).toBe(
      'GB',
    );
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

describe('resolveStoreCurrencyFrom', () => {
  it('lets an explicit buyer choice beat geo detection', () => {
    expect(resolveStoreCurrencyFrom('usd', 'PK')).toEqual({
      currency: 'USD',
      country: 'PK',
      source: 'cookie',
    });
    expect(resolveStoreCurrencyFrom('PKR', 'US')).toEqual({
      currency: 'PKR',
      country: 'US',
      source: 'cookie',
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

  it('uses the documented cookie name', () => {
    expect(CURRENCY_COOKIE).toBe('store_currency');
  });
});
