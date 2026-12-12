import 'server-only';

import { cache } from 'react';

import { logError } from '@/backend/lib/logger';
import { createClient } from '@supabase/supabase-js';

import { getSupabasePublicConfig } from '@/lib/env';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import type { PublishedBundle, PublishedBundleItem } from '@/types/domain';

/**
 * Plain anon client (no cookies): the published_* views are the
 * public catalog projection granted to anon, and cookie-free reads
 * let the sitemap be cached instead of regenerated per crawl.
 */
function createPublicClient() {
  const config = getSupabasePublicConfig();

  if (!config) {
    return null;
  }

  return createClient(config.url, config.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

const PUBLISHED_BUNDLE_FIELDS =
  'id,name,slug,description,price_pkr,price_usd_cents,cover_path,created_at,updated_at';

const PUBLISHED_BUNDLE_ITEM_FIELDS =
  'bundle_id,sort_order,ebook_id,title,slug,description,price_pkr,price_usd_cents,cover_path,release_at,preorder_price_pkr,preorder_price_usd_cents,sample_enabled,sample_page_count,sample_available';

export type PublishedBundleWithItems = PublishedBundle & {
  items: PublishedBundleItem[];
  /**
   * False when at least one ebook in the bundle is no longer
   * published (archived/draft/deleted). The public items view only
   * returns published ebooks, so an incomplete bundle would look
   * smaller than it is; order creation rejects it outright, and the
   * storefront hides it / shows it as unavailable to match.
   */
  isComplete: boolean;
};

/** Catalog cap: bundles render above the ebook grid on page 1. */
export const CATALOG_BUNDLE_LIMIT = 24;

async function loadItems(
  bundleIds: string[],
): Promise<Map<string, PublishedBundleItem[]>> {
  const byBundle = new Map<string, PublishedBundleItem[]>();

  if (bundleIds.length === 0) {
    return byBundle;
  }

  const supabase = createPublicClient();

  if (!supabase) {
    return byBundle;
  }

  const { data, error } = await supabase
    .from('published_bundle_items')
    .select(PUBLISHED_BUNDLE_ITEM_FIELDS)
    .in('bundle_id', bundleIds)
    .order('sort_order', { ascending: true });

  if (error) {
    logError('Published bundle items query failed', { code: error.code });
    return byBundle;
  }

  for (const row of (data ?? []) as PublishedBundleItem[]) {
    const list = byBundle.get(row.bundle_id) ?? [];
    list.push(row);
    byBundle.set(row.bundle_id, list);
  }

  return byBundle;
}

/**
 * Total bundle_ebooks rows per bundle (published or not), via the
 * service role: the public views cannot reveal that an item was
 * archived. Only counts leave this function, never item data.
 * Returns null when the count cannot be checked (no service-role
 * config or a query error); callers then keep the old behaviour and
 * let order creation make the final call.
 */
async function loadBundleItemTotals(
  bundleIds: string[],
): Promise<Map<string, number> | null> {
  if (bundleIds.length === 0) {
    return new Map();
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase
    .from('bundle_ebooks')
    .select('bundle_id')
    .in('bundle_id', bundleIds);

  if (error) {
    logError('Bundle item totals query failed', { code: error.code });
    return null;
  }

  const totals = new Map<string, number>();

  for (const row of (data ?? []) as { bundle_id: string }[]) {
    totals.set(row.bundle_id, (totals.get(row.bundle_id) ?? 0) + 1);
  }

  return totals;
}

function withCompleteness(
  bundle: PublishedBundle,
  items: PublishedBundleItem[],
  totals: Map<string, number> | null,
): PublishedBundleWithItems {
  const total = totals?.get(bundle.id);
  return {
    ...bundle,
    items,
    // Unknown total (check unavailable) fails open for display only;
    // createBundleOrder still rejects an incomplete bundle.
    isComplete: total === undefined ? true : total === items.length,
  };
}

/**
 * Published, complete bundles with their published ebooks, newest
 * first. A bundle with an archived/unpublished ebook is hidden here
 * because order creation would reject it; the detail/checkout pages
 * show an unavailable state for direct links instead.
 */
export async function getPublishedBundles(
  limit: number = CATALOG_BUNDLE_LIMIT,
): Promise<PublishedBundleWithItems[]> {
  const supabase = createPublicClient();

  if (!supabase) {
    return [];
  }

  const { data, error } = await supabase
    .from('published_bundles')
    .select(PUBLISHED_BUNDLE_FIELDS)
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.floor(limit)));

  if (error) {
    logError('Published bundle query failed', { code: error.code });
    return [];
  }

  const bundles = (data ?? []) as PublishedBundle[];
  const bundleIds = bundles.map((bundle) => bundle.id);
  const [items, totals] = await Promise.all([
    loadItems(bundleIds),
    loadBundleItemTotals(bundleIds),
  ]);

  return bundles
    .map((bundle) =>
      withCompleteness(bundle, items.get(bundle.id) ?? [], totals),
    )
    .filter((bundle) => bundle.isComplete && bundle.items.length >= 2);
}

export const getPublishedBundleBySlug = cache(
  async (slug: string): Promise<PublishedBundleWithItems | null> => {
    const supabase = createPublicClient();

    if (!supabase) {
      return null;
    }

    const { data, error } = await supabase
      .from('published_bundles')
      .select(PUBLISHED_BUNDLE_FIELDS)
      .eq('slug', slug)
      .maybeSingle();

    if (error) {
      logError('Published bundle detail query failed', { code: error.code });
      return null;
    }

    if (!data) {
      return null;
    }

    const bundle = data as PublishedBundle;
    const [items, totals] = await Promise.all([
      loadItems([bundle.id]),
      loadBundleItemTotals([bundle.id]),
    ]);

    return withCompleteness(bundle, items.get(bundle.id) ?? [], totals);
  },
);

export const getPublishedBundleById = cache(
  async (bundleId: string): Promise<PublishedBundleWithItems | null> => {
    const supabase = createPublicClient();

    if (!supabase) {
      return null;
    }

    const { data, error } = await supabase
      .from('published_bundles')
      .select(PUBLISHED_BUNDLE_FIELDS)
      .eq('id', bundleId)
      .maybeSingle();

    if (error) {
      logError('Published bundle checkout query failed', { code: error.code });
      return null;
    }

    if (!data) {
      return null;
    }

    const bundle = data as PublishedBundle;
    const [items, totals] = await Promise.all([
      loadItems([bundle.id]),
      loadBundleItemTotals([bundle.id]),
    ]);

    return withCompleteness(bundle, items.get(bundle.id) ?? [], totals);
  },
);
