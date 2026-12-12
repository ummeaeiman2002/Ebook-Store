import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getManualPaymentConfig,
  isCardPaymentsEnabled,
} from '@/backend/config/env';
import { submitManualPayment } from '@/backend/payments/manual/service';
import { submitManualPaymentSchema } from '@/backend/payments/manual/validation';
import { ensurePolarCheckoutForOrder } from '@/backend/payments/polar/checkout';
import { checkManualPaymentMismatch } from '@/backend/payments/manual/mismatch';
import { approveManualPayment } from '@/backend/payments/manual/review';

type Row = Record<string, unknown>;

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const EBOOK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function fakeSupabase(tables: Record<string, Row[]>) {
  const store: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    store[name] = rows.map((row) => ({ ...row }));
  }
  let counter = 0;

  const client = {
    async rpc() {
      return { data: true, error: null };
    },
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
    from(name: string) {
      if (!store[name]) store[name] = [];
      const rows = store[name];
      const filters: [string, unknown][] = [];
      let inserted: Row | null = null;
      let updateValues: Row | null = null;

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
    currency: 'USD',
    amount_pkr: null,
    amount_usd_cents: 499,
    created_at: new Date().toISOString(),
    ebook_id: EBOOK_ID,
    bundle_id: null,
    buyer: { email: 'sara@example.com' },
    ...overrides,
  };
}

function ebookRow(): Row {
  return { id: EBOOK_ID, status: 'published', pdf_path: 'book.pdf', release_at: null };
}

const screenshot = {
  bytes: new Uint8Array([0xff, 0xd8, 0xff, 0x00]),
  contentType: 'image/jpeg',
  extension: 'jpg',
};

const ENV_KEYS = [
  'CARD_PAYMENTS_ENABLED',
  'POLAR_ACCESS_TOKEN',
  'POLAR_WEBHOOK_SECRET',
  'NEXT_PUBLIC_APP_URL',
  'MANUAL_PAYMENT_ACCOUNT_NAME',
  'MANUAL_PAYMENT_JAZZCASH_NUMBER',
  'MANUAL_PAYMENT_ENABLED',
  'MANUAL_PAYMENT_INTL_ENABLED',
  'BANK_ACCOUNT_TITLE',
  'BANK_NAME',
  'BANK_IBAN',
  'BANK_SWIFT',
];

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.MANUAL_PAYMENT_ACCOUNT_NAME = 'Store Owner';
  process.env.MANUAL_PAYMENT_JAZZCASH_NUMBER = '03001234567';
  process.env.BANK_ACCOUNT_TITLE = 'Store Owner';
  process.env.BANK_NAME = 'Test Bank';
  process.env.BANK_IBAN = 'PK00TEST0000000000000000';
  process.env.BANK_SWIFT = 'TESTPKKA';
});

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

describe('card payment switch', () => {
  it('is off by default and only on for exactly "true"', () => {
    expect(isCardPaymentsEnabled()).toBe(false);
    process.env.CARD_PAYMENTS_ENABLED = 'false';
    expect(isCardPaymentsEnabled()).toBe(false);
    process.env.CARD_PAYMENTS_ENABLED = 'yes';
    expect(isCardPaymentsEnabled()).toBe(false);
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    expect(isCardPaymentsEnabled()).toBe(true);
  });

  it('rejects new Polar checkout creation while off, even with keys set', async () => {
    process.env.POLAR_ACCESS_TOKEN = 'test-token';
    process.env.POLAR_WEBHOOK_SECRET = 'test-secret';
    process.env.NEXT_PUBLIC_APP_URL = 'https://store.example.com';

    const { client } = fakeSupabase({ orders: [orderRow()] });
    const result = await ensurePolarCheckoutForOrder(
      client,
      'ES-0123456789ABCDEF',
    );
    expect(result.status).toBe('unconfigured');
  });
});

describe('manual payment configs', () => {
  it('PK config offers JazzCash and bank transfer in PKR', () => {
    const config = getManualPaymentConfig('PKR');
    expect(config?.methods.map((m) => m.id)).toEqual([
      'bank_transfer',
      'jazzcash',
    ]);
    expect(config?.methods[0].iban).toBe('PK00TEST0000000000000000');
  });

  it('USD config is bank remittance only, from BANK_* env', () => {
    const config = getManualPaymentConfig('USD');
    expect(config?.methods).toHaveLength(1);
    expect(config?.methods[0]).toMatchObject({
      id: 'bank_transfer',
      accountName: 'Store Owner',
      bankName: 'Test Bank',
      iban: 'PK00TEST0000000000000000',
      swift: 'TESTPKKA',
    });
  });
});

