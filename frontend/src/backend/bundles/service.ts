import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { slugSchema } from '@/backend/ebooks/validation';
import { COVER_PATH_REGEX } from '@/features/ebooks/constants';
import {
  bundlePricingIssueMessage,
  computeBundleSavings,
  validateBundlePricing,
  type BundleSavingsResult,
} from '@/features/bundles/price';
import type { Bundle, EbookStatus } from '@/types/domain';

export { computeBundleSavings, validateBundlePricing };
export type { BundleSavingsResult };

const pricePkrSchema = z
  .string()
  .trim()
  .min(1, 'Enter a price in PKR.')
  .regex(/^\d+$/, 'Use whole rupees only.')
  .transform((value) => Number(value))
  .pipe(z.number().int().min(1, 'Price must be at least Rs 1.').max(1_000_000));

const priceUsdSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === undefined || value === '' ? null : value))
  .pipe(
    z
      .string()
      .regex(/^\d{1,5}(\.\d{1,2})?$/, 'Use dollars and up to two cents, e.g. 9.99.')
      .transform((value) => Math.round(Number(value) * 100))
      .pipe(
        z
          .number()
          .int()
          .min(50, 'USD price must be at least $0.50.')
          .max(100_000, 'Use $1,000 or less.'),
      )
      .nullable(),
  );

export const bundleInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a bundle name.')
    .max(200, 'Use 200 characters or fewer.'),
  slug: slugSchema,
  description: z
    .string()
    .trim()
    .max(5000, 'Use 5,000 characters or fewer.')
    .optional()
    .transform((value) => value ?? ''),
  price_pkr: pricePkrSchema,
  price_usd: priceUsdSchema,
  status: z.enum(['draft', 'published', 'archived']),
  cover_path: z
    .string()
    .regex(COVER_PATH_REGEX, 'Upload the cover again.')
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  ebookIds: z
    .array(z.string().uuid('Choose valid ebooks.'))
    .min(2, 'Choose at least two ebooks for the bundle.')
    .max(50, 'A bundle can include at most 50 ebooks.'),
});

export type BundleInput = z.infer<typeof bundleInputSchema>;

export type BundleEbookOption = {
  id: string;
  title: string;
  price_pkr: number;
  price_usd_cents: number | null;
  status: EbookStatus;
};

export type AdminBundle = Bundle & {
  ebookIds: string[];
  ebooks: BundleEbookOption[];
  savings: BundleSavingsResult;
};

const BUNDLE_FIELDS =
  'id,name,slug,description,price_pkr,price_usd_cents,cover_path,status,polar_product_id,polar_price_id,polar_price_amount_cents,created_at,updated_at';

const BUNDLE_EBOOK_FIELDS = 'id,title,price_pkr,price_usd_cents,status';

type BundleEbookRow = { bundle_id: string; ebook_id: string; sort_order: number };

async function loadBundleEbookRows(
  supabase: SupabaseClient,
  bundleIds: string[],
): Promise<BundleEbookRow[]> {
  if (bundleIds.length === 0) {
    return [];
  }

  const { data, error } = await supabase
    .from('bundle_ebooks')
    .select('bundle_id,ebook_id,sort_order')
    .in('bundle_id', bundleIds)
    .order('sort_order', { ascending: true });

  if (error) {
    logError('Bundle ebooks lookup failed', { code: error.code });
    return [];
  }

  return (data ?? []) as BundleEbookRow[];
}

async function loadEbookOptions(
  supabase: SupabaseClient,
  ebookIds: string[],
): Promise<Map<string, BundleEbookOption>> {
  const options = new Map<string, BundleEbookOption>();

  if (ebookIds.length === 0) {
    return options;
  }

  const { data, error } = await supabase
    .from('ebooks')
    .select(BUNDLE_EBOOK_FIELDS)
    .in('id', ebookIds);

  if (error) {
    logError('Bundle ebook options lookup failed', { code: error.code });
    return options;
  }

  for (const row of (data ?? []) as BundleEbookOption[]) {
    options.set(row.id, row);
  }

  return options;
}

