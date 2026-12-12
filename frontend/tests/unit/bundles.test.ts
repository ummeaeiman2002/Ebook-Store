import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createBundleOrder } from '@/backend/orders/service';
import { prepareBuyerDelivery } from '@/backend/orders/fulfillment';
import { processPolarWebhook } from '@/backend/payments/polar/webhook';
import {
  computeBundleSavings,
  validateBundlePricing,
} from '@/features/bundles/price';

type Row = Record<string, unknown>;

/**
 * Flexible in-memory Supabase fake covering the query shapes bundle
 * order creation, delivery, and the Polar webhook use: select with
 * eq/in/is/order filters awaited or via maybeSingle/single, insert
 * (single row or array) with optional select().single(), and update
 * with eq/is/in filters awaited or via select().maybeSingle().
 */
function fakeSupabase(tables: Record<string, Row[]>) {
  const store: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    store[name] = rows.map((row) => ({ ...row }));
  }
  let idCounter = 0;

  function rowsFor(name: string): Row[] {
    if (!store[name]) {
      store[name] = [];
    }
    return store[name];
  }

  const client = {
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'reserve_discount_use') {
        return { data: true, error: null };
      }
      if (fn === 'record_polar_refund') {
        const order = rowsFor('orders').find(
          (row) => row.id === args.p_order_id,
        );
        const audits = rowsFor('admin_audit_logs');
        const duplicate = audits.some(
          (row) =>
            row.action === 'polar_refund_recorded' &&
            (row.metadata as Row)?.polar_refund_id === args.p_polar_refund_id,
        );
        if (!duplicate && order) {
          audits.push({
            action: 'polar_refund_recorded',
            entity_id: args.p_order_id,
            metadata: { polar_refund_id: args.p_polar_refund_id },
          });
          order.refunded_usd_cents =
            Number(order.refunded_usd_cents ?? 0) +
            Number(args.p_amount_usd_cents ?? 0);
        }
        return {
          data: [
            {
              cumulative_usd_cents: Number(order?.refunded_usd_cents ?? 0),
              duplicate,
            },
          ],
          error: null,
        };
      }
      if (fn === 'sync_polar_refunded_amount') {
        const order = rowsFor('orders').find(
          (row) => row.id === args.p_order_id,
        );
        if (order) {
          order.refunded_usd_cents = Math.max(
            Number(order.refunded_usd_cents ?? 0),
            Number(args.p_refunded_usd_cents ?? 0),
          );
        }
        return { data: order?.refunded_usd_cents ?? 0, error: null };
      }
      return { data: null, error: null };
    },
    from(name: string) {
      const rows = rowsFor(name);
      const filters: [string, unknown][] = [];
      let updateValues: Row | null = null;
      let inserted: Row[] | null = null;
      let deleting = false;

      const gtFilters: [string, unknown][] = [];
      const matches = (row: Row) =>
        filters.every(([column, value]) =>
          Array.isArray(value)
            ? value.includes(row[column])
            : row[column] === value,
        ) &&
        gtFilters.every(
          ([column, value]) =>
            String(row[column] ?? '') > String(value ?? ''),
        );

      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        in(column: string, values: unknown[]) {
          filters.push([column, values]);
          return builder;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        gt(column: string, value: unknown) {
          gtFilters.push([column, value]);
          return builder;
        },
        order() {
          return builder;
        },
        insert(values: Row | Row[]) {
          const list = Array.isArray(values) ? values : [values];
          inserted = list.map((value) => ({
            id: `${name}-${++idCounter}`,
            ...value,
          }));
          rows.push(...inserted);
          return builder;
        },
        update(values: Row) {
          updateValues = values;
          return builder;
        },
        delete() {
          deleting = true;
          return builder;
        },
        async maybeSingle() {
          if (updateValues) {
            const row = rows.find(matches);
            if (!row) {
              return { data: null, error: null };
            }
            Object.assign(row, updateValues);
            return { data: { ...row }, error: null };
          }
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        async single() {
          if (inserted && inserted.length > 0) {
            return { data: { ...inserted[0] }, error: null };
          }
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        then(
          resolve: (value: { data: unknown; error: null }) => void,
        ) {
          if (deleting) {
            const kept = rows.filter((row) => !matches(row));
            rows.length = 0;
            rows.push(...kept);
            resolve({ data: null, error: null });
            return;
          }
          if (updateValues) {
            for (const row of rows) {
              if (matches(row)) {
                Object.assign(row, updateValues);
              }
            }
            resolve({ data: null, error: null });
            return;
          }
          if (inserted) {
            resolve({ data: inserted.map((row) => ({ ...row })), error: null });
            return;
          }
          resolve({
            data: rows.filter(matches).map((row) => ({ ...row })),
            error: null,
          });
        },
      };

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, store };
}

const BUNDLE_ID = '22222222-2222-4222-8222-222222222222';
const EBOOK_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EBOOK_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';

function bundleTables(overrides: { bundle?: Partial<Row>; ebookB?: Partial<Row> } = {}) {
  return {
    bundles: [
      {
        id: BUNDLE_ID,
        name: 'Romance Collection',
        slug: 'romance-collection',
        description: '',
        price_pkr: 999,
        price_usd_cents: 799,
        cover_path: null,
        status: 'published',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        ...overrides.bundle,
      },
    ],
    bundle_ebooks: [
      { bundle_id: BUNDLE_ID, ebook_id: EBOOK_A, sort_order: 0 },
      { bundle_id: BUNDLE_ID, ebook_id: EBOOK_B, sort_order: 1 },
    ],
    ebooks: [
      {
        id: EBOOK_A,
        title: 'Novel A',
        status: 'published',
        release_at: null,
        price_pkr: 600,
        price_usd_cents: 499,
        pdf_path: 'ebooks/a.pdf',
      },
      {
        id: EBOOK_B,
        title: 'Novel B',
        status: 'published',
        release_at: '2999-01-01T00:00:00.000Z',
        price_pkr: 600,
        price_usd_cents: 499,
        pdf_path: 'ebooks/b.pdf',
        ...overrides.ebookB,
      },
    ],
    buyers: [],
    orders: [],
    order_items: [],
    discount_codes: [
      {
        id: 'discount-all',
        code: 'ALL10',
        percent_off: 10,
        ebook_id: null,
        expires_at: null,
        max_uses: null,
        uses_count: 0,
        active: true,
      },
      {
        id: 'discount-one',
        code: 'ONLYA20',
        percent_off: 20,
        ebook_id: EBOOK_A,
        expires_at: null,
        max_uses: null,
        uses_count: 0,
        active: true,
      },
    ],
  };
}

const buyerInput = {
  bundleId: BUNDLE_ID,
  name: 'Aisha Khan',
  email: 'aisha@example.com',
  mobile: '03001234567',
};

describe('bundle pricing rules', () => {
  const parts = [
    { price_pkr: 600, price_usd_cents: 499 },
    { price_pkr: 600, price_usd_cents: 499 },
  ];

  it('requires at least two ebooks', () => {
    expect(
      validateBundlePricing({ price_pkr: 100, price_usd_cents: null }, [
        parts[0],
      ]),
    ).toEqual(['too-few-ebooks']);
  });

  it('requires the PKR price strictly below the sum of parts', () => {
    expect(
      validateBundlePricing({ price_pkr: 1200, price_usd_cents: null }, parts),
    ).toEqual(['pkr-not-below-sum']);
    expect(
      validateBundlePricing({ price_pkr: 1199, price_usd_cents: null }, parts),
    ).toEqual([]);
  });

  it('applies the USD rule only when every part and the bundle have USD prices', () => {
    expect(
      validateBundlePricing({ price_pkr: 999, price_usd_cents: 998 }, parts),
    ).toEqual(['usd-not-below-sum']);
    expect(
      validateBundlePricing({ price_pkr: 999, price_usd_cents: 997 }, parts),
    ).toEqual([]);
    // A part without a USD price disables the USD sum rule.
    expect(
      validateBundlePricing({ price_pkr: 999, price_usd_cents: 5000 }, [
        parts[0],
        { price_pkr: 600, price_usd_cents: null },
      ]),
    ).toEqual([]);
  });

  it('computes savings percent versus the sum of regular prices', () => {
    const savings = computeBundleSavings(
      { price_pkr: 999, price_usd_cents: 799 },
      parts,
    );
    expect(savings.pkr).toEqual({ sum: 1200, savings: 201, percent: 17 });
    expect(savings.usd).toEqual({ sum: 998, savings: 199, percent: 20 });
  });
});

describe('createBundleOrder', () => {
  it('snapshots the bundle price and writes per-item preorder rows', async () => {
    const { client, store } = fakeSupabase(bundleTables());

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'PKR',
    });

    expect(result.status).toBe('ok');
    expect(store.orders).toHaveLength(1);
    expect(store.orders[0]).toMatchObject({
      bundle_id: BUNDLE_ID,
      ebook_id: null,
      amount_pkr: 999,
      amount_usd_cents: null,
      currency: 'PKR',
      is_preorder: false,
      status: 'pending_payment',
    });
    expect(store.order_items).toHaveLength(2);
    expect(store.order_items[0]).toMatchObject({
      ebook_id: EBOOK_A,
      is_preorder: false,
      release_at_snapshot: null,
    });
    expect(store.order_items[1]).toMatchObject({
      ebook_id: EBOOK_B,
      is_preorder: true,
      release_at_snapshot: '2999-01-01T00:00:00.000Z',
    });
  });

  it('applies an all-ebooks discount code to the bundle price', async () => {
    const { client, store } = fakeSupabase(bundleTables());

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'PKR',
      discountCode: 'ALL10',
    });

    expect(result.status).toBe('ok');
    expect(store.orders[0]).toMatchObject({
      amount_pkr: 899,
      discount_code: 'ALL10',
      discount_percent: 10,
      amount_before_discount_pkr: 999,
      discount_amount_pkr: 100,
    });
  });

  it('rejects an ebook-specific discount code for a bundle', async () => {
    const { client, store } = fakeSupabase(bundleTables());

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'PKR',
      discountCode: 'ONLYA20',
    });

    expect(result).toEqual({
      status: 'discount-invalid',
      reason: 'wrong-ebook',
    });
    expect(store.orders).toHaveLength(0);
  });

  it('snapshots the USD bundle price for USD orders', async () => {
    const { client, store } = fakeSupabase(bundleTables());

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'USD',
    });

    expect(result.status).toBe('ok');
    expect(store.orders[0]).toMatchObject({
      amount_pkr: null,
      amount_usd_cents: 799,
      currency: 'USD',
    });
  });

  it('rejects USD orders when the bundle has no USD price', async () => {
    const { client } = fakeSupabase(
      bundleTables({ bundle: { price_usd_cents: null } }),
    );

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'USD',
    });

    expect(result.status).toBe('currency-unavailable');
  });

  it('rejects a bundle with an unpublished ebook', async () => {
    const { client } = fakeSupabase(
      bundleTables({ ebookB: { status: 'archived' } }),
    );

    const result = await createBundleOrder(client, {
      ...buyerInput,
      currency: 'PKR',
    });

    expect(result.status).toBe('unpublished');
  });
});

