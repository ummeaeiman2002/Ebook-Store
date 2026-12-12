import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import type { OrderLookupResult } from '@/backend/orders/queries';

const lookupMock = vi.fn<() => Promise<OrderLookupResult>>();

vi.mock('@/backend/orders/queries', () => ({
  getOrderByNumber: () => lookupMock(),
}));

import {
  getRatingSummaries,
  submitReview,
} from '@/backend/reviews/service';

function paidLookup(
  overrides: Partial<{
    status: string;
    email: string;
    ebookId: string;
  }> = {},
): OrderLookupResult {
  return {
    status: 'ok',
    order: {
      id: 'order-1',
      order_number: 'ES-TEST',
      amount_pkr: 600,
      amount_usd_cents: null,
      currency: 'PKR',
      status: (overrides.status ?? 'paid') as never,
      created_at: '2026-12-01T00:00:00.000Z',
      is_preorder: false,
      release_at_snapshot: null,
      discount_code: null,
      discount_percent: null,
      amount_before_discount_pkr: null,
      amount_before_discount_usd_cents: null,
      discount_amount_pkr: null,
      discount_amount_usd_cents: null,
      admin_message: null,
      admin_message_at: null,
      refund_pending: false,
    },
    ebook: {
      id: overrides.ebookId ?? 'ebook-1',
      title: 'Test Novel',
      slug: 'test-novel',
      release_at: null,
    },
    bundle: null,
    buyer: {
      name: 'Aisha Khan',
      email: overrides.email ?? 'aisha@example.com',
      mobile: '03001234567',
    },
    delivery: {
      purchaseId: null,
      pdfStatus: null,
      acknowledgedAt: null,
      hasDownloadLink: false,
      hasActiveDownloadLink: false,
    },
    manualPayment: null,
  };
}

function bundlePaidLookup(): OrderLookupResult {
  const base = paidLookup();
  if (base.status !== 'ok') {
    return base;
  }
  return {
    ...base,
    ebook: null,
    bundle: {
      id: 'bundle-1',
      name: 'Romance Collection',
      slug: 'romance-collection',
    },
  };
}

