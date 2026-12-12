import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { processPolarWebhook } from '@/backend/payments/polar/webhook';

type Row = Record<string, unknown>;

/**
 * Minimal in-memory Supabase fake covering the query shapes the Polar
 * webhook uses: select().eq().maybeSingle(), update().eq().eq()
 * .select().maybeSingle(), update().eq().is(), insert().
 */
function fakeSupabase(state: {
  orders: Row[];
  purchases: Row[];
  downloadLinks: Row[];
  audits: Row[];
  events: Row[];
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

  function matches(row: Row, filters: [string, unknown][]): boolean {
    return filters.every(([column, value]) =>
      Array.isArray(value)
        ? value.includes(row[column])
        : row[column] === value,
    );
  }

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
              refund_amount_usd_cents: args.p_amount_usd_cents,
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
        return { data: true, error: null };
      }
      return { data: null, error: null };
    },
    from(name: string) {
      const rows = table(name);
      const filters: [string, unknown][] = [];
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
        update(values: Row) {
          updateValues = values;
          return chain;
        },
        insert(values: Row) {
          // Simulate migration 0021 unique audit indexes.
          if (name === 'admin_audit_logs') {
            const meta = (values.metadata ?? {}) as Row;
            const key =
              values.action === 'polar_refund_recorded'
                ? meta.polar_refund_id
                : meta.polar_order_id;
            const duplicate = rows.some(
              (row) =>
                row.action === values.action &&
                ((row.metadata ?? {}) as Row).polar_refund_id ===
                  meta.polar_refund_id &&
                ((row.metadata ?? {}) as Row).polar_order_id ===
                  meta.polar_order_id &&
                key !== undefined &&
                key !== null,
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

            if (!row) {
              return Promise.resolve({ data: null, error: null });
            }

            // Test hook: simulate losing the CAS race because the
            // order changed state between lookup and update.
            if (row.__cas_lose_status) {
              row.status = row.__cas_lose_status;
              delete row.__cas_lose_status;
              return Promise.resolve({ data: null, error: null });
            }

            Object.assign(row, updateValues);
            return Promise.resolve({ data: { id: row.id }, error: null });
          }

          const row = rows.find((r) => matches(r, filters));
          return Promise.resolve({ data: row ?? null, error: null });
        },
        then(
          resolve: (v: { data: unknown; error: null }) => void,
        ) {
          if (updateValues) {
            for (const row of rows) {
              if (matches(row, filters)) {
                Object.assign(row, updateValues);
              }
            }

            resolve({ data: null, error: null });
            return;
          }

          resolve({
            data: rows.filter((r) => matches(r, filters)),
            error: null,
          });
        },
      };

      return chain;
    },
  } as never;
}

function paidState(): {
  orders: Row[];
  purchases: Row[];
  downloadLinks: Row[];
  audits: Row[];
  events: Row[];
} {
  return {
    orders: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        order_number: 'ES-0123456789ABCDEF',
        status: 'paid',
        amount_usd_cents: 499,
        currency: 'USD',
        polar_checkout_id: 'checkout_1',
        polar_order_id: 'polar_order_1',
        created_at: new Date().toISOString(),
        refunded_usd_cents: 0,
        discount_code_id: null,
        discount_counted_at: null,
      },
    ],
    purchases: [
      { id: 'purchase_1', order_id: '11111111-1111-4111-8111-111111111111' },
    ],
    downloadLinks: [
      { id: 'link_1', purchase_id: 'purchase_1', revoked_at: null },
    ],
    audits: [] as Row[],
    events: [] as Row[],
  };
}