describe('international manual payment (USD remittance)', () => {
  const input = {
    orderNumber: 'ES-0123456789ABCDEF',
    buyerEmail: 'sara@example.com',
    paymentMethod: 'bank_transfer' as const,
    reference: 'SWIFT-REF-99',
    statedAmountUsdCents: 499,
    screenshot,
    country: 'GB',
  };

  it('accepts a USD proof from a non-PK buyer and stores cents', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
      store_settings: [{ id: true, card_payments_enabled: true }],
    });

    const result = await submitManualPayment(client, input);

    expect(result.status).toBe('ok');
    expect(store.manual_payment_submissions[0]).toMatchObject({
      payment_method: 'bank_transfer',
      reference: 'SWIFTREF99',
      stated_amount_pkr: null,
      stated_amount_usd_cents: 499,
      status: 'pending_review',
    });
  });

  it('dedupes reference and screenshot across orders', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [
        {
          id: 'sub-1',
          order_id: 'other-order',
          reference: 'SWIFTREF99',
          screenshot_sha256: 'a'.repeat(64),
          status: 'approved',
        },
      ],
    });

    expect((await submitManualPayment(client, input)).status).toBe(
      'duplicate-proof',
    );
  });

  it('persists BOTH stated amounts exactly as entered (cross-currency visible)', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const result = await submitManualPayment(client, {
      ...input,
      statedAmountPkr: 800,
      statedAmountUsdCents: 499,
    });

    expect(result.status).toBe('ok');
    expect(store.manual_payment_submissions[0]).toMatchObject({
      stated_amount_pkr: 800,
      stated_amount_usd_cents: 499,
    });
  });

  it('accepts a PKR-only stated amount on a USD order so the fraud check can flag it', async () => {
    const { client, store } = fakeSupabase({
      orders: [orderRow({ checkout_country: 'GB' })],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const result = await submitManualPayment(client, {
      ...input,
      statedAmountPkr: 800,
      statedAmountUsdCents: undefined,
    });

    expect(result.status).toBe('ok');
    expect(store.manual_payment_submissions[0]).toMatchObject({
      stated_amount_pkr: 800,
      stated_amount_usd_cents: null,
    });

    const mismatch = checkManualPaymentMismatch({
      order: {
        currency: 'USD',
        amount_pkr: null,
        amount_usd_cents: 499,
        checkout_country: 'GB',
      },
      submission: {
        payment_method: 'bank_transfer',
        stated_amount_pkr: 800,
        stated_amount_usd_cents: null,
      },
    });
    expect(mismatch.mismatch).toBe(true);
    expect(mismatch.reasons.join(' ')).toMatch(/did not enter a USD amount/);
  });

  it('rejects USD manual proofs when card payments are on (card-route)', async () => {
    process.env.CARD_PAYMENTS_ENABLED = 'true';
    const { client, store } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
      store_settings: [{ id: true, card_payments_enabled: true }],
    });

    const result = await submitManualPayment(client, input);

    expect(result.status).toBe('card-route');
    expect(store.manual_payment_submissions).toHaveLength(0);
  });

  it('blocks recycling a rejected proof onto a different order, allows same-order resubmit', async () => {
    const rejected = {
      id: 'sub-old',
      order_id: 'other-order',
      reference: 'SWIFTREF99',
      screenshot_sha256: 'b'.repeat(64),
      status: 'rejected',
    };
    const foreign = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [rejected],
    });
    expect((await submitManualPayment(foreign.client, input)).status).toBe(
      'duplicate-proof',
    );

    const sameOrder = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [{ ...rejected, order_id: ORDER_ID }],
    });
    expect((await submitManualPayment(sameOrder.client, input)).status).toBe(
      'ok',
    );
  });

  it('requires at least one stated amount', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow()],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const withoutAmount = { ...input, statedAmountUsdCents: undefined };
    expect((await submitManualPayment(client, withoutAmount)).status).toBe(
      'amount-required',
    );
  });

  it('parses USD stated amount dollars to cents', () => {
    const parsed = submitManualPaymentSchema.safeParse({
      orderNumber: 'ES-0123456789ABCDEF',
      buyerEmail: 'sara@example.com',
      paymentMethod: 'bank_transfer',
      reference: 'SWIFT99',
      statedAmountUsd: '4.99',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.statedAmountUsd).toBe(499);
    }
  });
});

