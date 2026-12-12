import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { getOrderByNumber } from '@/backend/orders/queries';
import type { Review, ReviewStatus } from '@/types/domain';

export const reviewInputSchema = z.object({
  orderNumber: z.string().trim().min(3).max(32),
  buyerEmail: z.string().trim().email('Enter a valid email address.').max(254),
  rating: z.coerce.number().int().min(1).max(5),
  body: z.string().trim().max(500, 'Review must be at most 500 characters.'),
  displayName: z
    .string()
    .trim()
    .max(80, 'Display name must be at most 80 characters.')
    .optional(),
});

export type ReviewInput = z.infer<typeof reviewInputSchema>;

export type SubmitReviewResult =
  | { status: 'ok'; review: Review; edited: boolean }
  | { status: 'order-not-found' }
  | { status: 'email-mismatch' }
  | { status: 'not-paid' }
  | { status: 'wrong-ebook' }
  | { status: 'error' };

const REVIEW_FIELDS =
  'id,order_id,ebook_id,buyer_id,rating,body,display_name,status,created_at,updated_at';

function defaultDisplayName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first ? first.slice(0, 80) : 'Reader';
}

/**
 * Verified-buyer review submission. The order number plus the
 * checkout email must match a paid (not refunded) order for this
 * ebook — the same second-factor pattern as delivery. A bundle
 * order qualifies for every ebook in its order_items. One review
 * per (order, ebook); resubmitting edits it and sends it back to
 * moderation.
 */
export async function submitReview(
  supabase: SupabaseClient,
  input: ReviewInput & { ebookId: string },
): Promise<SubmitReviewResult> {
  const lookup = await getOrderByNumber(input.orderNumber.trim().toUpperCase());

  if (lookup.status === 'unconfigured' || lookup.status === 'error') {
    return { status: 'error' };
  }

  if (lookup.status !== 'ok') {
    return { status: 'order-not-found' };
  }

  if (
    lookup.buyer.email.toLowerCase() !== input.buyerEmail.trim().toLowerCase()
  ) {
    return { status: 'email-mismatch' };
  }

  if (lookup.order.status !== 'paid') {
    return { status: 'not-paid' };
  }

  if (lookup.ebook?.id !== input.ebookId) {
    // Bundle orders have no single ebook: the reviewed ebook must be
    // one of the order's items.
    if (!lookup.bundle) {
      return { status: 'wrong-ebook' };
    }

    const { data: item, error: itemError } = await supabase
      .from('order_items')
      .select('ebook_id')
      .eq('order_id', lookup.order.id)
      .eq('ebook_id', input.ebookId)
      .maybeSingle();

    if (itemError) {
      logError('Review submit: order item lookup failed', {
        code: itemError.code,
      });
      return { status: 'error' };
    }

    if (!item) {
      return { status: 'wrong-ebook' };
    }
  }

  const { data: orderRow, error: orderError } = await supabase
    .from('orders')
    .select('buyer_id,buyer_name_snapshot')
    .eq('id', lookup.order.id)
    .maybeSingle();

  if (orderError || !orderRow) {
    logError('Review submit: order buyer lookup failed', {
      code: orderError?.code,
    });
    return { status: 'error' };
  }

  const displayName =
    input.displayName?.trim() ||
    defaultDisplayName(
      (orderRow as { buyer_name_snapshot?: string | null }).buyer_name_snapshot ??
        lookup.buyer.name,
    );

  const { data: existing, error: existingError } = await supabase
    .from('reviews')
    .select('id')
    .eq('order_id', lookup.order.id)
    .eq('ebook_id', input.ebookId)
    .maybeSingle();

  if (existingError) {
    logError('Review submit: existing lookup failed', {
      code: existingError.code,
    });
    return { status: 'error' };
  }

  const payload = {
    order_id: lookup.order.id,
    ebook_id: input.ebookId,
    buyer_id: (orderRow as { buyer_id: string }).buyer_id,
    rating: input.rating,
    body: input.body,
    display_name: displayName,
    status: 'pending' as ReviewStatus,
    updated_at: new Date().toISOString(),
  };

  if (existing) {
    const { data, error } = await supabase
      .from('reviews')
      .update(payload)
      .eq('id', (existing as { id: string }).id)
      .select(REVIEW_FIELDS)
      .single();

    if (error) {
      logError('Review submit: update failed', { code: error.code });
      return { status: 'error' };
    }

    return { status: 'ok', review: data as Review, edited: true };
  }

  const { data, error } = await supabase
    .from('reviews')
    .insert(payload)
    .select(REVIEW_FIELDS)
    .single();

  if (error) {
    logError('Review submit: insert failed', { code: error.code });
    return { status: 'error' };
  }

  return { status: 'ok', review: data as Review, edited: false };
}

export type RatingSummary = {
  average: number;
  count: number;
};

/** Approved-review rating summaries keyed by ebook id. */
export async function getRatingSummaries(
  supabase: SupabaseClient,
  ebookIds: string[],
): Promise<Map<string, RatingSummary>> {
  const summaries = new Map<string, RatingSummary>();

  if (ebookIds.length === 0) {
    return summaries;
  }

  const { data, error } = await supabase
    .from('reviews')
    .select('ebook_id,rating')
    .eq('status', 'approved')
    .in('ebook_id', ebookIds);

  if (error) {
    logError('Rating summaries failed', { code: error.code });
    return summaries;
  }

  const totals = new Map<string, { sum: number; count: number }>();

  for (const row of (data ?? []) as { ebook_id: string; rating: number }[]) {
    const entry = totals.get(row.ebook_id) ?? { sum: 0, count: 0 };
    entry.sum += row.rating;
    entry.count += 1;
    totals.set(row.ebook_id, entry);
  }

  for (const [ebookId, entry] of totals) {
    summaries.set(ebookId, {
      average: Math.round((entry.sum / entry.count) * 10) / 10,
      count: entry.count,
    });
  }

  return summaries;
}

export async function listApprovedReviews(
  supabase: SupabaseClient,
  ebookId: string,
  limit = 20,
): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select(REVIEW_FIELDS)
    .eq('ebook_id', ebookId)
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    logError('Approved reviews failed', { code: error.code });
    return [];
  }

  return (data ?? []) as Review[];
}

export type AdminReview = Review & {
  ebook_title: string | null;
  order_number: string | null;
  buyer_email: string | null;
};

export type AdminReviewListResult =
  | { status: 'ok'; reviews: AdminReview[] }
  | { status: 'error' };

export async function listAdminReviews(
  supabase: SupabaseClient,
  status?: ReviewStatus,
): Promise<AdminReviewListResult> {
  let query = supabase
    .from('reviews')
    .select(
      `${REVIEW_FIELDS},ebook:ebooks(title),order:orders(order_number),buyer:buyers(email)`,
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (status) {
    query = query.eq('status', status);
  }

  const { data, error } = await query;

  if (error) {
    logError('Admin reviews failed', { code: error.code });
    return { status: 'error' };
  }

  const reviews = ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    ...(row as unknown as Review),
    ebook_title:
      (row.ebook as { title?: string } | null)?.title ?? null,
    order_number:
      (row.order as { order_number?: string } | null)?.order_number ?? null,
    buyer_email:
      (row.buyer as { email?: string } | null)?.email ?? null,
  }));

  return { status: 'ok', reviews };
}

export async function setReviewStatus(
  supabase: SupabaseClient,
  id: string,
  status: ReviewStatus,
): Promise<boolean> {
  const { error } = await supabase
    .from('reviews')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    logError('Review status update failed', { code: error.code });
    return false;
  }

  return true;
}