describe('processPolarWebhook refunds', () => {
  beforeEach(() => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
  });

  afterEach(() => {
    delete process.env.CARD_PAYMENTS_ENABLED;
  });

  it('flips a paid order to refunded and revokes download links on refund.created', async () => {
    const state = paidState();

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_1',
      rawEvent: {
        type: 'refund.created',
        data: {
          id: 'refund_1',
          order_id: 'polar_order_1',
          amount: 594,
          currency: 'usd',
          status: 'succeeded',
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'refunded' });
    expect(state.orders[0].status).toBe('refunded');
    expect(state.orders[0].refunded_at).toBeTruthy();
    expect(state.downloadLinks[0].revoked_at).toBeTruthy();
    expect(
      state.audits.map((audit) => audit.action),
    ).toEqual(['polar_refund_recorded', 'polar_refund_confirmed']);
  });

  it('keeps the order paid on a partial refund', async () => {
    const state = paidState();

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_2',
      rawEvent: {
        type: 'refund.created',
        data: {
          id: 'refund_2',
          order_id: 'polar_order_1',
          amount: 100,
          currency: 'usd',
          status: 'succeeded',
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'partial-refund' });
    expect(state.orders[0].status).toBe('paid');
    expect(state.orders[0].refunded_usd_cents).toBe(100);
    expect(state.downloadLinks[0].revoked_at).toBeNull();
  });

  it('handles order.updated reporting a refunded status', async () => {
    const state = paidState();

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_3',
      rawEvent: {
        type: 'order.updated',
        data: {
          id: 'polar_order_1',
          status: 'refunded',
          currency: 'usd',
          subtotal_amount: 499,
          refunded_amount: 594,
          checkout_id: 'checkout_1',
          metadata: {
            order_id: '11111111-1111-4111-8111-111111111111',
          },
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'refunded' });
    expect(state.orders[0].status).toBe('refunded');
  });

  it('accepts a second checkout when signed metadata and amount match', async () => {
    const state = paidState();
    state.orders[0].status = 'pending_payment';
    state.orders[0].polar_order_id = null;

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_4',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_2',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 499,
          discount_amount: 0,
          checkout_id: 'checkout_other',
          metadata: {
            order_id: '11111111-1111-4111-8111-111111111111',
          },
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'paid' });
    expect(state.orders[0].status).toBe('paid');
    expect(state.orders[0].polar_checkout_id).toBe('checkout_other');
  });

  it('pays via the stored checkout id when metadata is absent', async () => {
    const state = paidState();
    state.orders[0].status = 'pending_payment';
    state.orders[0].polar_order_id = null;

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_5',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_3',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 499,
          discount_amount: 0,
          checkout_id: 'checkout_1',
          metadata: {},
        },
      },
    });

    // Found via the stored checkout id with no metadata: the normal
    // path, no mismatch.
    expect(result).toEqual({ status: 'ok', action: 'paid' });
  });

  it('does not mark paid when a pre-existing checkout settles with the card switch off', async () => {
    delete process.env.CARD_PAYMENTS_ENABLED;
    const state = paidState();
    state.orders[0].status = 'pending_payment';
    state.orders[0].polar_order_id = null;

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_6',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_9',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 499,
          discount_amount: 0,
          checkout_id: 'checkout_1',
          metadata: {
            order_id: '11111111-1111-4111-8111-111111111111',
          },
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'refund-needed' });
    expect(state.orders[0].status).toBe('pending_payment');
    expect(state.audits.map((audit) => audit.action)).toEqual([
      'card_disabled_payment_refund_needed',
    ]);
    expect(state.events).toHaveLength(1);
  });

  it('queues refund-needed when the paid CAS loses to a cancellation', async () => {
    const state = paidState();
    state.orders[0].status = 'pending_payment';
    state.orders[0].polar_order_id = null;
    state.orders[0].__cas_lose_status = 'cancelled';

    const result = await processPolarWebhook(fakeSupabase(state), {
      webhookId: 'wh_7',
      rawEvent: {
        type: 'order.paid',
        data: {
          id: 'polar_order_10',
          status: 'paid',
          currency: 'usd',
          subtotal_amount: 499,
          discount_amount: 0,
          checkout_id: 'checkout_1',
          metadata: {
            order_id: '11111111-1111-4111-8111-111111111111',
          },
        },
      },
    });

    expect(result).toEqual({ status: 'ok', action: 'refund-needed' });
    expect(state.orders[0].status).toBe('cancelled');
    expect(state.audits.map((audit) => audit.action)).toEqual([
      'duplicate_payment_refund_needed',
    ]);
  });
});
