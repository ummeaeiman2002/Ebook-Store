import 'server-only';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';

export type AdminOverview = {
  ebooks: number;
  orders: number;
  buyers: number;
  activeDownloads: number;
};

export async function getAdminOverview(): Promise<AdminOverview | null> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return null;
  }

  const now = new Date().toISOString();

  const [ebooks, orders, buyers, downloads] = await Promise.all([
    supabase.from('ebooks').select('id', { count: 'exact', head: true }),
    supabase.from('orders').select('id', { count: 'exact', head: true }),
    supabase.from('buyers').select('id', { count: 'exact', head: true }),
    supabase
      .from('download_links')
      .select('id', { count: 'exact', head: true })
      .is('revoked_at', null)
      .gt('expires_at', now),
  ]);

  if (ebooks.error || orders.error || buyers.error || downloads.error) {
    logError('Admin overview query failed', {
      ebooks: ebooks.error?.code,
      orders: orders.error?.code,
      buyers: buyers.error?.code,
      downloads: downloads.error?.code,
    });
    return null;
  }

  return {
    ebooks: ebooks.count ?? 0,
    orders: orders.count ?? 0,
    buyers: buyers.count ?? 0,
    activeDownloads: downloads.count ?? 0,
  };
}

/**
 * Paid pre-order counts per ebook, for the admin ebook list. Returns a
 * map of ebook id to paid pre-order count; empty on any failure.
 */
export async function getPreorderCounts(): Promise<Map<string, number>> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return new Map();
  }

  const { data, error } = await supabase
    .from('orders')
    .select('ebook_id')
    .eq('is_preorder', true)
    .eq('status', 'paid');

  if (error) {
    logError('Preorder counts query failed', { code: error.code });
    return new Map();
  }

  const counts = new Map<string, number>();

  for (const row of (data ?? []) as Array<{ ebook_id: string | null }>) {
    if (row.ebook_id) {
      counts.set(row.ebook_id, (counts.get(row.ebook_id) ?? 0) + 1);
    }
  }

  // Bundle orders carry their pre-order state per item, not on the
  // order row, so count paid bundle items too.
  const { data: itemData, error: itemError } = await supabase
    .from('order_items')
    .select('ebook_id,orders!inner(status)')
    .eq('is_preorder', true)
    .eq('orders.status', 'paid');

  if (itemError) {
    logError('Bundle preorder counts query failed', { code: itemError.code });
    return counts;
  }

  for (const row of (itemData ?? []) as Array<{ ebook_id: string }>) {
    counts.set(row.ebook_id, (counts.get(row.ebook_id) ?? 0) + 1);
  }

  return counts;
}