function deliveryTables() {
  return {
    orders: [
      {
        id: ORDER_ID,
        order_number: 'ES-0123456789ABCDEF',
        status: 'paid',
        ebook_id: null,
        bundle_id: BUNDLE_ID,
        buyer_id: 'buyer-1',
        buyer_name_snapshot: 'Aisha Khan',
        buyer_mobile_snapshot: '03001234567',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    order_items: [
      { order_id: ORDER_ID, ebook_id: EBOOK_A, is_preorder: false, release_at_snapshot: null },
      { order_id: ORDER_ID, ebook_id: EBOOK_B, is_preorder: true, release_at_snapshot: '2999-01-01T00:00:00.000Z' },
    ],
    buyers: [
      {
        id: 'buyer-1',
        name: 'Aisha Khan',
        email: 'aisha@example.com',
        mobile: '03001234567',
      },
    ],
    ebooks: [
      { id: EBOOK_A, title: 'Novel A', pdf_path: 'ebooks/a.pdf', release_at: null },
      { id: EBOOK_B, title: 'Novel B', pdf_path: 'ebooks/b.pdf', release_at: '2999-01-01T00:00:00.000Z' },
    ],
    purchases: [
      {
        id: 'purchase-a',
        order_id: ORDER_ID,
        ebook_id: EBOOK_A,
        buyer_id: 'buyer-1',
        pdf_path: 'purchases/a.pdf',
        pdf_status: 'ready',
        watermark_acknowledged_at: '2026-01-01T00:00:00.000Z',
        download_issued_at: null,
      },
    ],
    download_links: [],
  };
}

describe('prepareBuyerDelivery for bundle orders (partial release)', () => {
  it('unlocks a released item while a preorder item stays blocked', async () => {
    const { client, store } = fakeSupabase(deliveryTables());

    const released = await prepareBuyerDelivery(client, ORDER_ID, EBOOK_A);
    expect(released.status).toBe('ok');
    expect(store.download_links).toHaveLength(1);
    expect(store.download_links[0].purchase_id).toBe('purchase-a');

    const blocked = await prepareBuyerDelivery(client, ORDER_ID, EBOOK_B);
    expect(blocked).toEqual({
      status: 'preorder-not-released',
      releaseAt: '2999-01-01T00:00:00.000Z',
    });
    // No purchase or link is created for the unreleased item.
    expect(store.purchases).toHaveLength(1);
    expect(store.download_links).toHaveLength(1);
  });

  it('requires an ebook id that belongs to the bundle order', async () => {
    const { client } = fakeSupabase(deliveryTables());

    expect((await prepareBuyerDelivery(client, ORDER_ID)).status).toBe(
      'not-found',
    );
    expect(
      (
        await prepareBuyerDelivery(
          client,
          ORDER_ID,
          'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        )
      ).status,
    ).toBe('not-found');
  });

  it('claims the one-time issuance per item, not per order', async () => {
    const { client } = fakeSupabase(deliveryTables());

    expect((await prepareBuyerDelivery(client, ORDER_ID, EBOOK_A)).status).toBe(
      'ok',
    );
    expect((await prepareBuyerDelivery(client, ORDER_ID, EBOOK_A)).status).toBe(
      'link-already-issued',
    );
  });
});

function polarTables(orderOverrides: Partial<Row> = {}) {
  return {
    orders: [
      {
        id: ORDER_ID,
        order_number: 'ES-0123456789ABCDEF',
        status: 'pending_payment',
        amount_usd_cents: 799,
        currency: 'USD',
        polar_checkout_id: 'checkout_bundle',
        polar_order_id: null,
        ebook_id: null,
        bundle_id: BUNDLE_ID,
        discount_code_id: null,
        created_at: new Date().toISOString(),
        refunded_usd_cents: 0,
        ...orderOverrides,
      },
    ],
    purchases: [],
    download_links: [],
    admin_audit_logs: [],
    payment_webhook_events: [],
    store_settings: [{ id: true, card_payments_enabled: true }],
  };
}

describe('Polar webhook for bundle orders', () => {
  // Card payments on: these tests cover paid settlement, which the
  // card switch gates when off.
  beforeEach(() => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
  });

  afterEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
  });

  it('marks a bundle order paid when the amount matches the bundle snapshot', async () => {
    const { client, store } = fakeSupabase(polarTables());

    const result = await processPolarWebhook(client, {
      webhookId: 'wh_bundle_paid',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_bundle',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 799,
          discount_amount: 0,
          tax_amount: 0,
          total_amount: 799,
          checkout_id: 'checkout_bundle',
          metadata: {
            order_id: ORDER_ID,
            order_number: 'ES-0123456789ABCDEF',
            bundle_id: BUNDLE_ID,
          },
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'paid' });
    expect(store.orders[0].status).toBe('paid');
    expect(store.orders[0].polar_order_id).toBe('polar_order_bundle');
  });

  it('rejects a bundle id mismatch in metadata', async () => {
    const { client, store } = fakeSupabase(polarTables());

    const result = await processPolarWebhook(client, {
      webhookId: 'wh_bundle_mismatch',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_bundle',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 799,
          checkout_id: 'checkout_bundle',
          metadata: {
            order_id: ORDER_ID,
            bundle_id: '99999999-9999-4999-8999-999999999999',
          },
        },
      },
    });

    expect(result.status).toBe('invalid');
    expect(store.orders[0].status).toBe('pending_payment');
  });

  it('revokes download links across all bundle purchases on full refund', async () => {
    const { client, store } = fakeSupabase(
      polarTables({
        status: 'paid',
        polar_order_id: 'polar_order_bundle',
      }),
    );
    store.purchases.push(
      { id: 'purchase-a', order_id: ORDER_ID, ebook_id: EBOOK_A },
      { id: 'purchase-b', order_id: ORDER_ID, ebook_id: EBOOK_B },
    );
    store.download_links.push(
      { id: 'link-a', purchase_id: 'purchase-a', revoked_at: null },
      { id: 'link-b', purchase_id: 'purchase-b', revoked_at: null },
      { id: 'link-other', purchase_id: 'purchase-other', revoked_at: null },
    );

    const result = await processPolarWebhook(client, {
      webhookId: 'wh_bundle_refund',
      rawEvent: {
        type: 'refund.created',
        data: {
          id: 'refund_bundle',
          order_id: 'polar_order_bundle',
          amount: 799,
          currency: 'usd',
          status: 'succeeded',
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'refunded' });
    expect(store.orders[0].status).toBe('refunded');
    expect(store.download_links[0].revoked_at).toBeTruthy();
    expect(store.download_links[1].revoked_at).toBeTruthy();
    expect(store.download_links[2].revoked_at).toBeNull();
  });
});