describe('Pakistan gating unchanged', () => {
  it('rejects a PKR JazzCash proof from a non-PK visitor', async () => {
    const { client } = fakeSupabase({
      orders: [
        orderRow({ currency: 'PKR', amount_pkr: 800, amount_usd_cents: null }),
      ],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const result = await submitManualPayment(client, {
      orderNumber: 'ES-0123456789ABCDEF',
      buyerEmail: 'sara@example.com',
      paymentMethod: 'jazzcash',
      reference: '1234567890',
      statedAmountPkr: 800,
      screenshot,
      country: 'GB',
    });

    expect(result.status).toBe('geo-restricted');
  });

  it('accepts a PKR bank-transfer proof from Pakistan', async () => {
    const { client, store } = fakeSupabase({
      orders: [
        orderRow({ currency: 'PKR', amount_pkr: 800, amount_usd_cents: null }),
      ],
      ebooks: [ebookRow()],
      manual_payment_submissions: [],
    });

    const result = await submitManualPayment(client, {
      orderNumber: 'ES-0123456789ABCDEF',
      buyerEmail: 'sara@example.com',
      paymentMethod: 'bank_transfer',
      reference: 'BANKPKR123',
      statedAmountPkr: 800,
      screenshot,
      country: 'PK',
    });

    expect(result.status).toBe('ok');
    expect(store.manual_payment_submissions[0]).toMatchObject({
      payment_method: 'bank_transfer',
      stated_amount_pkr: 800,
      stated_amount_usd_cents: null,
    });
  });
});


describe('manual approval fraud check (mismatch)', () => {
  const usdOrder = {
    currency: 'USD',
    amount_pkr: null,
    amount_usd_cents: 499,
    checkout_country: 'GB',
  };

  it('flags a USD order paid with a PKR amount (relative in Pakistan)', () => {
    const result = checkManualPaymentMismatch({
      order: usdOrder,
      submission: {
        payment_method: 'bank_transfer',
        stated_amount_pkr: 800,
        stated_amount_usd_cents: null,
      },
    });
    expect(result.mismatch).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/PKR amount/);
  });

  it('flags non-PK checkout claiming JazzCash', () => {
    const result = checkManualPaymentMismatch({
      order: usdOrder,
      submission: {
        payment_method: 'jazzcash',
        stated_amount_pkr: null,
        stated_amount_usd_cents: 499,
      },
    });
    expect(result.mismatch).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/JazzCash/);
  });

  it('flags amount mismatch in either currency', () => {
    expect(
      checkManualPaymentMismatch({
        order: usdOrder,
        submission: {
          payment_method: 'bank_transfer',
          stated_amount_pkr: null,
          stated_amount_usd_cents: 80000,
        },
      }).mismatch,
    ).toBe(true);
    expect(
      checkManualPaymentMismatch({
        order: {
          currency: 'PKR',
          amount_pkr: 800,
          amount_usd_cents: null,
          checkout_country: 'PK',
        },
        submission: {
          payment_method: 'jazzcash',
          stated_amount_pkr: 600,
          stated_amount_usd_cents: null,
        },
      }).mismatch,
    ).toBe(true);
  });

  it('passes a clean international remittance and a clean PK JazzCash proof', () => {
    expect(
      checkManualPaymentMismatch({
        order: usdOrder,
        submission: {
          payment_method: 'bank_transfer',
          stated_amount_pkr: null,
          stated_amount_usd_cents: 499,
        },
      }),
    ).toEqual({ mismatch: false, reasons: [] });
    expect(
      checkManualPaymentMismatch({
        order: {
          currency: 'PKR',
          amount_pkr: 800,
          amount_usd_cents: null,
          checkout_country: 'PK',
        },
        submission: {
          payment_method: 'jazzcash',
          stated_amount_pkr: 800,
          stated_amount_usd_cents: null,
        },
      }).mismatch,
    ).toBe(false);
  });

  it('blocks approval of a mismatched proof without explicit confirmation', async () => {
    const tables = {
      orders: [orderRow({ checkout_country: 'GB' })],
      ebooks: [ebookRow()],
      manual_payment_submissions: [
        {
          id: 'sub-1',
          order_id: ORDER_ID,
          status: 'pending_review',
          payment_method: 'bank_transfer',
          reference: 'RELATIVEPAID800',
          stated_amount_pkr: 800,
          stated_amount_usd_cents: null,
        },
      ],
    };
    const { client, store } = fakeSupabase(tables);

    const blocked = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
    });
    expect(blocked.status).toBe('mismatch-confirmation-required');
    expect(store.orders[0].status).toBe('pending_payment');

    const confirmed = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
      confirmMismatch: true,
    });
    expect(confirmed.status).toBe('ok');
    expect(store.orders[0].status).toBe('paid');
  });
});

