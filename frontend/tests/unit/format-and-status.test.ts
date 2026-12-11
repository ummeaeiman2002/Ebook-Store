import { describe, expect, it } from 'vitest';

import { getLinkStatus } from '@/features/downloads/status';
import {
  formatDate,
  formatPkr,
  formatStorePrice,
  formatUsdCents,
} from '@/features/ebooks/format';
import { resolveEbookPrice } from '@/features/ebooks/price';
import { formatOrderAmount } from '@/features/orders/format';

describe('formatting', () => {
  it('formats PKR amounts without decimals', () => {
    expect(formatPkr(1500)).toContain('1,500');
  });

  it('formats USD cents as dollars', () => {
    expect(formatUsdCents(499)).toBe('$4.99');
    expect(formatUsdCents(0)).toBe('$0.00');
    expect(formatUsdCents(100000)).toBe('$1,000.00');
  });

  it('formats store prices per stored unit', () => {
    expect(formatStorePrice('PKR', 1500)).toContain('1,500');
    expect(formatStorePrice('USD', 1500)).toBe('$15.00');
  });

  it('resolves ebook prices with a PKR fallback for PKR-only ebooks', () => {
    const dualPriced = { price_pkr: 1500, price_usd_cents: 499 };

    expect(resolveEbookPrice(dualPriced, 'PKR')).toEqual({
      currency: 'PKR',
      amount: 1500,
      isPreorder: false,
      regularAmount: 1500,
      releaseAt: null,
    });
    expect(resolveEbookPrice(dualPriced, 'USD')).toEqual({
      currency: 'USD',
      amount: 499,
      isPreorder: false,
      regularAmount: 499,
      releaseAt: null,
    });

    const pkrOnly = { price_pkr: 1500, price_usd_cents: null };

    expect(resolveEbookPrice(pkrOnly, 'USD')).toEqual({
      currency: 'PKR',
      amount: 1500,
      isPreorder: false,
      regularAmount: 1500,
      releaseAt: null,
    });
    expect(resolveEbookPrice(pkrOnly, 'PKR')).toEqual({
      currency: 'PKR',
      amount: 1500,
      isPreorder: false,
      regularAmount: 1500,
      releaseAt: null,
    });
  });

  it('formats order amounts in the snapshot currency', () => {
    expect(
      formatOrderAmount({
        amount_pkr: 1500,
        amount_usd_cents: null,
        currency: 'PKR',
      }),
    ).toContain('1,500');

    expect(
      formatOrderAmount({
        amount_pkr: null,
        amount_usd_cents: 499,
        currency: 'USD',
      }),
    ).toBe('$4.99');

    expect(
      formatOrderAmount({
        amount_pkr: null,
        amount_usd_cents: null,
        currency: 'USD',
      }),
    ).toBe('—');
  });

  it('handles invalid dates safely', () => {
    expect(formatDate('not-a-date')).toBe('Unknown date');
    expect(formatDate('2026-11-03T00:00:00.000Z')).not.toBe('Unknown date');
  });
});

describe('download link status', () => {
  const now = Date.parse('2026-11-03T12:00:00.000Z');

  it('prefers revocation over expiry', () => {
    expect(
      getLinkStatus(
        '2026-11-03T12:05:00.000Z',
        '2026-11-03T12:01:00.000Z',
        now,
      ),
    ).toBe('revoked');
    expect(
      getLinkStatus('2026-11-03T11:59:00.000Z', null, now),
    ).toBe('expired');
    expect(getLinkStatus('2026-11-03T12:01:00.000Z', null, now)).toBe(
      'active',
    );
  });
});
