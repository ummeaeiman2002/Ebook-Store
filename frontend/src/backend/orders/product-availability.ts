import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { logError } from '@/backend/lib/logger';

export type ProductAvailability =
  | { status: 'ok' }
  | { status: 'unavailable'; reason: 'unpublished' | 'missing-pdf' }
  | { status: 'error' };

type EbookAvailabilityRow = {
  status: string;
  pdf_path: string | null;
  release_at: string | null;
};

function ebookSellable(row: EbookAvailabilityRow, now: Date): boolean {
  if (row.status !== 'published') {
    return false;
  }

  // A pre-order ebook may sell before its PDF is uploaded; once
  // released, a published ebook without a PDF must not take money
  // for a download that cannot be delivered.
  const releaseMs = row.release_at
    ? new Date(row.release_at).getTime()
    : null;
  const awaitingRelease =
    releaseMs !== null &&
    Number.isFinite(releaseMs) &&
    releaseMs > now.getTime();

  return awaitingRelease || Boolean(row.pdf_path);
}

/**
 * Re-checks at payment time that the ordered product is still
 * sellable: published, and (once released) backed by a PDF. An
 * ebook/bundle unpublished after checkout, or a released ebook
 * whose PDF was removed, blocks payment instead of taking money
 * for an undeliverable product. Bundle orders check every item.
 */
export async function checkOrderProductAvailability(
  supabase: SupabaseClient,
  order: { ebook_id: string | null; bundle_id: string | null },
  now: Date = new Date(),
): Promise<ProductAvailability> {
  if (order.ebook_id) {
    const { data, error } = await supabase
      .from('ebooks')
      .select('status,pdf_path,release_at')
      .eq('id', order.ebook_id)
      .maybeSingle();

    if (error) {
      logError('Product availability: ebook lookup failed', {
        code: error.code,
      });
      return { status: 'error' };
    }

    if (!data) {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    const row = data as EbookAvailabilityRow;

    if (row.status !== 'published') {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    return ebookSellable(row, now)
      ? { status: 'ok' }
      : { status: 'unavailable', reason: 'missing-pdf' };
  }

  if (order.bundle_id) {
    const { data: bundle, error: bundleError } = await supabase
      .from('bundles')
      .select('status')
      .eq('id', order.bundle_id)
      .maybeSingle();

    if (bundleError) {
      logError('Product availability: bundle lookup failed', {
        code: bundleError.code,
      });
      return { status: 'error' };
    }

    if (!bundle || bundle.status !== 'published') {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    const { data: itemRows, error: itemsError } = await supabase
      .from('bundle_ebooks')
      .select('ebook_id')
      .eq('bundle_id', order.bundle_id);

    if (itemsError) {
      logError('Product availability: bundle items lookup failed', {
        code: itemsError.code,
      });
      return { status: 'error' };
    }

    const ebookIds = ((itemRows ?? []) as { ebook_id: string }[]).map(
      (row) => row.ebook_id,
    );

    if (ebookIds.length === 0) {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    const { data: ebooks, error: ebooksError } = await supabase
      .from('ebooks')
      .select('status,pdf_path,release_at')
      .in('id', ebookIds);

    if (ebooksError) {
      logError('Product availability: bundle ebooks lookup failed', {
        code: ebooksError.code,
      });
      return { status: 'error' };
    }

    const rows = (ebooks ?? []) as EbookAvailabilityRow[];

    if (rows.length !== ebookIds.length) {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    if (rows.some((row) => row.status !== 'published')) {
      return { status: 'unavailable', reason: 'unpublished' };
    }

    return rows.every((row) => ebookSellable(row, now))
      ? { status: 'ok' }
      : { status: 'unavailable', reason: 'missing-pdf' };
  }

  return { status: 'unavailable', reason: 'unpublished' };
}
