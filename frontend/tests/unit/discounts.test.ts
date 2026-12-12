import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import {
  computeDiscountedAmount,
  normalizeDiscountCode,
  validateDiscountCode,
} from '@/backend/discounts/service';
import { createOrder } from '@/backend/orders/service';
import { reconcilePolarOrderAmount } from '@/backend/payments/polar/webhook';
import type { DiscountCode } from '@/types/domain';

const NOW = new Date('2026-12-12T00:00:00.000Z');

function fakeDiscount(overrides: Partial<DiscountCode> = {}): DiscountCode {
  return {
    id: 'code-1',
    code: 'EID20',
    percent_off: 20,
    ebook_id: null,
    expires_at: null,
    max_uses: null,
    uses_count: 0,
    active: true,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function discountLookupClient(
  discount: DiscountCode | null,
  pendingOrders = 0,
) {
  const client = {
    from(table: string) {
      const builder = {
        select() {
          return builder;
        },
        eq() {
          return builder;
        },
        gt() {
          return builder;
        },
        async maybeSingle() {
          return { data: discount, error: null };
        },
        then(
          resolve: (value: { count: number; error: null }) => void,
        ) {
          // Awaited directly by the pending-orders count query.
          resolve({
            count: table === 'orders' ? pendingOrders : 0,
            error: null,
          });
        },
      };
      return builder;
    },
  };
  return client as unknown as SupabaseClient;
}

describe('discount math', () => {
  it('applies percent off with rounding', () => {
    expect(computeDiscountedAmount(1000, 20)).toEqual({ discount: 200, total: 800 });
    expect(computeDiscountedAmount(599, 20)).toEqual({ discount: 120, total: 479 });
    expect(computeDiscountedAmount(600, 20)).toEqual({ discount: 120, total: 480 });
  });

  it('never produces a negative total', () => {
    expect(computeDiscountedAmount(100, 90).total).toBe(10);
    expect(computeDiscountedAmount(0, 50)).toEqual({ discount: 0, total: 0 });
  });

  it('never rounds a paid price down to a zero total', () => {
    // 5 units at 90% off rounds to a 5-unit discount; the total must
    // floor at 1 so a payment provider never sees a zero charge.
    expect(computeDiscountedAmount(5, 90)).toEqual({ discount: 4, total: 1 });
    expect(computeDiscountedAmount(1, 90)).toEqual({ discount: 0, total: 1 });
  });

  it('normalizes codes case-insensitively', () => {
    expect(normalizeDiscountCode('  eid20 ')).toBe('EID20');
  });
});

describe('discount validation', () => {
  it('accepts an active code', async () => {
    const result = await validateDiscountCode(
      discountLookupClient(fakeDiscount()),
      { code: 'eid20', ebookId: 'ebook-1', now: NOW },
    );
    expect(result.status).toBe('ok');
  });

  it('rejects unknown, inactive, expired, exhausted and wrong-ebook codes', async () => {
    expect(
      (await validateDiscountCode(discountLookupClient(null), {
        code: 'NOPE',
        ebookId: 'ebook-1',
        now: NOW,
      })).status,
    ).toBe('not-found');

    expect(
      (await validateDiscountCode(
        discountLookupClient(fakeDiscount({ active: false })),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('inactive');

    expect(
      (await validateDiscountCode(
        discountLookupClient(
          fakeDiscount({ expires_at: '2026-12-01T00:00:00.000Z' }),
        ),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('expired');

    expect(
      (await validateDiscountCode(
        discountLookupClient(fakeDiscount({ max_uses: 5, uses_count: 5 })),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('exhausted');

    expect(
      (await validateDiscountCode(
        discountLookupClient(fakeDiscount({ ebook_id: 'ebook-2' })),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('wrong-ebook');
  });

  it('counts pending orders holding the code toward max uses', async () => {
    // 3 paid uses + 2 pending orders fill a max of 5: new checkouts
    // must not oversell the cap while those orders race to pay.
    expect(
      (await validateDiscountCode(
        discountLookupClient(fakeDiscount({ max_uses: 5, uses_count: 3 }), 2),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('exhausted');

    expect(
      (await validateDiscountCode(
        discountLookupClient(fakeDiscount({ max_uses: 5, uses_count: 3 }), 1),
        { code: 'EID20', ebookId: 'ebook-1', now: NOW },
      )).status,
    ).toBe('ok');
  });
});

function buildOrderFakeSupabase(discount: DiscountCode | null) {
  const insertedOrders: Array<Record<string, unknown>> = [];
  const ebook = {
    id: 'ebook-1',
    title: 'Discount Novel',
    slug: 'discount-novel',
    description: 'About.',
    price_pkr: 1000,
    price_usd_cents: 599,
    cover_path: null,
    pdf_path: null,
    release_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    preorder_price_pkr: 600,
    preorder_price_usd_cents: 299,
    status: 'published',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };

  const client = {
    async rpc() {
      return { data: true, error: null };
    },
    from(table: string) {
      const builder = {
        select() {
          return builder;
        },
        gt() {
          return builder;
        },
        delete() {
          return builder;
        },
        insert(values?: Record<string, unknown>) {
          if (table === 'orders' && values) {
            insertedOrders.push(values);
          }
          return builder;
        },
        eq() {
          return builder;
        },
        async maybeSingle() {
          if (table === 'ebooks') return { data: ebook, error: null };
          if (table === 'discount_codes') return { data: discount, error: null };
          return { data: null, error: null };
        },
        async single() {
          if (table === 'buyers') {
            return {
              data: {
                id: 'buyer-1',
                name: 'Aisha Khan',
                email: 'aisha@example.com',
                mobile: '03001234567',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-01T00:00:00.000Z',
              },
              error: null,
            };
          }
          if (table === 'orders') {
            return {
              data: {
                ...insertedOrders[insertedOrders.length - 1],
                id: 'order-1',
                status: 'pending_payment',
                created_at: '2026-12-01T00:00:00.000Z',
                updated_at: '2026-12-01T00:00:00.000Z',
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return builder;
    },
  };

  return { supabase: client as unknown as SupabaseClient, insertedOrders };
}

describe('discounted order snapshots', () => {
  it('stacks the discount on the preorder PKR price', async () => {
    const { supabase, insertedOrders } = buildOrderFakeSupabase(fakeDiscount());

    const result = await createOrder(supabase, {
      ebookId: 'ebook-1',
      name: 'Aisha Khan',
      email: 'aisha@example.com',
      mobile: '03001234567',
      currency: 'PKR',
      discountCode: 'eid20',
    });

    expect(result.status).toBe('ok');
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: 480,
      amount_before_discount_pkr: 600,
      discount_amount_pkr: 120,
      discount_code: 'EID20',
      discount_percent: 20,
      is_preorder: true,
    });
  });

  it('snapshots the discounted USD amount for Polar', async () => {
    const { supabase, insertedOrders } = buildOrderFakeSupabase(fakeDiscount());

    const result = await createOrder(supabase, {
      ebookId: 'ebook-1',
      name: 'Aisha Khan',
      email: 'aisha@example.com',
      mobile: '03001234567',
      currency: 'USD',
      discountCode: 'EID20',
    });

    expect(result.status).toBe('ok');
    expect(insertedOrders[0]).toMatchObject({
      amount_usd_cents: 239,
      amount_before_discount_usd_cents: 299,
      discount_amount_usd_cents: 60,
    });
  });

  it('rejects an invalid code instead of creating the order', async () => {
    const { supabase, insertedOrders } = buildOrderFakeSupabase(null);

    const result = await createOrder(supabase, {
      ebookId: 'ebook-1',
      name: 'Aisha Khan',
      email: 'aisha@example.com',
      mobile: '03001234567',
      currency: 'PKR',
      discountCode: 'NOPE',
    });

    expect(result.status).toBe('discount-invalid');
    expect(insertedOrders).toHaveLength(0);
  });

  it('Polar reconciliation accepts the discounted snapshot', () => {
    expect(
      reconcilePolarOrderAmount(
        { amount_usd_cents: 239, currency: 'USD' },
        {
          id: 'polar_order_discount',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 239,
          discount_amount: 0,
          tax_amount: 45,
          total_amount: 284,
          checkout_id: 'checkout_discount',
          metadata: { order_id: 'order-1' },
        },
      ).ok,
    ).toBe(true);
  });
});
