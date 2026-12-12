import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { computeSalesSummary, type SalesOrderRow } from '@/backend/admin/sales';
import {
  computeDiscountedAmount,
  recordDiscountUse,
  reserveDiscountUse,
  validateDiscountCode,
} from '@/backend/discounts/service';
import { processPolarWebhook } from '@/backend/payments/polar/webhook';

type Row = Record<string, unknown>;

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

/**
 * In-memory Supabase fake for the money paths: orders/purchases/
 * download_links/audits/events tables, audit unique-index conflicts,
 * and the migration-0021 RPCs (record_polar_refund dedupes by refund
 * id, sync takes the max, increment/reserve are configurable).
 */
function fakeSupabase(state: {
  orders: Row[];
  purchases: Row[];
  downloadLinks: Row[];
  audits: Row[];
  events: Row[];
  incrementResult?: boolean | { error: string };
  reserveResult?: boolean;
  failRevokeOnce?: boolean;
}) {
  function table(name: string): Row[] {
    if (name === 'orders') return state.orders;
    if (name === 'purchases') return state.purchases;
    if (name === 'download_links') return state.downloadLinks;
    if (name === 'admin_audit_logs') return state.audits;
    if (name === 'store_settings')
      return [{ id: true, card_payments_enabled: true }];
    return state.events;
  }

  const matches = (row: Row, filters: [string, unknown][]) =>
    filters.every(([column, value]) =>
      Array.isArray(value)
        ? value.includes(row[column])
        : row[column] === value,
    );

  return {
    async rpc(fn: string, args: Record<string, unknown>) {
      const order = state.orders.find((row) => row.id === args.p_order_id);
      if (fn === 'record_polar_refund') {
        const duplicate = state.audits.some(
          (row) =>
            row.action === 'polar_refund_recorded' &&
            ((row.metadata ?? {}) as Row).polar_refund_id ===
              args.p_polar_refund_id,
        );
        if (!duplicate && order) {
          state.audits.push({
            action: 'polar_refund_recorded',
            entity_id: args.p_order_id,
            metadata: {
              polar_order_id: args.p_polar_order_id,
              polar_refund_id: args.p_polar_refund_id,
            },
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
        if (order) {
          order.refunded_usd_cents = Math.max(
            Number(order.refunded_usd_cents ?? 0),
            Number(args.p_refunded_usd_cents ?? 0),
          );
        }
        return { data: order?.refunded_usd_cents ?? 0, error: null };
      }
      if (fn === 'increment_discount_use') {
        if (
          state.incrementResult &&
          typeof state.incrementResult === 'object'
        ) {
          return { data: null, error: { code: state.incrementResult.error } };
        }
        return { data: state.incrementResult ?? true, error: null };
      }
      if (fn === 'reserve_discount_use') {
        return { data: state.reserveResult ?? true, error: null };
      }
      return { data: null, error: null };
    },
    from(name: string) {
      const rows = table(name);
      const filters: [string, unknown][] = [];
      const gtFilters: [string, unknown][] = [];
      let updateValues: Row | null = null;

      const chain = {
        select() {
          return chain;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return chain;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return chain;
        },
        in(column: string, values: unknown[]) {
          filters.push([column, values]);
          return chain;
        },
        gt(column: string, value: unknown) {
          gtFilters.push([column, value]);
          return chain;
        },
        update(values: Row) {
          updateValues = values;
          return chain;
        },
        insert(values: Row) {
          if (name === 'admin_audit_logs') {
            const meta = (values.metadata ?? {}) as Row;
            const duplicate = rows.some(
              (row) =>
                row.action === values.action &&
                ((row.metadata ?? {}) as Row).polar_order_id ===
                  meta.polar_order_id &&
                meta.polar_order_id != null,
            );
            if (duplicate) {
              return Promise.resolve({ error: { code: '23505' } });
            }
          }
          rows.push(values);
          return Promise.resolve({ error: null });
        },
        maybeSingle() {
          if (updateValues) {
            const row = rows.find((r) => matches(r, filters));
            if (!row) return Promise.resolve({ data: null, error: null });
            Object.assign(row, updateValues);
            return Promise.resolve({ data: { id: row.id }, error: null });
          }
          const row = rows.find((r) => matches(r, filters));
          return Promise.resolve({
            data: row ? { ...row } : null,
            error: null,
          });
        },
        then(resolve: (v: { data: unknown; error: unknown }) => void) {
          if (updateValues) {
            if (name === 'download_links' && state.failRevokeOnce) {
              state.failRevokeOnce = false;
              resolve({ data: null, error: { code: 'XX000' } });
              return;
            }
            for (const row of rows) {
              if (matches(row, filters)) Object.assign(row, updateValues);
            }
            resolve({ data: null, error: null });
            return;
          }
          resolve({
            data: rows
              .filter(
                (r) =>
                  matches(r, filters) &&
                  gtFilters.every(
                    ([column, value]) =>
                      String(r[column] ?? '') > String(value ?? ''),
                  ),
              )
              .map((r) => ({ ...r })),
            error: null,
          });
        },
      };

      return chain;
    },
  } as never;
}

function baseState(orderOverrides: Row = {}) {
  return {
    orders: [
      {
        id: ORDER_ID,
        order_number: 'ES-0123456789ABCDEF',
        status: 'paid',
        amount_usd_cents: 499,
        currency: 'USD',
        polar_checkout_id: 'checkout_1',
        polar_order_id: 'polar_order_1',
        ebook_id: 'ebook-1',
        bundle_id: null,
        created_at: new Date().toISOString(),
        refunded_usd_cents: 0,
        discount_code_id: null,
        discount_counted_at: null,
        ...orderOverrides,
      },
    ],
    purchases: [{ id: 'purchase_1', order_id: ORDER_ID }],
    downloadLinks: [
      { id: 'link_1', purchase_id: 'purchase_1', revoked_at: null },
    ],
    audits: [] as Row[],
    events: [] as Row[],
  };
}

function refundEvent(data: Row) {
  return {
    type: 'refund.created',
    data: {
      id: 'refund_1',
      order_id: 'polar_order_1',
      amount: 594,
      currency: 'usd',
      status: 'succeeded',
      ...data,
    },
  };
}

describe('Polar refund validation (M1)', () => {
  it.each([
    ['pending status', { status: 'pending' }],
    ['failed status', { status: 'failed' }],
    ['missing status', { status: undefined }],
    ['wrong currency', { currency: 'eur' }],
    ['missing currency', { currency: undefined }],
    ['null amount', { amount: null }],
    ['zero amount', { amount: 0 }],
  ])('records and ignores a refund with %s', async (_label, overrides) => {
    const state = baseState();
    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_bad_refund',
      rawEvent: refundEvent(overrides),
    });

    expect(result).toEqual({ status: 'ok', action: 'ignored' });
    expect(state.orders[0].status).toBe('paid');
    expect(state.orders[0].refunded_usd_cents).toBe(0);
    expect(state.downloadLinks[0].revoked_at).toBeNull();
    expect(state.events).toHaveLength(1);
  });
});

describe('cumulative partial refunds (M6)', () => {
  it('adds partial refunds up and revokes only at the full subtotal', async () => {
    const state = baseState();
    const supabase = fakeSupabase(state);

    for (const [id, amount] of [
      ['refund_a', 200],
      ['refund_b', 200],
    ] as const) {
      const result = await processPolarWebhook(supabase, {
        webhookId: `wh_${id}`,
        rawEvent: refundEvent({ id, amount }),
      });
      expect(result).toEqual({ status: 'ok', action: 'partial-refund' });
      expect(state.orders[0].status).toBe('paid');
    }
    expect(state.orders[0].refunded_usd_cents).toBe(400);

    // Same refund redelivered under a new webhook id: no double-add.
    const duplicate = await processPolarWebhook(supabase, {
      webhookId: 'wh_refund_b_retry',
      rawEvent: refundEvent({ id: 'refund_b', amount: 200 }),
    });
    expect(duplicate).toEqual({ status: 'ok', action: 'partial-refund' });
    expect(state.orders[0].refunded_usd_cents).toBe(400);

    const final = await processPolarWebhook(supabase, {
      webhookId: 'wh_refund_c',
      rawEvent: refundEvent({ id: 'refund_c', amount: 150 }),
    });
    expect(final).toEqual({ status: 'ok', action: 'refunded' });
    expect(state.orders[0].status).toBe('refunded');
    expect(state.orders[0].refunded_usd_cents).toBe(550);
    expect(state.downloadLinks[0].revoked_at).toBeTruthy();
  });

  it('returns an error when the revoke sweep fails, then recovers on retry (M12)', async () => {
    const state = { ...baseState(), failRevokeOnce: true };
    const supabase = fakeSupabase(state);

    const first = await processPolarWebhook(supabase, {
      webhookId: 'wh_revoke_fail',
      rawEvent: refundEvent({}),
    });
    expect(first.status).toBe('error');
    expect(state.orders[0].status).toBe('refunded');
    expect(state.downloadLinks[0].revoked_at).toBeNull();

    const retry = await processPolarWebhook(supabase, {
      webhookId: 'wh_revoke_retry',
      rawEvent: refundEvent({}),
    });
    expect(retry).toEqual({ status: 'ok', action: 'duplicate' });
    expect(state.downloadLinks[0].revoked_at).toBeTruthy();
    expect(
      state.audits.filter((a) => a.action === 'polar_refund_confirmed'),
    ).toHaveLength(1);
  });
});

describe('duplicate and expired payments (M2, M3)', () => {
  // Card payments on: these tests cover paid settlement, which the
  // card switch gates when off.
  beforeEach(() => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
  });

  afterEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
  });

  const paidEvent = (polarId: string) => ({
    type: 'order.paid',
    data: {
      id: polarId,
      status: 'paid',
      currency: 'usd',
      subtotal_amount: 499,
      discount_amount: 0,
      checkout_id: 'checkout_1',
      metadata: { order_id: ORDER_ID },
    },
  });

  it('queues a second payment on a paid order for refund instead of 400', async () => {
    const state = baseState();
    const supabase = fakeSupabase(state);

    const result = await processPolarWebhook(supabase, {
      webhookId: 'wh_dup_pay',
      rawEvent: paidEvent('polar_order_2'),
    });
    expect(result).toEqual({ status: 'ok', action: 'refund-needed' });
    expect(state.orders[0].status).toBe('paid');
    expect(state.orders[0].polar_order_id).toBe('polar_order_1');

    // Retry does not create a second queue entry.
    await processPolarWebhook(supabase, {
      webhookId: 'wh_dup_pay_retry',
      rawEvent: paidEvent('polar_order_2'),
    });
    expect(
      state.audits.filter(
        (a) => a.action === 'duplicate_payment_refund_needed',
      ),
    ).toHaveLength(1);
  });

  it('does not mark an expired pending order paid; queues a refund', async () => {
    const state = baseState({
      status: 'pending_payment',
      polar_order_id: null,
      created_at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
    });

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_expired',
      rawEvent: paidEvent('polar_order_late'),
    });

    expect(result).toEqual({ status: 'ok', action: 'refund-needed' });
    expect(state.orders[0].status).toBe('pending_payment');
    expect(
      state.audits.filter(
        (a) => a.action === 'expired_order_payment_refund_needed',
      ),
    ).toHaveLength(1);
  });