function toAdminBundle(
  bundle: Bundle,
  rows: BundleEbookRow[],
  options: Map<string, BundleEbookOption>,
): AdminBundle {
  const ordered = rows
    .filter((row) => row.bundle_id === bundle.id)
    .sort((a, b) => a.sort_order - b.sort_order);
  const ebooks = ordered
    .map((row) => options.get(row.ebook_id))
    .filter((option): option is BundleEbookOption => Boolean(option));

  return {
    ...bundle,
    ebookIds: ordered.map((row) => row.ebook_id),
    ebooks,
    savings: computeBundleSavings(bundle, ebooks),
  };
}

export type AdminBundleListResult =
  | { status: 'ok'; bundles: AdminBundle[] }
  | { status: 'error' };

export async function listAdminBundles(
  supabase: SupabaseClient,
): Promise<AdminBundleListResult> {
  const { data, error } = await supabase
    .from('bundles')
    .select(BUNDLE_FIELDS)
    .order('created_at', { ascending: false });

  if (error) {
    logError('Bundle list failed', { code: error.code });
    return { status: 'error' };
  }

  const bundles = (data ?? []) as Bundle[];
  const rows = await loadBundleEbookRows(
    supabase,
    bundles.map((bundle) => bundle.id),
  );
  const options = await loadEbookOptions(
    supabase,
    [...new Set(rows.map((row) => row.ebook_id))],
  );

  return {
    status: 'ok',
    bundles: bundles.map((bundle) => toAdminBundle(bundle, rows, options)),
  };
}

export async function getAdminBundleById(
  supabase: SupabaseClient,
  bundleId: string,
): Promise<AdminBundle | null> {
  const { data, error } = await supabase
    .from('bundles')
    .select(BUNDLE_FIELDS)
    .eq('id', bundleId)
    .maybeSingle();

  if (error) {
    logError('Bundle lookup failed', { code: error.code });
    return null;
  }

  if (!data) {
    return null;
  }

  const bundle = data as Bundle;
  const rows = await loadBundleEbookRows(supabase, [bundle.id]);
  const options = await loadEbookOptions(
    supabase,
    rows.map((row) => row.ebook_id),
  );

  return toAdminBundle(bundle, rows, options);
}

export type BundleSaveResult =
  | { status: 'ok'; bundle: Bundle }
  | { status: 'duplicate-slug' }
  | { status: 'invalid'; message: string }
  | { status: 'not-found' }
  | { status: 'error' };

/**
 * Creates or updates a bundle and replaces its ebook selection.
 * Server-side rules: at least two distinct ebooks, the bundle price
 * strictly below the sum of the parts (per currency where set), and
 * a published bundle may only contain published ebooks.
 */
