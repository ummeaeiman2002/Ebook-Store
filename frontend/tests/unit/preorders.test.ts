import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { prepareBuyerDelivery } from '@/backend/orders/fulfillment';
import { createOrder } from '@/backend/orders/service';
import { reconcilePolarOrderAmount } from '@/backend/payments/polar/webhook';
import { isEbookPreorder, resolveEbookPrice } from '@/features/ebooks/price';

const RELEASE = '2027-01-10T00:00:00.000Z';
const BEFORE = new Date('2027-01-05T00:00:00.000Z');
const AFTER = new Date('2027-01-11T00:00:00.000Z');

const preorderEbook = {
  price_pkr: 1000,
  price_usd_cents: 599,
  release_at: RELEASE,
  preorder_price_pkr: 600,
  preorder_price_usd_cents: 299,
};

describe('preorder pricing resolution', () => {
  it('charges preorder prices before release', () => {
    expect(resolveEbookPrice(preorderEbook, 'PKR', BEFORE)).toEqual({
      currency: 'PKR',
      amount: 600,
      isPreorder: true,
      regularAmount: 1000,
      releaseAt: RELEASE,
    });
    expect(resolveEbookPrice(preorderEbook, 'USD', BEFORE)).toEqual({
      currency: 'USD',
      amount: 299,
      isPreorder: true,
      regularAmount: 599,
      releaseAt: RELEASE,
    });
  });

  it('charges regular prices at and after release', () => {
    expect(resolveEbookPrice(preorderEbook, 'PKR', AFTER)).toEqual({
      currency: 'PKR',
      amount: 1000,
      isPreorder: false,
      regularAmount: 1000,
      releaseAt: null,
    });
    expect(
      resolveEbookPrice(preorderEbook, 'USD', new Date(RELEASE)).amount,
    ).toBe(599);
  });

  it('falls back to the regular price when no preorder price is set', () => {
    const noDiscount = {
      ...preorderEbook,
      preorder_price_pkr: null,
      preorder_price_usd_cents: null,
    };

    expect(resolveEbookPrice(noDiscount, 'PKR', BEFORE).amount).toBe(1000);
    expect(resolveEbookPrice(noDiscount, 'PKR', BEFORE).isPreorder).toBe(true);
  });

  it('treats a missing or past release date as released', () => {
    expect(isEbookPreorder({ release_at: null }, BEFORE)).toBe(false);
    expect(isEbookPreorder(preorderEbook, AFTER)).toBe(false);
    expect(isEbookPreorder(preorderEbook, BEFORE)).toBe(true);
  });
});

