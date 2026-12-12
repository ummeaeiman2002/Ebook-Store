import { describe, expect, it, vi } from 'vitest';

import {
  markRefundReturned,
  rejectOrderWithTemplate,
  sendAdminOrderMessage,
} from '@/backend/orders/admin-messages';
import {
  ADMIN_MESSAGE_TEMPLATES,
  fillAdminMessageTemplate,
  getAdminMessageTemplate,
} from '@/features/orders/message-templates';

type Row = Record<string, unknown>;

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';

function fakeSupabase(tables: Record<string, Row[]>) {
  const store: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    store[name] = rows.map((row) => ({ ...row }));
  }

  const client = {
    from(name: string) {
      if (!store[name]) store[name] = [];
      const rows = store[name];
      const filters: [string, unknown][] = [];
      let updateValues: Row | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) => row[column] === value);

      const builder = {
        select: () => builder,
        limit: () => builder,
        order: () => builder,
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        update(values: Row) {
          updateValues = values;
          return builder;
        },
        async maybeSingle() {
          const row = rows.find(matches);
          if (!row) return { data: null, error: null };
          if (updateValues) {
            Object.assign(row, updateValues);
            return { data: { id: row.id }, error: null };
          }
          return { data: { ...row }, error: null };
        },
        then(
          resolve: (v: { data: Row[] | null; error: null }) => void,
        ) {
          if (updateValues) {
            for (const row of rows.filter(matches)) {
              Object.assign(row, updateValues);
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
    order_number: 'ES-ABC123',
    status: 'pending_payment',
    currency: 'USD',
    amount_pkr: null,
    amount_usd_cents: 499,
    buyer: { email: 'buyer@example.com' },
    ebook: { title: 'Jaan-e-Murad' },
    bundle: null,
    admin_message: null,
    admin_message_at: null,
    refund_pending: false,
    refund_pending_amount_pkr: null,
    refund_pending_amount_usd_cents: null,
    ...overrides,
  };
}

describe('admin message templates', () => {
  it('has five templates in English and Roman Urdu, no em-dashes', () => {
    expect(ADMIN_MESSAGE_TEMPLATES).toHaveLength(5);
    for (const template of ADMIN_MESSAGE_TEMPLATES) {
      for (const language of ['en', 'roman-urdu'] as const) {
        expect(template.subject[language]).not.toContain('—');
        expect(template.body[language]).not.toContain('—');
        expect(template.body[language]).toContain('{orderNumber}');
      }
    }
  });

  it('fills order number, amount, currency and ebook name', () => {
    const template = getAdminMessageTemplate('amount-mismatch');
    expect(template).not.toBeNull();

    const filled = fillAdminMessageTemplate(template!, 'en', {
      orderNumber: 'ES-ABC123',
      amount: '4.99',
      currency: 'USD',
      ebook: 'Jaan-e-Murad',
    });

    expect(filled.subject).toContain('ES-ABC123');
    expect(filled.body).toContain('4.99 USD');
    expect(filled.body).toContain('Jaan-e-Murad');
    expect(filled.body).not.toContain('{');
  });

  it('unknown template id returns null', () => {
    expect(getAdminMessageTemplate('nope')).toBeNull();
  });
});

describe('sendAdminOrderMessage', () => {
  it('sends email via Resend and saves the message on the order', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });
    const fetchFn = vi.fn(async (...args: [string, { body: string }]) => { void args; return new Response('{}', { status: 200 }); });

    const result = await sendAdminOrderMessage(
      client,
      { orderId: ORDER_ID, templateId: 'wrong-currency', language: 'en' },
      {
        config: { resendApiKey: 'test-key', from: 'Store <a@b.com>' },
        fetchFn: fetchFn as never,
      },
    );

    expect(result.status).toBe('sent');
    expect(fetchFn).toHaveBeenCalledOnce();
    const payload = JSON.parse(
      fetchFn.mock.calls[0][1].body,
    );
    expect(payload.to).toEqual(['buyer@example.com']);
    expect(payload.text).toContain('4.99 USD');
    expect(store.orders[0].admin_message).toContain('ES-ABC123');
    expect(store.orders[0].admin_message_at).toBeTruthy();
  });

  it('skips email when unconfigured but still saves and returns the text', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });
    const fetchFn = vi.fn();

    const result = await sendAdminOrderMessage(
      client,
      {
        orderId: ORDER_ID,
        templateId: 'screenshot-unclear',
        language: 'roman-urdu',
      },
      { config: null, fetchFn: fetchFn as never },
    );

    expect(result.status).toBe('unconfigured');
    expect(fetchFn).not.toHaveBeenCalled();
    if (result.status === 'unconfigured') {
      expect(result.body).toContain('saaf screenshot');
    }
    expect(store.orders[0].admin_message).toContain('ES-ABC123');
  });

  it('escapes buyer-controlled text in the HTML email', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow({ ebook: { title: '<script>alert(1)</script>' } })],
    });
    const fetchFn = vi.fn(async (...args: [string, { body: string }]) => { void args; return new Response('{}', { status: 200 }); });

    await sendAdminOrderMessage(
      client,
      { orderId: ORDER_ID, templateId: 'amount-mismatch', language: 'en' },
      {
        config: { resendApiKey: 'test-key', from: 'Store <a@b.com>' },
        fetchFn: fetchFn as never,
      },
    );

    const payload = JSON.parse(
      fetchFn.mock.calls[0][1].body,
    );
    expect(payload.html).not.toContain('<script>');
    expect(payload.html).toContain('&lt;script&gt;');
  });
});