it('never fulfils an order whose full refund landed before the paid event', async () => {
    const state = baseState({
      status: 'pending_payment',
      polar_order_id: null,
      refunded_usd_cents: 594,
    });

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_pre_refunded',
      rawEvent: paidEvent('polar_order_1'),
    });

    expect(result).toEqual({ status: 'ok', action: 'refunded' });
    expect(state.orders[0].status).toBe('refunded');
    expect((state.orders[0] as Row).paid_at).toBeTruthy();
    expect(state.downloadLinks[0].revoked_at).toBeTruthy();
  });

  it('acknowledges the same payment redelivered after refund', async () => {
    const state = baseState({ status: 'refunded' });
    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_after_refund',
      rawEvent: paidEvent('polar_order_1'),
    });
    expect(result).toEqual({ status: 'ok', action: 'duplicate' });
  });

  it('re-drives discount counting on duplicate delivery of the same payment', async () => {
    const state = baseState({
      discount_code_id: 'code-1',
      discount_counted_at: null,
    });

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_dup_same',
      rawEvent: paidEvent('polar_order_1'),
    });

    expect(result).toEqual({ status: 'ok', action: 'duplicate' });
    expect(state.orders[0].discount_counted_at).toBeTruthy();
  });
});

describe('recordDiscountUse (M4, M9)', () => {
  it('counts once, then reports already-counted', async () => {
    const state = baseState({ discount_code_id: 'code-1' });
    const supabase = fakeSupabase(state);

    expect(await recordDiscountUse(supabase, ORDER_ID)).toBe('counted');
    expect(state.orders[0].discount_counted_at).toBeTruthy();
    expect(await recordDiscountUse(supabase, ORDER_ID)).toBe(
      'already-counted',
    );
  });

  it('logs and audits a refused increment', async () => {
    const state = {
      ...baseState({ discount_code_id: 'code-1' }),
      incrementResult: false,
    };

    expect(await recordDiscountUse(fakeSupabase(state), ORDER_ID)).toBe(
      'refused',
    );
    expect(
      state.audits.filter((a) => a.action === 'discount_use_not_counted'),
    ).toHaveLength(1);
  });

  it('rolls the claim back on a transient RPC error', async () => {
    const state = {
      ...baseState({ discount_code_id: 'code-1' }),
      incrementResult: { error: 'XX000' },
    };

    expect(await recordDiscountUse(fakeSupabase(state), ORDER_ID)).toBe(
      'error',
    );
    expect(state.orders[0].discount_counted_at).toBeNull();
  });

  it('reserve wrapper maps the RPC boolean', async () => {
    const refused = { ...baseState(), reserveResult: false };
    expect(
      await reserveDiscountUse(fakeSupabase(refused), {
        codeId: 'code-1',
        orderId: ORDER_ID,
      }),
    ).toBe('refused');
    expect(
      await reserveDiscountUse(fakeSupabase(baseState()), {
        codeId: 'code-1',
        orderId: ORDER_ID,
      }),
    ).toBe('reserved');
  });

  it('discount holds only count unexpired pending orders', async () => {
    const gtCalls: [string, unknown][] = [];
    const discount = {
      id: 'code-1',
      code: 'EID20',
      percent_off: 20,
      ebook_id: null,
      expires_at: null,
      max_uses: 5,
      uses_count: 3,
      active: true,
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    const supabase = {
      from(table: string) {
        const builder = {
          select: () => builder,
          eq: () => builder,
          gt(column: string, value: unknown) {
            gtCalls.push([column, value]);
            return builder;
          },
          maybeSingle: async () => ({ data: discount, error: null }),
          then(resolve: (v: { count: number; error: null }) => void) {
            resolve({ count: table === 'orders' ? 1 : 0, error: null });
          },
        };
        return builder;
      },
    } as never;

    const now = new Date('2026-12-12T00:00:00.000Z');
    const result = await validateDiscountCode(supabase, {
      code: 'EID20',
      ebookId: null,
      now,
    });

    expect(result.status).toBe('ok');
    expect(gtCalls).toEqual([
      ['created_at', '2026-12-05T00:00:00.000Z'],
    ]);
  });
});

describe('discount floors (M7)', () => {
  it('floors discounted USD totals at 50 cents and PKR at 1', () => {
    expect(computeDiscountedAmount(100, 90, 50)).toEqual({
      discount: 50,
      total: 50,
    });
    expect(computeDiscountedAmount(599, 90, 50).total).toBe(60);
    expect(computeDiscountedAmount(5, 90, 1)).toEqual({
      discount: 4,
      total: 1,
    });
    // A legacy amount below the floor is never raised.
    expect(computeDiscountedAmount(30, 90, 50)).toEqual({
      discount: 0,
      total: 30,
    });
  });
});

describe('sales summary partial refunds (M6)', () => {
  it('subtracts cumulative partial refunds from USD revenue', () => {
    const row: SalesOrderRow = {
      id: 'o1',
      order_number: 'ES-1',
      status: 'paid',
      currency: 'USD',
      amount_pkr: null,
      amount_usd_cents: 599,
      refunded_usd_cents: 200,
      paid_at: '2026-12-12T06:00:00.000Z',
      refunded_at: null,
      is_preorder: false,
      release_at_snapshot: null,
      ebook_id: 'e1',
      bundle_id: null,
      ebook_title: 'Novel',
      ebook_release_at: null,
      bundle_name: null,
    };

    const summary = computeSalesSummary(
      [row],
      [],
      0,
      new Date('2026-12-12T07:00:00.000Z'),
    );
    expect(summary.allTime.usdCents).toBe(399);
    expect(summary.today.usdCents).toBe(399);
  });
});
