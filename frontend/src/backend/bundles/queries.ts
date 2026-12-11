import 'server-only';

import { cache } from 'react';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import type { PublishedBundle, PublishedBundleItem } from '@/types/domain';

const PUBLISHED_BUNDLE_FIELDS =
  'id,name,slug,description,price_pkr,price_usd_cents,cover_path,created_at,updated_at';

const PUBLISHED_BUNDLE_ITEM_FIELDS =
  'bundle_id,sort_order,ebook_id,title,slug,description,price_pkr,price_usd_cents,cover_path,release_at,preorder_price_pkr,preorder_price_usd_cents,sample_enabled,sample_page_count,sample_available';

export type PublishedBundleWithItems = PublishedBundle & {
  items: PublishedBundleItem[];
};

async function loadItems(
  bundleIds: string[],
): Promise<Map<string, PublishedBundleItem[]>> {
  const byBundle = new Map<string, PublishedBundleItem[]>();

  if (bundleIds.length === 0) {
    return byBundle;
  }

  const supabase = await createSupabaseServerClient();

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
 * Published bundles with their published ebooks, newest first. A
 * bundle whose ebooks are no longer all published shows only the
 * published ones here; checkout re-checks every item server-side.
 */
export async function getPublishedBundles(): Promise<
  PublishedBundleWithItems[]
> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return [];
  }

  const { data, error } = await supabase
    .from('published_bundles')
    .select(PUBLISHED_BUNDLE_FIELDS)
    .order('created_at', { ascending: false });

  if (error) {
    logError('Published bundle query failed', { code: error.code });
    return [];
  }

  const bundles = (data ?? []) as PublishedBundle[];
  const items = await loadItems(bundles.map((bundle) => bundle.id));

  return bundles
    .map((bundle) => ({ ...bundle, items: items.get(bundle.id) ?? [] }))
    .filter((bundle) => bundle.items.length >= 2);
}

export const getPublishedBundleBySlug = cache(
  async (slug: string): Promise<PublishedBundleWithItems | null> => {
    const supabase = await createSupabaseServerClient();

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
    const items = await loadItems([bundle.id]);

    return { ...bundle, items: items.get(bundle.id) ?? [] };
  },
);

export const getPublishedBundleById = cache(
  async (bundleId: string): Promise<PublishedBundleWithItems | null> => {
    const supabase = await createSupabaseServerClient();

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
    const items = await loadItems([bundle.id]);

    return { ...bundle, items: items.get(bundle.id) ?? [] };
  },
);
