import { describe, expect, it } from 'vitest';

import { reconcilePolarOrderAmount } from '@/backend/payments/polar/webhook';

const order = { amount_usd_cents: 499, currency: 'USD' };

function polarOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'polar_order_1',
    status: 'paid',
    currency: 'usd',
    subtotal_amount: 499,
    discount_amount: 0,
    tax_amount: 95,
    total_amount: 594,
    checkout_id: 'checkout_1',
    metadata: { order_id: '00000000-0000-0000-0000-000000000001' },
    ...overrides,
  };
}

describe('reconcilePolarOrderAmount', () => {
  it('accepts an exact subtotal match with tax added on top', () => {
    expect(reconcilePolarOrderAmount(order, polarOrder())).toEqual({
      ok: true,
    });
  });

  it('derives the subtotal from total minus tax when subtotal is absent', () => {
    expect(
      reconcilePolarOrderAmount(
        order,
        polarOrder({ subtotal_amount: null }),
      ),
    ).toEqual({ ok: true });
  });

  it('rejects an amount mismatch', () => {
    expect(
      reconcilePolarOrderAmount(order, polarOrder({ subtotal_amount: 299 })),
    ).toEqual({ ok: false, reason: 'amount mismatch' });
  });

  it('rejects a currency mismatch', () => {
    expect(
      reconcilePolarOrderAmount(order, polarOrder({ currency: 'eur' })),
    ).toEqual({ ok: false, reason: 'currency mismatch' });
  });

  it('rejects a discounted payment', () => {
    expect(
      reconcilePolarOrderAmount(order, polarOrder({ discount_amount: 100 })),
    ).toEqual({ ok: false, reason: 'unexpected discount' });
  });

  it('rejects non-USD orders', () => {
    expect(
      reconcilePolarOrderAmount(
        { amount_usd_cents: null, currency: 'PKR' },
        polarOrder(),
      ),
    ).toEqual({ ok: false, reason: 'order is not a USD order' });
  });
});