describe('rejectOrderWithTemplate', () => {
  it('cancels the order, rejects the proof, records refund pending', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      manual_payment_submissions: [
        {
          id: 'proof-1',
          order_id: ORDER_ID,
          status: 'pending_review',
          rejection_reason: null,
          stated_amount_pkr: null,
          stated_amount_usd_cents: 499,
          submitted_at: '2026-12-12T00:00:00.000Z',
        },
      ],
    });

    const result = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'order-cancelled-refund',
      language: 'en',
    });

    expect(result.status).toBe('ok');
    expect(store.orders[0].status).toBe('cancelled');
    expect(store.orders[0].refund_pending).toBe(true);
    expect(store.orders[0].refund_pending_amount_usd_cents).toBe(499);
    expect(store.orders[0].admin_message).toContain('cancelled');
    expect(store.manual_payment_submissions[0].status).toBe('rejected');
    expect(
      String(store.manual_payment_submissions[0].rejection_reason),
    ).toContain('ES-ABC123');
  });

  it('never cancels a paid order', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow({ status: 'paid' })],
    });

    const result = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'order-cancelled-refund',
      language: 'en',
    });

    expect(result.status).toBe('not-cancellable');
    expect(store.orders[0].status).toBe('paid');
    expect(store.orders[0].refund_pending).toBe(false);
  });

  it('reports already-cancelled distinctly and reconciles leftovers', async () => {
    const { client, store } = fakeSupabase({
      orders: [
        orderRow({
          status: 'cancelled',
          refund_pending: false,
          admin_message: null,
        }),
      ],
      manual_payment_submissions: [
        {
          id: 'proof-1',
          order_id: ORDER_ID,
          status: 'pending_review',
          rejection_reason: null,
          stated_amount_pkr: null,
          stated_amount_usd_cents: 499,
          submitted_at: '2026-12-12T00:00:00.000Z',
        },
      ],
    });

    const result = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'order-cancelled-refund',
      language: 'roman-urdu',
    });

    expect(result.status).toBe('already-cancelled');
    if (result.status === 'already-cancelled') {
      expect(result.changed).toBe(true);
      expect(result.refundPending).toBe(true);
    }
    expect(store.manual_payment_submissions[0].status).toBe('rejected');
    expect(store.orders[0].admin_message).toContain('ES-ABC123');
    expect(store.orders[0].refund_pending).toBe(true);
    expect(store.orders[0].refund_pending_amount_usd_cents).toBe(499);

    // Second retry changes nothing.
    const again = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'order-cancelled-refund',
      language: 'roman-urdu',
    });
    expect(again.status).toBe('already-cancelled');
    if (again.status === 'already-cancelled') {
      expect(again.changed).toBe(false);
    }
  });

  it('refuses non-cancelling templates for reject', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });

    const result = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'amount-mismatch',
      language: 'en',
    });

    expect(result.status).toBe('not-cancel-template');
    expect(store.orders[0].status).toBe('pending_payment');
  });

  it('sets no refund pending without proof evidence or admin confirmation', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });

    const result = await rejectOrderWithTemplate(
      client,
      {
        orderId: ORDER_ID,
        adminUserId: ADMIN_ID,
        templateId: 'order-cancelled-refund',
        language: 'en',
      },
      { config: null },
    );

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.refundPending).toBe(false);
      expect(result.emailSent).toBe(false);
      expect(result.emailConfigured).toBe(false);
    }
    expect(store.orders[0].status).toBe('cancelled');
    expect(store.orders[0].refund_pending).toBe(false);
  });

  it('requires an amount when admin confirms money without proof evidence', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });

    const missing = await rejectOrderWithTemplate(client, {
      orderId: ORDER_ID,
      adminUserId: ADMIN_ID,
      templateId: 'order-cancelled-refund',
      language: 'en',
      buyerSentMoney: true,
    });
    expect(missing.status).toBe('refund-amount-required');
    expect(store.orders[0].status).toBe('pending_payment');

    const ok = await rejectOrderWithTemplate(
      client,
      {
        orderId: ORDER_ID,
        adminUserId: ADMIN_ID,
        templateId: 'order-cancelled-refund',
        language: 'en',
        buyerSentMoney: true,
        refundAmountUsdCents: 450,
      },
      { config: null },
    );
    expect(ok.status).toBe('ok');
    expect(store.orders[0].refund_pending).toBe(true);
    expect(store.orders[0].refund_pending_amount_usd_cents).toBe(450);
  });

  it('explicit no-money overrides proof evidence (fake screenshot)', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      manual_payment_submissions: [
        {
          id: 'proof-1',
          order_id: ORDER_ID,
          status: 'pending_review',
          rejection_reason: null,
          stated_amount_pkr: null,
          stated_amount_usd_cents: 499,
          submitted_at: '2026-12-12T00:00:00.000Z',
        },
      ],
    });

    const result = await rejectOrderWithTemplate(
      client,
      {
        orderId: ORDER_ID,
        adminUserId: ADMIN_ID,
        templateId: 'order-cancelled-refund',
        language: 'en',
        buyerSentMoney: false,
      },
      { config: null },
    );

    expect(result.status).toBe('ok');
    expect(store.orders[0].refund_pending).toBe(false);
  });

  it('emails the cancellation with an idempotency key when configured', async () => {
    const { client } = fakeSupabase({ orders: [orderRow()] });
    const fetchFn = vi.fn(
      async (...args: [string, { headers: Record<string, string> }]) => {
        void args;
        return new Response('{}', { status: 200 });
      },
    );

    const result = await rejectOrderWithTemplate(
      client,
      {
        orderId: ORDER_ID,
        adminUserId: ADMIN_ID,
        templateId: 'order-cancelled-refund',
        language: 'en',
      },
      {
        config: { resendApiKey: 'test-key', from: 'Store <a@b.com>' },
        fetchFn: fetchFn as never,
      },
    );

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.emailSent).toBe(true);
    }
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(fetchFn.mock.calls[0][1].headers['Idempotency-Key']).toContain(
      'order-cancelled-',
    );
  });
});