export async function saveBundle(
  supabase: SupabaseClient,
  input: BundleInput,
  bundleId?: string,
): Promise<BundleSaveResult> {
  const ebookIds = [...new Set(input.ebookIds)];

  if (ebookIds.length < 2) {
    return {
      status: 'invalid',
      message: 'Choose at least two different ebooks for the bundle.',
    };
  }

  const options = await loadEbookOptions(supabase, ebookIds);
  const parts = ebookIds
    .map((id) => options.get(id))
    .filter((option): option is BundleEbookOption => Boolean(option));

  if (parts.length !== ebookIds.length) {
    return {
      status: 'invalid',
      message: 'One of the selected ebooks no longer exists. Refresh and try again.',
    };
  }

  const issues = validateBundlePricing(
    { price_pkr: input.price_pkr, price_usd_cents: input.price_usd },
    parts,
  );

  if (issues.length > 0) {
    return { status: 'invalid', message: bundlePricingIssueMessage(issues[0]) };
  }

  if (
    input.status === 'published' &&
    parts.some((part) => part.status !== 'published')
  ) {
    return {
      status: 'invalid',
      message:
        'A published bundle can only include published ebooks. Publish the ebooks first, or save the bundle as a draft.',
    };
  }

  const values = {
    name: input.name,
    slug: input.slug,
    description: input.description,
    price_pkr: input.price_pkr,
    price_usd_cents: input.price_usd,
    cover_path: input.cover_path,
    status: input.status,
    updated_at: new Date().toISOString(),
  };

  let bundle: Bundle;

  if (bundleId) {
    const { data, error } = await supabase
      .from('bundles')
      .update(values)
      .eq('id', bundleId)
      .select(BUNDLE_FIELDS)
      .maybeSingle();

    if (error) {
      if (error.code === '23505') {
        return { status: 'duplicate-slug' };
      }
      logError('Bundle update failed', { code: error.code });
      return { status: 'error' };
    }

    if (!data) {
      return { status: 'not-found' };
    }

    bundle = data as Bundle;
  } else {
    const { data, error } = await supabase
      .from('bundles')
      .insert(values)
      .select(BUNDLE_FIELDS)
      .single();

    if (error) {
      if (error.code === '23505') {
        return { status: 'duplicate-slug' };
      }
      logError('Bundle create failed', { code: error.code });
      return { status: 'error' };
    }

    bundle = data as Bundle;
  }

  // Replace the selection. If this fails on an update, the previous
  // selection is already deleted only after the new rows insert, so
  // insert first with a cleanup of rows no longer selected.
  const { data: existingRows, error: existingError } = await supabase
    .from('bundle_ebooks')
    .select('ebook_id')
    .eq('bundle_id', bundle.id);

  if (existingError) {
    logError('Bundle ebooks replace lookup failed', {
      code: existingError.code,
    });
    return { status: 'error' };
  }

  const existingIds = new Set(
    ((existingRows ?? []) as { ebook_id: string }[]).map((row) => row.ebook_id),
  );
  const toAdd = ebookIds.filter((id) => !existingIds.has(id));
  const toRemove = [...existingIds].filter((id) => !ebookIds.includes(id));

  if (toAdd.length > 0) {
    const { error: insertError } = await supabase.from('bundle_ebooks').insert(
      toAdd.map((ebookId) => ({
        bundle_id: bundle.id,
        ebook_id: ebookId,
        sort_order: ebookIds.indexOf(ebookId),
      })),
    );

    if (insertError) {
      logError('Bundle ebooks insert failed', { code: insertError.code });
      return { status: 'error' };
    }
  }

  if (toRemove.length > 0) {
    const { error: deleteError } = await supabase
      .from('bundle_ebooks')
      .delete()
      .eq('bundle_id', bundle.id)
      .in('ebook_id', toRemove);

    if (deleteError) {
      logError('Bundle ebooks delete failed', { code: deleteError.code });
      return { status: 'error' };
    }
  }

  // Keep display order in sync with the submitted selection order.
  for (const [index, ebookId] of ebookIds.entries()) {
    if (toAdd.includes(ebookId)) {
      continue;
    }
    await supabase
      .from('bundle_ebooks')
      .update({ sort_order: index })
      .eq('bundle_id', bundle.id)
      .eq('ebook_id', ebookId);
  }

  return { status: 'ok', bundle };
}

export type BundleDeleteResult =
  | { status: 'ok' }
  | { status: 'in-use' }
  | { status: 'error' };

export async function deleteBundle(
  supabase: SupabaseClient,
  bundleId: string,
): Promise<BundleDeleteResult> {
  const { error } = await supabase.from('bundles').delete().eq('id', bundleId);

  if (error) {
    // orders.bundle_id is ON DELETE RESTRICT: a bundle with orders
    // cannot be deleted (archive it instead).
    if (error.code === '23503') {
      return { status: 'in-use' };
    }
    logError('Bundle delete failed', { code: error.code });
    return { status: 'error' };
  }

  return { status: 'ok' };
}
