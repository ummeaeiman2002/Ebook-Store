import 'server-only';

import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import type { Buyer } from '@/types/domain';
import { ADMIN_BUYERS_PAGE_SIZE } from './constants';

const pageSchema = z.coerce.number().int().min(1).max(100_000);

function parsePage(value: string | number | undefined): number {
  const parsed = pageSchema.safeParse(value ?? 1);
  return parsed.success ? parsed.data : 1;
}

export type AdminBuyerListItem = Buyer & {
  orderCount: number;
};

export type AdminBuyersResult =
  | {
      status: 'ok';
      buyers: AdminBuyerListItem[];
      total: number;
      page: number;
      totalPages: number;
    }
  | { status: 'unconfigured' }
  | { status: 'error' };

export async function getAdminBuyers({
  page: pageInput,
  q,
}: {
  page?: string | number;
  q?: string;
}): Promise<AdminBuyersResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: 'unconfigured' };
  }

  const search = q?.trim().slice(0, 254);

  let countQuery = supabase
    .from('buyers')
    .select('id', { count: 'exact', head: true });

  if (search) {
    countQuery = countQuery.ilike('email', `%${search}%`);
  }

  const { count, error: countError } = await countQuery;

  if (countError) {
    logError('Admin buyer count failed', { code: countError.code });
    return { status: 'error' };
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_BUYERS_PAGE_SIZE));
  const page = Math.min(parsePage(pageInput), totalPages);
  const from = (page - 1) * ADMIN_BUYERS_PAGE_SIZE;

  let dataQuery = supabase
    .from('buyers')
    .select('id,name,email,mobile,created_at,updated_at')
    .order('created_at', { ascending: false })
    .range(from, from + ADMIN_BUYERS_PAGE_SIZE - 1);

  if (search) {
    dataQuery = dataQuery.ilike('email', `%${search}%`);
  }

  const { data, error } = await dataQuery;

  if (error) {
    logError('Admin buyer query failed', { code: error.code });
    return { status: 'error' };
  }

  const buyers = (data ?? []) as Buyer[];
  const ids = buyers.map((buyer) => buyer.id);
  const orderCounts = new Map<string, number>();

  if (ids.length > 0) {
    const { data: orderRows, error: orderError } = await supabase
      .from('orders')
      .select('buyer_id')
      .in('buyer_id', ids);

    if (orderError) {
      logError('Admin buyer order count failed', {
        code: orderError.code,
      });
    } else {
      for (const row of (orderRows ?? []) as { buyer_id: string }[]) {
        orderCounts.set(row.buyer_id, (orderCounts.get(row.buyer_id) ?? 0) + 1);
      }
    }
  }

  return {
    status: 'ok',
    buyers: buyers.map((buyer) => ({
      ...buyer,
      orderCount: orderCounts.get(buyer.id) ?? 0,
    })),
    total,
    page,
    totalPages,
  };
}
