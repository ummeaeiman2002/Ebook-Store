import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { createOrder } from '@/backend/orders/service';

type FakeEbook = {
  id: string;
  title: string;
  slug: string;
  description: string;
  price_pkr: number;
  price_usd_cents: number | null;
  cover_path: string | null;
  pdf_path: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

type InsertedOrder = {
  order_number: string;
  ebook_id: string;
  buyer_id: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  currency: string;
  status: string;
};

function fakeEbook(overrides: Partial<FakeEbook> = {}): FakeEbook {
  return {
    id: 'ebook-1',
    title: 'Secure Ebook',
    slug: 'secure-ebook',
    description: 'About the ebook.',
    price_pkr: 1500,
    price_usd_cents: 499,
    cover_path: null,
    pdf_path: 'file.pdf',
    status: 'published',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function buildFakeSupabase(ebook: FakeEbook | null) {
  const insertedOrders: InsertedOrder[] = [];
  let orderCounter = 0;

  const client = {
    from(table: string) {
      const filters: Record<string, unknown> = {};

      const builder = {
        select() {
          return builder;
        },
        insert(values?: Record<string, unknown>) {
          if (table === 'orders' && values) {
            insertedOrders.push(values as InsertedOrder);
          }
          return builder;
        },
        update() {
          return builder;
        },
        eq(column: string, value: unknown) {
          filters[column] = value;
          return builder;
        },
        async maybeSingle() {
          if (table === 'ebooks') {
            return filters.id === ebook?.id
              ? { data: ebook, error: null }
              : { data: null, error: null };
          }

          if (table === 'buyers') {
            return { data: null, error: null };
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
                created_at: '2026-01-01T00:00:00.000Z',
                updated_at: '2026-01-01T00:00:00.000Z',
              },
              error: null,
            };
          }

          if (table === 'orders') {
            orderCounter += 1;
            const inserted = insertedOrders[insertedOrders.length - 1];
            const row = {
              ...inserted,
              id: `order-${orderCounter}`,
              status: 'pending_payment',
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            };

            return { data: row, error: null };
          }

          return { data: null, error: null };
        },
      };

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, insertedOrders };
}

const buyerInput = {
  ebookId: 'ebook-1',
  name: 'Aisha Khan',
  email: 'aisha@example.com',
  mobile: '03001234567',
};

describe('createOrder currency snapshots', () => {
  it('snapshots the PKR amount and currency for PKR orders', async () => {
    const { client, insertedOrders } = buildFakeSupabase(fakeEbook());

    const result = await createOrder(client, { ...buyerInput, currency: 'PKR' });

    expect(result.status).toBe('ok');
    expect(insertedOrders).toHaveLength(1);
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: 1500,
      amount_usd_cents: null,
      currency: 'PKR',
      status: 'pending_payment',
    });
  });

  it('snapshots the USD amount and currency for USD orders', async () => {
    const { client, insertedOrders } = buildFakeSupabase(fakeEbook());

    const result = await createOrder(client, { ...buyerInput, currency: 'USD' });

    expect(result.status).toBe('ok');
    expect(insertedOrders).toHaveLength(1);
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: null,
      amount_usd_cents: 499,
      currency: 'USD',
      status: 'pending_payment',
    });
  });

  it('refuses USD orders for PKR-only ebooks', async () => {
    const { client, insertedOrders } = buildFakeSupabase(
      fakeEbook({ price_usd_cents: null }),
    );

    const result = await createOrder(client, { ...buyerInput, currency: 'USD' });

    expect(result.status).toBe('currency-unavailable');
    expect(insertedOrders).toHaveLength(0);
  });

  it('still sells PKR-only ebooks in PKR', async () => {
    const { client, insertedOrders } = buildFakeSupabase(
      fakeEbook({ price_usd_cents: null }),
    );

    const result = await createOrder(client, { ...buyerInput, currency: 'PKR' });

    expect(result.status).toBe('ok');
    expect(insertedOrders[0]).toMatchObject({
      amount_pkr: 1500,
      currency: 'PKR',
    });
  });

  it('does not sell unpublished ebooks in either currency', async () => {
    const pkr = buildFakeSupabase(fakeEbook({ status: 'draft' }));
    const usd = buildFakeSupabase(fakeEbook({ status: 'archived' }));

    expect((await createOrder(pkr.client, { ...buyerInput, currency: 'PKR' })).status).toBe(
      'unpublished',
    );
    expect((await createOrder(usd.client, { ...buyerInput, currency: 'USD' })).status).toBe(
      'unpublished',
    );
  });
});
