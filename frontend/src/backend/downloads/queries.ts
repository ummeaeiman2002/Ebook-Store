import 'server-only';

import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import type { OrderStatus, PdfStatus } from '@/types/domain';
import { ADMIN_DOWNLOADS_PAGE_SIZE } from './constants';

const pageSchema = z.coerce.number().int().min(1).max(100_000);

function parsePage(value: string | number | undefined): number {
  const parsed = pageSchema.safeParse(value ?? 1);
  return parsed.success ? parsed.data : 1;
}

export type AdminDownloadLinkSummary = {
  id: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
};

export type AdminDownloadListItem = {
  id: string;
  order_id: string;
  pdf_status: PdfStatus;
  watermark_acknowledged_at: string | null;
  created_at: string;
  order: { order_number: string; status: OrderStatus } | null;
  buyer: { name: string; email: string } | null;
  ebook: { title: string } | null;
  links: AdminDownloadLinkSummary[];
  activeLinkCount: number;
  hasPdf: boolean;
};

export type AdminDownloadsResult =
  | {
      status: 'ok';
      downloads: AdminDownloadListItem[];
      total: number;
      page: number;
      totalPages: number;
    }
  | { status: 'unconfigured' }
  | { status: 'error' };

type PurchaseRow = Omit<
  AdminDownloadListItem,
  'links' | 'activeLinkCount' | 'hasPdf'
> & {
  pdf_path: string | null;
};

export async function getAdminDownloads({
  page: pageInput,
}: {
  page?: string | number;
}): Promise<AdminDownloadsResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: 'unconfigured' };
  }

  const { count, error: countError } = await supabase
    .from('purchases')
    .select('id', { count: 'exact', head: true });

  if (countError) {
    logError('Admin download count failed', { code: countError.code });
    return { status: 'error' };
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_DOWNLOADS_PAGE_SIZE));
  const page = Math.min(parsePage(pageInput), totalPages);
  const from = (page - 1) * ADMIN_DOWNLOADS_PAGE_SIZE;

  const { data, error } = await supabase
    .from('purchases')
    .select(
      'id,order_id,pdf_path,pdf_status,watermark_acknowledged_at,created_at,order:orders(order_number,status),buyer:buyers(name,email),ebook:ebooks(title)',
    )
    .order('created_at', { ascending: false })
    .range(from, from + ADMIN_DOWNLOADS_PAGE_SIZE - 1);

  if (error) {
    logError('Admin download query failed', { code: error.code });
    return { status: 'error' };
  }

  const purchases = (data ?? []) as unknown as PurchaseRow[];
  const ids = purchases.map((purchase) => purchase.id);
  const linksByPurchase = new Map<string, AdminDownloadLinkSummary[]>();

  if (ids.length > 0) {
    const { data: linkRows, error: linkError } = await supabase
      .from('download_links')
      .select('id,purchase_id,expires_at,revoked_at,last_used_at,created_at')
      .in('purchase_id', ids)
      .order('created_at', { ascending: false });

    if (linkError) {
      logError('Admin download link query failed', {
        code: linkError.code,
      });
    } else {
      for (const row of (linkRows ?? []) as (AdminDownloadLinkSummary & {
        purchase_id: string;
      })[]) {
        const existing = linksByPurchase.get(row.purchase_id) ?? [];
        existing.push({
          id: row.id,
          expires_at: row.expires_at,
          revoked_at: row.revoked_at,
          last_used_at: row.last_used_at,
          created_at: row.created_at,
        });
        linksByPurchase.set(row.purchase_id, existing);
      }
    }
  }

  const now = Date.now();

  return {
    status: 'ok',
    downloads: purchases.map((purchase) => {
      const links = linksByPurchase.get(purchase.id) ?? [];
      const activeLinkCount = links.filter(
        (link) =>
          !link.revoked_at &&
          new Date(link.expires_at).getTime() > now,
      ).length;

      return {
        id: purchase.id,
        order_id: purchase.order_id,
        pdf_status: purchase.pdf_status,
        watermark_acknowledged_at: purchase.watermark_acknowledged_at,
        created_at: purchase.created_at,
        order: purchase.order,
        buyer: purchase.buyer,
        ebook: purchase.ebook,
        links,
        activeLinkCount,
        hasPdf: purchase.pdf_status === 'ready' && Boolean(purchase.pdf_path),
      };
    }),
    total,
    page,
    totalPages,
  };
}