type FakeEbook = typeof preorderEbook & {
  id: string;
  title: string;
  slug: string;
  description: string;
  cover_path: string | null;
  pdf_path: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

function fakeEbook(overrides: Partial<FakeEbook> = {}): FakeEbook {
  return {
    id: 'ebook-1',
    title: 'Preorder Novel',
    slug: 'preorder-novel',
    description: 'About the novel.',
    cover_path: null,
    pdf_path: null,
    status: 'published',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...preorderEbook,
    release_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

function buildOrderFakeSupabase(ebook: FakeEbook) {
  const insertedOrders: Array<Record<string, unknown>> = [];

  const client = {
    from(table: string) {
      const builder = {
        select() {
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
          if (table === 'ebooks') {
            return { data: ebook, error: null };
          }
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

  return {
    supabase: client as unknown as SupabaseClient,
    insertedOrders,
  };
}

describe('preorder order snapshots', () => {
  it('snapshots the preorder PKR price and flag', async () => {
    const ebook = fakeEbook();
    const { supabase, insertedOrders } = buildOrderFakeSupabase(ebook);

    const result = await createOrder(supabase, {
      ebookId: ebook.id,
      name: 'Aisha Khan',
      email: 'aisha@example.com',
      mobile: '03001234567',
      currency: 'PKR',
    });

    expect(result.status).toBe('ok');
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: 600,
      amount_usd_cents: null,
      is_preorder: true,
      release_at_snapshot: ebook.release_at,
    });
  });

  it('snapshots the preorder USD price for card orders', async () => {
    const ebook = fakeEbook();
    const { supabase, insertedOrders } = buildOrderFakeSupabase(ebook);

    const result = await createOrder(supabase, {
      ebookId: ebook.id,
      name: 'Aisha Khan',
      email: 'aisha@example.com',
      mobile: '03001234567',
      currency: 'USD',
    });

    expect(result.status).toBe('ok');
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: null,
      amount_usd_cents: 299,
      is_preorder: true,
    });
  });

  it('Polar reconciliation accepts the preorder snapshot amount', () => {
    expect(
      reconcilePolarOrderAmount(
        { amount_usd_cents: 299, currency: 'USD' },
        {
          id: 'polar_order_preorder',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 299,
          discount_amount: 0,
          tax_amount: 57,
          total_amount: 356,
          checkout_id: 'checkout_preorder',
          metadata: { order_id: 'order-1' },
        },
      ),
    ).toEqual({ ok: true });

    // The regular price must not reconcile against a preorder snapshot.
    expect(
      reconcilePolarOrderAmount(
        { amount_usd_cents: 299, currency: 'USD' },
        {
          id: 'polar_order_regular',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 599,
          discount_amount: 0,
          tax_amount: 114,
          total_amount: 713,
          checkout_id: 'checkout_regular',
          metadata: { order_id: 'order-1' },
        },
      ),
    ).toEqual({ ok: false, reason: 'amount mismatch' });
  });
});

function buildDeliveryFakeSupabase(releaseAt: string | null) {
  const client = {
    from(table: string) {
      const builder = {
        select() {
          return builder;
        },
        insert() {
          return builder;
        },
        update() {
          return builder;
        },
        eq() {
          return builder;
        },
        async maybeSingle() {
          if (table === 'orders') {
            return {
              data: {
                id: 'order-1',
                order_number: 'ES-TEST',
                status: 'paid',
                ebook_id: 'ebook-1',
                buyer_id: 'buyer-1',
                buyer_name_snapshot: 'Aisha Khan',
                buyer_mobile_snapshot: '03001234567',
                created_at: '2026-12-01T00:00:00.000Z',
              },
              error: null,
            };
          }

          if (table === 'buyers') {
            return {
              data: {
                name: 'Aisha Khan',
                email: 'aisha@example.com',
                mobile: '03001234567',
              },
              error: null,
            };
          }

          if (table === 'ebooks') {
            return {
              data: {
                title: 'Preorder Novel',
                pdf_path: null,
                release_at: releaseAt,
              },
              error: null,
            };
          }

          return { data: null, error: null };
        },
        async single() {
          if (table === 'purchases') {
            return {
              data: {
                id: 'purchase-1',
                order_id: 'order-1',
                ebook_id: 'ebook-1',
                buyer_id: 'buyer-1',
                pdf_path: null,
                pdf_status: 'pending',
                watermark_acknowledged_at: '2026-12-01T00:00:00.000Z',
                download_issued_at: null,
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

  return client as unknown as SupabaseClient;
}

describe('preorder delivery guard', () => {
  it('blocks unlocking before release', async () => {
    const releaseAt = new Date(
      Date.now() + 5 * 24 * 60 * 60 * 1000,
    ).toISOString();
    const supabase = buildDeliveryFakeSupabase(releaseAt);

    await expect(prepareBuyerDelivery(supabase, 'order-1')).resolves.toEqual({
      status: 'preorder-not-released',
      releaseAt,
    });
  });

  it('allows the unlock flow after release', async () => {
    const releaseAt = new Date(
      Date.now() - 24 * 60 * 60 * 1000,
    ).toISOString();
    const supabase = buildDeliveryFakeSupabase(releaseAt);

    // The guard passes; delivery then stops at the missing source PDF
    // in this fake (no pdf_path), which proves release no longer blocks.
    await expect(prepareBuyerDelivery(supabase, 'order-1')).resolves.toEqual({
      status: 'missing-source',
    });
  });
});
