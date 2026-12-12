import { describe, expect, it, vi } from 'vitest';

import { buildReceiptEmail } from '@/backend/email/receipt';
import { sendOrderReceipt } from '@/backend/email/service';

type Row = Record<string, unknown>;

function fakeSupabase(order: Row | null) {
  const state = { order };

  return {
    state,
    from() {
      const filters: Array<[string, unknown]> = [];
      let updateValues: Row | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) => row[column] === value);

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
        update(values: Row) {
          updateValues = values;
          return chain;
        },
        maybeSingle() {
          const row = state.order;

          if (!row) {
            return Promise.resolve({ data: null, error: null });
          }

          if (updateValues) {
            if (!matches(row)) {
              return Promise.resolve({ data: null, error: null });
            }

            Object.assign(row, updateValues);
            return Promise.resolve({ data: { id: row.id }, error: null });
          }

          return Promise.resolve({
            data: matches(row) ? row : null,
            error: null,
          });
        },
        then(resolve: (v: { data: null; error: null }) => void) {
          const row = state.order;

          if (row && updateValues && matches(row)) {
            Object.assign(row, updateValues);
          }

          resolve({ data: null, error: null });
        },
      };

      return chain;
    },
  } as never;
}

function paidOrder(overrides: Row = {}): Row {
  return {
    id: 'order-1',
    order_number: 'ES-0123456789ABCDEF',
    status: 'paid',
    currency: 'PKR',
    amount_pkr: 1500,
    amount_usd_cents: null,
    paid_at: '2026-12-12T06:00:00.000Z',
    is_preorder: false,
    release_at_snapshot: null,
    receipt_sent_at: null,
    buyer_name_snapshot: null,
    buyer: { name: 'Fatima <script>', email: 'fatima@example.com' },
    ebook: { title: 'Haraa Junoon', release_at: null },
    bundle: null,
    ...overrides,
  };
}

const config = { resendApiKey: 'test-key', from: 'Store <r@example.com>' };

describe('buildReceiptEmail', () => {
  it('contains order details and store links but no download link', () => {
    const email = buildReceiptEmail({
      orderNumber: 'ES-0123456789ABCDEF',
      buyerName: 'Fatima',
      bundleName: null,
      items: [{ title: 'Haraa Junoon', releaseAt: null }],
      currency: 'PKR',
      amount: 1500,
      paidAt: '2026-12-12T06:00:00.000Z',
      appUrl: 'https://store.example.com',
    });

    expect(email.subject).toContain('ES-0123456789ABCDEF');
    expect(email.html).toContain('Huma Qureshi Ebooks');
    expect(email.html).toContain('Haraa Junoon');
    expect(email.html).toContain(
      'https://store.example.com/orders/ES-0123456789ABCDEF',
    );
    expect(email.html).toContain('https://store.example.com/library');
    expect(email.text).toContain('Amount paid:');
    // Delivery stays on the store: no download URL or token anywhere.
    expect(email.html).not.toContain('/downloads/');
    expect(email.text).not.toContain('/downloads/');
    expect(email.html).not.toContain('—');
  });

  it('escapes buyer-controlled values and shows preorder release', () => {
    const email = buildReceiptEmail({
      orderNumber: 'ES-1',
      buyerName: '<img src=x onerror=alert(1)>',
      bundleName: 'Bundle <b>One</b>',
      items: [
        { title: 'Book <i>A</i>', releaseAt: '2027-01-10T00:00:00.000Z' },
        { title: 'Book B', releaseAt: null },
      ],
      currency: 'USD',
      amount: 599,
      paidAt: '2026-12-12T06:00:00.000Z',
      appUrl: 'https://store.example.com',
    });

    expect(email.html).not.toContain('<img src=x');
    expect(email.html).toContain('&lt;img');
    expect(email.html).not.toContain('<b>One</b>');
    expect(email.text).toContain('pre-order, unlocks on');
    expect(email.text).toContain('Ebook price: $5.99');
    // Card switch off (default): Polar must appear nowhere.
    expect(email.text).not.toContain('Polar');
    expect(email.html).not.toContain('Polar');
  });

  it('shows the Polar tax note only when the card switch is on', () => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    try {
      const email = buildReceiptEmail({
        orderNumber: 'ES-2',
        buyerName: 'Buyer',
        bundleName: null,
        items: [{ title: 'Book A', releaseAt: null }],
        currency: 'USD',
        amount: 499,
        paidAt: '2026-12-12T06:00:00.000Z',
        appUrl: 'https://store.example.com',
      });
      expect(email.text).toContain('handled by Polar');
      expect(email.html).toContain('handled by Polar');
    } finally {
      delete process.env.CARD_PAYMENTS_ENABLED;
    }
  });
});

