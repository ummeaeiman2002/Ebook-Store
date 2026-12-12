import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bundleInputSchema } from '@/backend/bundles/service';
import { ebookInputSchema } from '@/backend/ebooks/validation';
import { markOrderRefundedManually } from '@/backend/orders/manual-refund';
import { checkOrderProductAvailability } from '@/backend/orders/product-availability';
import { approveManualPayment } from '@/backend/payments/manual/review';
import { submitManualPayment } from '@/backend/payments/manual/service';
import {
  normalizePaymentReference,
  submitManualPaymentSchema,
} from '@/backend/payments/manual/validation';

type Row = Record<string, unknown>;

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const EBOOK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** Flexible in-memory fake for manual payment + refund paths. */
function fakeSupabase(tables: Record<string, Row[]>) {
  const store: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    store[name] = rows.map((row) => ({ ...row }));
  }
  let counter = 0;

  const client = {
    storage: {
      from() {
        return {
          async upload() {
            return { error: null };
          },
          async remove() {
            return { error: null };
          },
        };
      },
    },
    async rpc() {
      return { data: true, error: null };
    },
    from(name: string) {
      if (!store[name]) store[name] = [];
      const rows = store[name];
      const filters: [string, unknown][] = [];
      let updateValues: Row | null = null;
      let inserted: Row | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) =>
          Array.isArray(value)
            ? value.includes(row[column])
            : row[column] === value,
        );

      const builder = {
        select: () => builder,
        limit: () => builder,
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        in(column: string, values: unknown[]) {
          filters.push([column, values]);
          return builder;
        },
        update(values: Row) {
          updateValues = values;
          return builder;
        },
        insert(values: Row) {
          inserted = { id: `${name}-${++counter}`, ...values };
          rows.push(inserted);
          return builder;
        },
        async maybeSingle() {
          if (updateValues) {
            const row = rows.find(matches);
            if (!row) return { data: null, error: null };
            Object.assign(row, updateValues);
            return { data: { id: row.id }, error: null };
          }
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        async single() {
          if (inserted) return { data: { ...inserted }, error: null };
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        then(resolve: (v: { data: unknown; error: null }) => void) {
          if (updateValues) {
            for (const row of rows) {
              if (matches(row)) Object.assign(row, updateValues);
            }
            resolve({ data: null, error: null });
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

  return { client: client as never, store };
}

function orderRow(overrides: Row = {}): Row {
  return {
    id: ORDER_ID,
    order_number: 'ES-0123456789ABCDEF',
    status: 'pending_payment',
    currency: 'PKR',
    amount_pkr: 1500,
    amount_usd_cents: null,
    created_at: new Date().toISOString(),
    ebook_id: EBOOK_ID,
    bundle_id: null,
    polar_order_id: null,
    refunded_usd_cents: 0,
    discount_code_id: null,
    discount_counted_at: null,
    buyer: { email: 'aisha@example.com' },
    ...overrides,
  };
}

function ebookRow(overrides: Row = {}): Row {
  return {
    id: EBOOK_ID,
    status: 'published',
    pdf_path: 'book.pdf',
    release_at: null,
    ...overrides,
  };
}

const screenshot = {
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
  contentType: 'image/jpeg',
  extension: 'jpg',
};

beforeEach(() => {
  process.env.MANUAL_PAYMENT_ACCOUNT_NAME = 'Store Owner';
  process.env.MANUAL_PAYMENT_JAZZCASH_NUMBER = '03001234567';
  delete process.env.MANUAL_PAYMENT_ENABLED;
});

afterEach(() => {
  delete process.env.MANUAL_PAYMENT_ACCOUNT_NAME;
  delete process.env.MANUAL_PAYMENT_JAZZCASH_NUMBER;
});

describe('manual payment submission (M3, M8, M10)', () => {
  const input = {
    orderNumber: 'ES-0123456789ABCDEF',
    buyerEmail: 'aisha@example.com',
    paymentMethod: 'jazzcash' as const,
    reference: '1234-5678 90',
    statedAmountPkr: 1500,
    screenshot,
    country: 'PK',
  };

  it('stores the normalized reference and stated amount', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const result = await submitManualPayment(client, input);

    expect(result.status).toBe('ok');
    expect(store.manual_payment_submissions[0]).toMatchObject({
      reference: '1234567890',
      stated_amount_pkr: 1500,
      status: 'pending_review',
    });
  });

  it('dedupes a reformatted reference from another order', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [
        {
          id: 'sub-1',
          order_id: 'other-order',
          reference: '1234567890',
          screenshot_sha256: 'a'.repeat(64),
          status: 'approved',
        },
      ],
    });

    const result = await submitManualPayment(client, input);
    expect(result.status).toBe('duplicate-proof');
  });

  it('rejects expired pending orders', async () => {
    const { client } = fakeSupabase({
      orders: [
        orderRow({
          created_at: new Date(
            Date.now() - 8 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        }),
      ],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    expect((await submitManualPayment(client, input)).status).toBe('expired');
  });

  it('rejects when the ebook was unpublished or lost its PDF', async () => {
    for (const ebook of [
      ebookRow({ status: 'archived' }),
      ebookRow({ pdf_path: null }),
    ]) {
      const { client } = fakeSupabase({
        orders: [orderRow()],
        ebooks: [ebook],
        manual_payment_submissions: [],
      });
      expect((await submitManualPayment(client, input)).status).toBe(
        'unavailable',
      );
    }
  });

  it('normalizes references and validates the stated amount', () => {
    expect(normalizePaymentReference(' ab-12 cd ')).toBe('AB12CD');
    // Only [A-Z0-9] survives, and purely numeric references lose
    // leading zeros, so reformatting cannot evade dedupe.
    expect(normalizePaymentReference('ab/12.cd_e')).toBe('AB12CDE');
    expect(normalizePaymentReference('0012 3456')).toBe('123456');
    expect(normalizePaymentReference('000')).toBe('0');
    const parsed = submitManualPaymentSchema.safeParse({
      orderNumber: 'ES-0123456789ABCDEF',
      buyerEmail: 'aisha@example.com',
      paymentMethod: 'jazzcash',
      reference: '123456',
      statedAmountPkr: '1500',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.statedAmountPkr).toBe(1500);
    }
    expect(
      submitManualPaymentSchema.safeParse({
        orderNumber: 'ES-0123456789ABCDEF',
        buyerEmail: 'aisha@example.com',
        paymentMethod: 'jazzcash',
        reference: '123456',
        statedAmountPkr: '0',
      }).success,
    ).toBe(false);
  });
});

describe('manual payment approval (M3, M10)', () => {
  function tables(orderOverrides: Row = {}, ebookOverrides: Row = {}) {
    return {
      orders: [orderRow({ checkout_country: 'PK', ...orderOverrides })],
      ebooks: [ebookRow(ebookOverrides)],
      manual_payment_submissions: [
        {
          id: 'sub-1',
          order_id: ORDER_ID,
          status: 'pending_review',
          payment_method: 'jazzcash',
          reference: '1234567890',
          stated_amount_pkr: 1500,
          stated_amount_usd_cents: null,
        },
      ],
    };
  }

  it('approves a fresh order for a published ebook', async () => {
    const { client, store } = fakeSupabase(tables());
    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('ok');
    expect(store.orders[0].status).toBe('paid');
  });

  it('refuses to approve an expired order', async () => {
    const { client, store } = fakeSupabase(
      tables({
        created_at: new Date(
          Date.now() - 8 * 24 * 60 * 60 * 1000,
        ).toISOString(),
      }),
    );
    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('order-expired');
    expect(store.orders[0].status).toBe('pending_payment');
  });

  it('refuses to approve when the product is unavailable', async () => {
    const { client, store } = fakeSupabase(
      tables({}, { status: 'draft' }),
    );
    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('product-unavailable');
    expect(store.orders[0].status).toBe('pending_payment');
  });
});

describe('manual refund (M5)', () => {
  function tables(orderOverrides: Row = {}) {
    return {
      orders: [orderRow({ status: 'paid', ...orderOverrides })],
      purchases: [{ id: 'purchase-1', order_id: ORDER_ID }],
      download_links: [
        { id: 'link-1', purchase_id: 'purchase-1', revoked_at: null },
      ],
      admin_audit_logs: [],
    };
  }

  it('flips to refunded, revokes links, and audit-logs', async () => {
    const { client, store } = fakeSupabase(tables());
    const result = await markOrderRefundedManually(client, {
      orderId: ORDER_ID,
      adminUserId: 'admin-1',
    });

    expect(result).toEqual({ status: 'ok', orderId: ORDER_ID, auditOk: true });
    expect(store.orders[0].status).toBe('refunded');
    expect(store.orders[0].refunded_at).toBeTruthy();
    expect(store.download_links[0].revoked_at).toBeTruthy();
    expect(store.admin_audit_logs).toHaveLength(1);
    expect(store.admin_audit_logs[0].action).toBe('order.manual_refund');
    expect(store.admin_audit_logs[0].admin_user_id).toBe('admin-1');
  });

  it('refuses Polar-paid and unpaid orders', async () => {
    const polar = fakeSupabase(tables({ polar_order_id: 'polar_1' }));
    expect(
      (
        await markOrderRefundedManually(polar.client, {
          orderId: ORDER_ID,
          adminUserId: 'admin-1',
        })
      ).status,
    ).toBe('polar-order');

    const unpaid = fakeSupabase(tables({ status: 'pending_payment' }));
    expect(
      (
        await markOrderRefundedManually(unpaid.client, {
          orderId: ORDER_ID,
          adminUserId: 'admin-1',
        })
      ).status,
    ).toBe('not-paid');
  });

  it('retry on an already-refunded order re-runs the revoke sweep', async () => {
    const { client, store } = fakeSupabase(tables({ status: 'refunded' }));
    const result = await markOrderRefundedManually(client, {
      orderId: ORDER_ID,
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('already-refunded');
    expect(store.download_links[0].revoked_at).toBeTruthy();
  });
});

describe('product availability (M10)', () => {
  it('allows a pre-order ebook without a PDF, blocks a released one', async () => {
    const preorder = fakeSupabase({
      ebooks: [
        ebookRow({
          pdf_path: null,
          release_at: new Date(Date.now() + 86400000).toISOString(),
        }),
      ],
    });
    expect(
      await checkOrderProductAvailability(preorder.client, {
        ebook_id: EBOOK_ID,
        bundle_id: null,
      }),
    ).toEqual({ status: 'ok' });

    const released = fakeSupabase({
      ebooks: [ebookRow({ pdf_path: null })],
    });
    expect(
      await checkOrderProductAvailability(released.client, {
        ebook_id: EBOOK_ID,
        bundle_id: null,
      }),
    ).toEqual({ status: 'unavailable', reason: 'missing-pdf' });
  });
});

describe('PKR price floors (M7)', () => {
  it('rejects zero PKR prices for ebook, preorder, and bundle', () => {
    const ebook = {
      title: 'Novel',
      slug: 'novel',
      description: '',
      price_pkr: '0',
      price_usd: '',
      status: 'draft',
      cover_path: null,
      pdf_path: null,
      release_at: '',
      preorder_price_pkr: '',
      preorder_price_usd: '',
    };
    expect(ebookInputSchema.safeParse(ebook).success).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...ebook, price_pkr: '1' }).success,
    ).toBe(true);
    expect(
      ebookInputSchema.safeParse({
        ...ebook,
        price_pkr: '1000',
        preorder_price_pkr: '0',
        release_at: new Date(Date.now() + 86400000).toISOString(),
      }).success,
    ).toBe(false);

    expect(
      bundleInputSchema.safeParse({
        name: 'Bundle',
        slug: 'bundle',
        description: '',
        price_pkr: '0',
        price_usd: '',
        status: 'draft',
        cover_path: null,
        ebookIds: [EBOOK_ID, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
      }).success,
    ).toBe(false);
  });
});
