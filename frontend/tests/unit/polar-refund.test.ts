import { describe, expect, it } from 'vitest';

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
          rows.push(values);
          return Promise.resolve({ error: null });
        },
        maybeSingle() {
          if (updateValues) {
            const row = rows.find((r) => matches(r, filters));

            if (!row) {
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
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0].action).toBe('polar_refund_confirmed');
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

    expect(result).toEqual({ status: 'ok', action: 'ignored' });
    expect(state.orders[0].status).toBe('paid');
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

  it('rejects a checkout id mismatch', async () => {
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

    expect(result).toEqual({ status: 'invalid', reason: 'checkout mismatch' });
    expect(state.orders[0].status).toBe('pending_payment');
  });
});