describe('sendOrderReceipt', () => {
  it('skips gracefully when email is not configured', async () => {
    const fetchFn = vi.fn();
    const result = await sendOrderReceipt(fakeSupabase(paidOrder()), 'order-1', {
      config: null,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
    });

    expect(result).toEqual({ status: 'unconfigured' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends once and stamps receipt_sent_at; second call is already-sent', async () => {
    const supabase = fakeSupabase(paidOrder());
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));

    const first = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
    });
    const second = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
    });

    expect(first).toEqual({ status: 'sent' });
    expect(second).toEqual({ status: 'already-sent' });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const calls = fetchFn.mock.calls as unknown as unknown[][];
    const init = calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.to).toEqual(['fatima@example.com']);
    expect(body.html).not.toContain('/downloads/');
    expect(body.html).not.toContain('<script>');
  });

  it('force resend sends again even when already stamped', async () => {
    const supabase = fakeSupabase(
      paidOrder({ receipt_sent_at: '2026-12-12T06:00:00.000Z' }),
    );
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));

    const result = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
      force: true,
    });

    expect(result).toEqual({ status: 'sent' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rolls back the claim when the provider fails so retry works', async () => {
    const order = paidOrder();
    const supabase = fakeSupabase(order);
    const failing = vi.fn(async () => new Response('no', { status: 500 }));

    const failed = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: failing as never,
    });

    expect(failed).toEqual({ status: 'error' });
    expect(order.receipt_sent_at).toBeNull();

    const ok = vi.fn(async () => new Response('{}', { status: 200 }));
    const retried = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: ok as never,
    });

    expect(retried).toEqual({ status: 'sent' });
  });

  it('does not send for unpaid orders', async () => {
    const fetchFn = vi.fn();
    const result = await sendOrderReceipt(
      fakeSupabase(paidOrder({ status: 'pending_payment' })),
      'order-1',
      {
        config,
        appUrl: 'https://store.example.com',
        fetchFn: fetchFn as never,
      },
    );

    expect(result).toEqual({ status: 'not-paid' });
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it('sends a Resend Idempotency-Key and greets the snapshot name', async () => {
    const supabase = fakeSupabase(
      paidOrder({ buyer_name_snapshot: 'Snapshot Name' }),
    );
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));

    const result = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
    });

    expect(result).toEqual({ status: 'sent' });
    const calls = fetchFn.mock.calls as unknown as unknown[][];
    const init = calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toBe('order-receipt-order-1');
    const body = JSON.parse(init.body as string);
    expect(body.text).toContain('Assalam-o-Alaikum Snapshot Name,');
  });

  it('force resend within a minute is refused as a double-click', async () => {
    const supabase = fakeSupabase(
      paidOrder({ receipt_sent_at: new Date().toISOString() }),
    );
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));

    const result = await sendOrderReceipt(supabase, 'order-1', {
      config,
      appUrl: 'https://store.example.com',
      fetchFn: fetchFn as never,
      force: true,
    });

    expect(result).toEqual({ status: 'already-sent' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

});