function reviewFakeSupabase(
  existingReviewId: string | null = null,
  bundleItemEbookIds: string[] = [],
) {
  const inserted: Array<Record<string, unknown>> = [];
  const updated: Array<Record<string, unknown>> = [];

  const client = {
    from(table: string) {
      const eqFilters: Record<string, unknown> = {};
      const builder = {
        select() {
          return builder;
        },
        insert(values?: Record<string, unknown>) {
          if (table === 'reviews' && values) inserted.push(values);
          return builder;
        },
        update(values?: Record<string, unknown>) {
          if (table === 'reviews' && values) updated.push(values);
          return builder;
        },
        eq(column?: string, value?: unknown) {
          if (column) eqFilters[column] = value;
          return builder;
        },
        in() {
          return builder;
        },
        async maybeSingle() {
          if (table === 'order_items') {
            return bundleItemEbookIds.includes(
              eqFilters.ebook_id as string,
            )
              ? { data: { ebook_id: eqFilters.ebook_id }, error: null }
              : { data: null, error: null };
          }
          if (table === 'orders') {
            return {
              data: { buyer_id: 'buyer-1', buyer_name_snapshot: 'Aisha Khan' },
              error: null,
            };
          }
          if (table === 'reviews') {
            return {
              data: existingReviewId ? { id: existingReviewId } : null,
              error: null,
            };
          }
          return { data: null, error: null };
        },
        async single() {
          const values =
            inserted[inserted.length - 1] ?? updated[updated.length - 1] ?? {};
          return {
            data: {
              id: existingReviewId ?? 'review-1',
              created_at: '2026-12-01T00:00:00.000Z',
              ...values,
            },
            error: null,
          };
        },
        // Awaitable for list queries (rating summaries).
        then(resolve: (value: unknown) => void) {
          resolve({
            data: [
              { ebook_id: 'ebook-1', rating: 5 },
              { ebook_id: 'ebook-1', rating: 4 },
              { ebook_id: 'ebook-2', rating: 3 },
            ],
            error: null,
          });
        },
      };
      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    inserted,
    updated,
  };
}

const input = {
  orderNumber: 'ES-TEST',
  buyerEmail: 'aisha@example.com',
  rating: 5,
  body: 'Loved it.',
  ebookId: 'ebook-1',
};

describe('review eligibility', () => {
  it('accepts a paid verified buyer and defaults display name to first name', async () => {
    lookupMock.mockResolvedValue(paidLookup());
    const { supabase, inserted } = reviewFakeSupabase();

    const result = await submitReview(supabase, input);

    expect(result.status).toBe('ok');
    expect(inserted[0]).toMatchObject({
      rating: 5,
      body: 'Loved it.',
      display_name: 'Aisha',
      status: 'pending',
    });
  });

  it('edits the existing review instead of creating a second one', async () => {
    lookupMock.mockResolvedValue(paidLookup());
    const { supabase, inserted, updated } = reviewFakeSupabase('review-9');

    const result = await submitReview(supabase, { ...input, rating: 4 });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.edited).toBe(true);
    }
    expect(inserted).toHaveLength(0);
    expect(updated[0]).toMatchObject({ rating: 4, status: 'pending' });
  });

  it('rejects unpaid, refunded, wrong-email and wrong-ebook attempts', async () => {
    const { supabase } = reviewFakeSupabase();

    lookupMock.mockResolvedValue(paidLookup({ status: 'pending_payment' }));
    expect((await submitReview(supabase, input)).status).toBe('not-paid');

    lookupMock.mockResolvedValue(paidLookup({ status: 'refunded' }));
    expect((await submitReview(supabase, input)).status).toBe('not-paid');

    lookupMock.mockResolvedValue(paidLookup());
    expect(
      (
        await submitReview(supabase, {
          ...input,
          buyerEmail: 'someone-else@example.com',
        })
      ).status,
    ).toBe('email-mismatch');

    lookupMock.mockResolvedValue(paidLookup({ ebookId: 'ebook-2' }));
    expect((await submitReview(supabase, input)).status).toBe('wrong-ebook');

    lookupMock.mockResolvedValue({ status: 'not-found' });
    expect((await submitReview(supabase, input)).status).toBe(
      'order-not-found',
    );
  });

  it('accepts a bundle buyer reviewing an included ebook', async () => {
    lookupMock.mockResolvedValue(bundlePaidLookup());
    const { supabase, inserted } = reviewFakeSupabase(null, [
      'ebook-1',
      'ebook-2',
    ]);

    const first = await submitReview(supabase, input);
    expect(first.status).toBe('ok');
    expect(inserted[0]).toMatchObject({ ebook_id: 'ebook-1' });

    // The same bundle order can review the other included ebook too.
    const second = await submitReview(supabase, {
      ...input,
      ebookId: 'ebook-2',
    });
    expect(second.status).toBe('ok');
    expect(inserted[1]).toMatchObject({ ebook_id: 'ebook-2' });
  });

  it('rejects a bundle buyer reviewing an ebook outside the bundle', async () => {
    lookupMock.mockResolvedValue(bundlePaidLookup());
    const { supabase } = reviewFakeSupabase(null, ['ebook-1', 'ebook-2']);

    const result = await submitReview(supabase, {
      ...input,
      ebookId: 'ebook-3',
    });

    expect(result.status).toBe('wrong-ebook');
  });
});

describe('rating summaries', () => {
  it('averages approved ratings per ebook', async () => {
    const { supabase } = reviewFakeSupabase();
    const summaries = await getRatingSummaries(supabase, ['ebook-1', 'ebook-2']);

    expect(summaries.get('ebook-1')).toEqual({ average: 4.5, count: 2 });
    expect(summaries.get('ebook-2')).toEqual({ average: 3, count: 1 });
  });
});