describe('sendAdminOrderMessage guards', () => {
  it('refuses cancelling templates via send', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });

    const result = await sendAdminOrderMessage(
      client,
      {
        orderId: ORDER_ID,
        templateId: 'order-cancelled-refund',
        language: 'en',
      },
      { config: null },
    );

    expect(result.status).toBe('cancel-template');
    expect(store.orders[0].admin_message).toBeNull();
    expect(store.orders[0].status).toBe('pending_payment');
  });

  it('refuses non-cancel templates when the order is not pending', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow({ status: 'paid' })],
    });

    const result = await sendAdminOrderMessage(
      client,
      { orderId: ORDER_ID, templateId: 'amount-mismatch', language: 'en' },
      { config: null },
    );

    expect(result.status).toBe('not-pending');
  });

  it('keeps the saved message and body when email fails', async () => {
    const { client, store } = fakeSupabase({ orders: [orderRow()] });
    const fetchFn = vi.fn(async () => new Response('no', { status: 500 }));

    const result = await sendAdminOrderMessage(
      client,
      { orderId: ORDER_ID, templateId: 'amount-mismatch', language: 'en' },
      {
        config: { resendApiKey: 'test-key', from: 'Store <a@b.com>' },
        fetchFn: fetchFn as never,
      },
    );

    expect(result.status).toBe('error');
    if (result.status === 'error') {
      expect(result.saved).toBe(true);
      expect(result.body).toContain('ES-ABC123');
    }
    expect(store.orders[0].admin_message).toContain('ES-ABC123');
  });
});

describe('markRefundReturned', () => {
  it('clears the flag and amounts, then reports not-pending', async () => {
    const { client, store } = fakeSupabase({
      orders: [
        orderRow({
          status: 'cancelled',
          refund_pending: true,
          refund_pending_amount_usd_cents: 499,
        }),
      ],
    });

    const result = await markRefundReturned(client, { orderId: ORDER_ID });
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.refundAmountUsdCents).toBe(499);
    }
    expect(store.orders[0].refund_pending).toBe(false);
    expect(store.orders[0].refund_pending_amount_usd_cents).toBeNull();

    const again = await markRefundReturned(client, { orderId: ORDER_ID });
    expect(again.status).toBe('not-pending');
  });
});
