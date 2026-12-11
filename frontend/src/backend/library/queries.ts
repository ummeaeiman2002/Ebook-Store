import 'server-only';

import { parseStoreCurrency } from '@/backend/currency/resolver';
import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import type { OrderStatus, StoreCurrency } from '@/types/domain';

export type LibraryItemState =
  | 'refunded'
  | 'pending-payment'
  | 'prebooked'
  | 'ready'
  | 'issued';

export type LibraryItem = {
  ebookId: string;
  title: string;
  slug: string;
  coverPath: string | null;
  releaseAt: string | null;
  state: LibraryItemState;
  acknowledgedAt: string | null;
};

export type LibraryOrder = {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  currency: StoreCurrency;
  /** Order total in the stored unit (PKR rupees / USD cents). */
  total: number;
  bundleName: string | null;
  items: LibraryItem[];
};

export type LibraryOrdersResult =
  | { status: 'ok'; buyerName: string | null; orders: LibraryOrder[] }
  | { status: 'unconfigured' }
  | { status: 'error' };

/**
 * Per-item library state. Refunded and unpaid orders never offer
 * downloads; a paid item is pre-booked until its ebook's current
 * release moment, then ready to unlock until its first link is
 * issued, after which the library offers a fresh link instead.
 */
export function deriveLibraryItemState(input: {
  orderStatus: OrderStatus;
  releaseAt: string | null;
  downloadIssuedAt: string | null;
  now?: number;
}): LibraryItemState {
  if (input.orderStatus === 'refunded') {
    return 'refunded';
  }

  if (input.orderStatus !== 'paid') {
    return 'pending-payment';
  }

  if (input.releaseAt) {
    const release = new Date(input.releaseAt).getTime();
    if (Number.isFinite(release) && release > (input.now ?? Date.now())) {
      return 'prebooked';
    }
  }

  return input.downloadIssuedAt ? 'issued' : 'ready';
}

type EbookJoin = {
  id: string;
  title: string;
  slug: string;
  cover_path: string | null;
  release_at: string | null;
} | null;

type OrderRow = {
  id: string;
  order_number: string;
  status: OrderStatus;
  currency: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  created_at: string;
  ebook_id: string | null;
  bundle_id: string | null;
  ebook: EbookJoin;
  bundle: { name: string } | null;
};

/**
 * All library-visible orders for the buyer matched by session email.
 * Reads run through the service role with the email match as the
 * ownership boundary; buyer data is never exposed through anon RLS.
 */
export async function getLibraryOrders(
  sessionEmail: string,
): Promise<LibraryOrdersResult> {
  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'unconfigured' };
  }

  const email = sessionEmail.trim().toLowerCase();

  // Buyer emails are stored lowercased at checkout (orders service),
  // so an exact match on the lowercased session email is the match.
  const { data: buyer, error: buyerError } = await supabase
    .from('buyers')
    .select('id,name')
    .eq('email', email)
    .maybeSingle();

  if (buyerError) {
    logError('Library: buyer lookup failed', { code: buyerError.code });
    return { status: 'error' };
  }

  if (!buyer) {
    return { status: 'ok', buyerName: null, orders: [] };
  }

  const { data: orderRows, error: ordersError } = await supabase
    .from('orders')
    .select(
      'id,order_number,status,currency,amount_pkr,amount_usd_cents,created_at,ebook_id,bundle_id,ebook:ebooks(id,title,slug,cover_path,release_at),bundle:bundles(name)',
    )
    .eq('buyer_id', buyer.id)
    .in('status', ['paid', 'refunded', 'pending_payment'])
    .order('created_at', { ascending: false });

  if (ordersError) {
    logError('Library: orders lookup failed', { code: ordersError.code });
    return { status: 'error' };
  }

  const orders = (orderRows ?? []) as unknown as OrderRow[];

  if (orders.length === 0) {
    return { status: 'ok', buyerName: buyer.name, orders: [] };
  }

  const orderIds = orders.map((order) => order.id);
  const bundleOrderIds = orders
    .filter((order) => order.bundle_id)
    .map((order) => order.id);

  const itemsByOrder = new Map<string, EbookJoin[]>();

  if (bundleOrderIds.length > 0) {
    const { data: itemRows, error: itemsError } = await supabase
      .from('order_items')
      .select('order_id,ebook:ebooks(id,title,slug,cover_path,release_at)')
      .in('order_id', bundleOrderIds);

    if (itemsError) {
      logError('Library: order items lookup failed', {
        code: itemsError.code,
      });
      return { status: 'error' };
    }

    for (const row of (itemRows ?? []) as unknown as {
      order_id: string;
      ebook: EbookJoin;
    }[]) {
      if (!row.ebook) {
        continue;
      }
      const list = itemsByOrder.get(row.order_id) ?? [];
      list.push(row.ebook);
      itemsByOrder.set(row.order_id, list);
    }
  }

  const { data: purchaseRows, error: purchasesError } = await supabase
    .from('purchases')
    .select('order_id,ebook_id,download_issued_at,watermark_acknowledged_at')
    .in('order_id', orderIds);

  if (purchasesError) {
    logError('Library: purchases lookup failed', {
      code: purchasesError.code,
    });
    return { status: 'error' };
  }

  const purchaseByKey = new Map(
    ((purchaseRows ?? []) as {
      order_id: string;
      ebook_id: string;
      download_issued_at: string | null;
      watermark_acknowledged_at: string | null;
    }[]).map((purchase) => [
      `${purchase.order_id}:${purchase.ebook_id}`,
      purchase,
    ]),
  );

  const now = Date.now();

  return {
    status: 'ok',
    buyerName: buyer.name,
    orders: orders.map((order) => {
      const currency = parseStoreCurrency(order.currency) ?? 'PKR';
      const ebooks = order.bundle_id
        ? (itemsByOrder.get(order.id) ?? [])
        : order.ebook
          ? [order.ebook]
          : [];

      return {
        id: order.id,
        orderNumber: order.order_number,
        createdAt: order.created_at,
        status: order.status,
        currency,
        total:
          currency === 'USD'
            ? (order.amount_usd_cents ?? 0)
            : (order.amount_pkr ?? 0),
        bundleName: order.bundle?.name ?? null,
        items: ebooks
          .filter((ebook): ebook is NonNullable<EbookJoin> => Boolean(ebook))
          .map((ebook) => {
            const purchase =
              purchaseByKey.get(`${order.id}:${ebook.id}`) ?? null;

            return {
              ebookId: ebook.id,
              title: ebook.title,
              slug: ebook.slug,
              coverPath: ebook.cover_path,
              releaseAt: ebook.release_at,
              state: deriveLibraryItemState({
                orderStatus: order.status,
                releaseAt: ebook.release_at,
                downloadIssuedAt: purchase?.download_issued_at ?? null,
                now,
              }),
              acknowledgedAt: purchase?.watermark_acknowledged_at ?? null,
            };
          }),
      };
    }),
  };
}