describe('manual switch parsing (fail-closed)', () => {
  it('unset or exactly true enables; everything else disables', () => {
    expect(getManualPaymentConfig('PKR')).not.toBeNull();
    process.env.MANUAL_PAYMENT_ENABLED = 'true';
    expect(getManualPaymentConfig('PKR')).not.toBeNull();
    for (const value of ['false', '0', 'no', 'off', 'yes', '1', 'enabled']) {
      process.env.MANUAL_PAYMENT_ENABLED = value;
      expect(getManualPaymentConfig('PKR')).toBeNull();
    }
    delete process.env.MANUAL_PAYMENT_ENABLED;
    process.env.MANUAL_PAYMENT_INTL_ENABLED = 'off';
    expect(getManualPaymentConfig('USD')).toBeNull();
    process.env.MANUAL_PAYMENT_INTL_ENABLED = 'TRUE';
    expect(getManualPaymentConfig('USD')).not.toBeNull();
  });
});

describe('mismatch extra flags', () => {
  it('flags JazzCash on a USD order whatever the checkout country', () => {
    const result = checkManualPaymentMismatch({
      order: {
        currency: 'USD',
        amount_pkr: null,
        amount_usd_cents: 499,
        checkout_country: 'PK',
      },
      submission: {
        payment_method: 'jazzcash',
        stated_amount_pkr: null,
        stated_amount_usd_cents: 499,
      },
    });
    expect(result.mismatch).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/USD order.*JazzCash/);
  });

  it('flags a PKR order with unknown checkout country and missing amount', () => {
    const result = checkManualPaymentMismatch({
      order: {
        currency: 'PKR',
        amount_pkr: 800,
        amount_usd_cents: null,
        checkout_country: null,
      },
      submission: {
        payment_method: 'jazzcash',
        stated_amount_pkr: null,
        stated_amount_usd_cents: null,
      },
    });
    expect(result.mismatch).toBe(true);
    expect(result.reasons.join(' ')).toMatch(/country is unknown/);
    expect(result.reasons.join(' ')).toMatch(/did not enter a PKR amount/);
  });
});

describe('manual approval hardening', () => {
  const pendingProof = {
    id: 'sub-1',
    order_id: ORDER_ID,
    status: 'pending_review',
    payment_method: 'bank_transfer' as const,
    reference: 'SWIFTREF99',
    stated_amount_pkr: null,
    stated_amount_usd_cents: 499,
  };

  it('flags a duplicate manual payment when the order was paid by card', async () => {
    const { client, store } = fakeSupabase({
      orders: [
        orderRow({
          status: 'paid',
          checkout_country: 'GB',
          polar_order_id: 'polar_1',
        }),
      ],
      ebooks: [ebookRow()],
      manual_payment_submissions: [{ ...pendingProof }],
    });

    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      orderId: ORDER_ID,
      adminUserId: 'admin-1',
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.duplicateRefundNeeded).toBe(true);
      expect(result.mismatchReasons).toEqual([]);
    }
    expect(store.orders[0].refund_pending).toBe(true);
    expect(store.orders[0].refund_pending_amount_usd_cents).toBe(499);
    expect(
      (store.admin_audit_logs ?? []).map((row) => row.action),
    ).toContain('manual_duplicate_refund_needed');
    expect(store.manual_payment_submissions[0].status).toBe('approved');
  });

  it('rejects a submission that does not belong to the given order', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow({ checkout_country: 'GB' })],
      ebooks: [ebookRow()],
      manual_payment_submissions: [{ ...pendingProof }],
    });

    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      orderId: '99999999-9999-4999-8999-999999999999',
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('not-found');
  });

  it('does not re-drive an approved proof when the order is no longer paid', async () => {
    const { client } = fakeSupabase({
      orders: [orderRow({ status: 'refunded', checkout_country: 'GB' })],
      ebooks: [ebookRow()],
      manual_payment_submissions: [
        { ...pendingProof, status: 'approved' },
      ],
    });

    const result = await approveManualPayment(client, {
      submissionId: 'sub-1',
      adminUserId: 'admin-1',
    });
    expect(result.status).toBe('order-not-payable');
  });
});
