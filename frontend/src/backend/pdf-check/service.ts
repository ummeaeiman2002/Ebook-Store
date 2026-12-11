import 'server-only';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { extractPdfIdentity, type PdfIdentity } from './extract';

export type CheckedOrder = {
  orderId: string;
  orderNumber: string;
  status: string;
  ebookTitle: string;
  buyerEmail: string;
  buyerMobile: string;
  purchaseDate: string;
  downloads: Array<{
    downloadedAt: string | null;
    ip: string | null;
    userAgent: string | null;
  }>;
};

export type CheckPdfResult =
  | {
      status: 'matched';
      identity: PdfIdentity;
      order: CheckedOrder;
      matchedBy: 'order-number' | 'email';
    }
  | { status: 'no-identity'; identity: PdfIdentity }
  | { status: 'no-match'; identity: PdfIdentity }
  | { status: 'invalid-pdf' }
  | { status: 'error' };

const ORDER_SELECT =
  'id,order_number,status,created_at,buyer:buyers(email,mobile),ebook:ebooks(title)';

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  created_at: string;
  buyer: { email: string; mobile: string } | null;
  ebook: { title: string } | null;
};

async function loadDownloads(
  supabase: NonNullable<ReturnType<typeof createSupabaseServiceRoleClient>>,
  orderId: string,
): Promise<CheckedOrder['downloads']> {
  const { data: purchase } = await supabase
    .from('purchases')
    .select('id')
    .eq('order_id', orderId)
    .maybeSingle();

  if (!purchase) {
    return [];
  }

  const { data: links, error } = await supabase
    .from('download_links')
    .select('downloaded_at,downloaded_ip,downloaded_user_agent,last_used_at')
    .eq('purchase_id', purchase.id)
    .not('downloaded_at', 'is', null)
    .order('downloaded_at', { ascending: false });

  if (error) {
    logError('Check PDF: download history lookup failed', { code: error.code });
    return [];
  }

  return (links ?? []).map((link) => ({
    downloadedAt: link.downloaded_at ?? link.last_used_at,
    ip: link.downloaded_ip,
    userAgent: link.downloaded_user_agent,
  }));
}

function toCheckedOrder(
  order: OrderRow,
  downloads: CheckedOrder['downloads'],
): CheckedOrder {
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    status: order.status,
    ebookTitle: order.ebook?.title ?? 'Unknown ebook',
    buyerEmail: order.buyer?.email ?? '',
    buyerMobile: order.buyer?.mobile ?? '',
    purchaseDate: order.created_at,
    downloads,
  };
}

/**
 * Identifies which order a suspect PDF came from. The file is parsed
 * in memory only and never stored. Matching prefers the order number
 * (unique per order); the buyer email is the fallback.
 */
export async function checkPdf(pdfBytes: Uint8Array): Promise<CheckPdfResult> {
  let identity: PdfIdentity;

  try {
    identity = await extractPdfIdentity(pdfBytes);
  } catch {
    return { status: 'invalid-pdf' };
  }

  if (identity.orderNumbers.length === 0 && identity.emails.length === 0) {
    return { status: 'no-identity', identity };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error' };
  }

  for (const orderNumber of identity.orderNumbers) {
    const { data, error } = await supabase
      .from('orders')
      .select(ORDER_SELECT)
      .eq('order_number', orderNumber)
      .maybeSingle();

    if (error) {
      logError('Check PDF: order lookup failed', { code: error.code });
      return { status: 'error' };
    }

    if (data) {
      const order = data as unknown as OrderRow;
      return {
        status: 'matched',
        identity,
        order: toCheckedOrder(order, await loadDownloads(supabase, order.id)),
        matchedBy: 'order-number',
      };
    }
  }

  for (const email of identity.emails) {
    const { data: buyers, error: buyerError } = await supabase
      .from('buyers')
      .select('id')
      .ilike('email', email);

    if (buyerError) {
      logError('Check PDF: buyer lookup failed', { code: buyerError.code });
      return { status: 'error' };
    }

    for (const buyer of buyers ?? []) {
      const { data, error } = await supabase
        .from('orders')
        .select(ORDER_SELECT)
        .eq('buyer_id', buyer.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        logError('Check PDF: order lookup failed', { code: error.code });
        return { status: 'error' };
      }

      if (data) {
        const order = data as unknown as OrderRow;
        return {
          status: 'matched',
          identity,
          order: toCheckedOrder(order, await loadDownloads(supabase, order.id)),
          matchedBy: 'email',
        };
      }
    }
  }

  return { status: 'no-match', identity };
}
