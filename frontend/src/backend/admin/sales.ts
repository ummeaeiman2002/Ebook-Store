import 'server-only';

import { logError, logWarn } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';

export type SalesPeriod = {
  orders: number;
  /** Revenue in whole rupees (PKR orders only). */
  pkr: number;
  /** Revenue in cents (USD orders only). Never mixed with PKR. */
  usdCents: number;
};

export type SalesOrderRow = {
  id: string;
  order_number: string;
  status: string;
  currency: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  /** Cumulative Polar refunds (USD cents); partial refunds stay paid. */
  refunded_usd_cents?: number | null;
  paid_at: string | null;
  refunded_at: string | null;
  is_preorder: boolean;
  release_at_snapshot: string | null;
  ebook_id: string | null;
  bundle_id: string | null;
  ebook_title: string | null;
  ebook_release_at: string | null;
  bundle_name: string | null;
};

export type SalesItemRow = {
  order_id: string;
  ebook_id: string;
  ebook_title: string | null;
  is_preorder: boolean;
  release_at_snapshot: string | null;
  ebook_release_at: string | null;
};

export type RecentPaidOrder = {
  id: string;
  orderNumber: string;
  productName: string;
  currency: string;
  amountPkr: number | null;
  amountUsdCents: number | null;
  paidAt: string;
};

export type UpcomingRelease = {
  title: string;
  releaseAt: string;
  preorderCount: number;
};

export type SalesSummary = {
  today: SalesPeriod;
  last7Days: SalesPeriod;
  thisMonth: SalesPeriod;
  allTime: SalesPeriod;
  refundsThisMonth: SalesPeriod;
  pendingApprovals: number;
  preorderOrders: number;
  upcomingReleases: UpcomingRelease[];
  topEbooks: Array<{ ebookId: string; title: string; orders: number }>;
  recentPaid: RecentPaidOrder[];
};

const DAY_MS = 24 * 60 * 60 * 1000;
// Pakistan stays on UTC+5 all year (no daylight saving), so PKT day
// boundaries are a fixed offset from UTC.
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export type SalesBoundaries = {
  todayStart: number;
  last7DaysStart: number;
  monthStart: number;
};

/** Start-of-day / start-of-month instants in Asia/Karachi. */
export function salesBoundaries(now: Date): SalesBoundaries {
  const pkt = new Date(now.getTime() + PKT_OFFSET_MS);
  const todayStart =
    Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), pkt.getUTCDate()) -
    PKT_OFFSET_MS;
  const monthStart =
    Date.UTC(pkt.getUTCFullYear(), pkt.getUTCMonth(), 1) - PKT_OFFSET_MS;

  return {
    todayStart,
    last7DaysStart: todayStart - 6 * DAY_MS,
    monthStart,
  };
}

function emptyPeriod(): SalesPeriod {
  return { orders: 0, pkr: 0, usdCents: 0 };
}

function addToPeriod(period: SalesPeriod, row: SalesOrderRow): void {
  period.orders += 1;

  if (row.currency === 'USD') {
    // Net of cumulative partial refunds; a fully refunded order is
    // not counted here at all (it lands in the refunds card).
    period.usdCents += Math.max(
      0,
      (row.amount_usd_cents ?? 0) - (row.refunded_usd_cents ?? 0),
    );
  } else if (row.currency === 'PKR') {
    period.pkr += row.amount_pkr ?? 0;
  }
}

function addRefundToPeriod(period: SalesPeriod, row: SalesOrderRow): void {
  period.orders += 1;

  if (row.currency === 'USD') {
    // The actual refunded total (may include Polar's tax portion);
    // fall back to the order amount for refunds recorded before
    // cumulative tracking existed.
    period.usdCents +=
      row.refunded_usd_cents && row.refunded_usd_cents > 0
        ? row.refunded_usd_cents
        : (row.amount_usd_cents ?? 0);
  } else if (row.currency === 'PKR') {
    period.pkr += row.amount_pkr ?? 0;
  }
}

/**
 * Pure aggregation over paid/refunded order rows. Revenue counts
 * status 'paid' only, so a refunded order drops out of every sales
 * period and shows up in the refunds card instead. PKR and USD are
 * always kept apart; they are never added into one number.
 */
export function computeSalesSummary(
  orders: SalesOrderRow[],
  items: SalesItemRow[],
  pendingApprovals: number,
  now: Date,
): SalesSummary {
  const bounds = salesBoundaries(now);
  const today = emptyPeriod();
  const last7Days = emptyPeriod();
  const thisMonth = emptyPeriod();
  const allTime = emptyPeriod();
  const refundsThisMonth = emptyPeriod();
  const paidOrders: SalesOrderRow[] = [];
  let preorderOrders = 0;

  for (const row of orders) {
    if (row.status === 'refunded') {
      const refundedAt = row.refunded_at ? Date.parse(row.refunded_at) : NaN;

      if (!Number.isNaN(refundedAt) && refundedAt >= bounds.monthStart) {
        addRefundToPeriod(refundsThisMonth, row);
      }

      continue;
    }

    if (row.status !== 'paid' || !row.paid_at) {
      continue;
    }

    const paidAt = Date.parse(row.paid_at);

    if (Number.isNaN(paidAt)) {
      continue;
    }

    paidOrders.push(row);
    addToPeriod(allTime, row);

    if (paidAt >= bounds.todayStart) {
      addToPeriod(today, row);
    }

    if (paidAt >= bounds.last7DaysStart) {
      addToPeriod(last7Days, row);
    }

    if (paidAt >= bounds.monthStart) {
      addToPeriod(thisMonth, row);
    }

    if (row.is_preorder) {
      preorderOrders += 1;
    }
  }

  const paidOrderIds = new Set(paidOrders.map((row) => row.id));
  const paidItems = items.filter((item) => paidOrderIds.has(item.order_id));

  // Top ebooks: single-ebook orders count once, bundle items count
  // toward each included ebook.
  const ebookCounts = new Map<string, { title: string; orders: number }>();

  const countEbook = (ebookId: string, title: string | null) => {
    const entry = ebookCounts.get(ebookId) ?? {
      title: title ?? 'Unknown ebook',
      orders: 0,
    };
    entry.orders += 1;
    ebookCounts.set(ebookId, entry);
  };

  for (const row of paidOrders) {
    if (row.ebook_id) {
      countEbook(row.ebook_id, row.ebook_title);
    }
  }

  for (const item of paidItems) {
    countEbook(item.ebook_id, item.ebook_title);

    if (item.is_preorder) {
      preorderOrders += 1;
    }
  }

  const topEbooks = [...ebookCounts.entries()]
    .map(([ebookId, entry]) => ({ ebookId, ...entry }))
    .sort((a, b) => b.orders - a.orders || a.title.localeCompare(b.title))
    .slice(0, 5);

  // Upcoming pre-order releases still in the future, grouped by
  // ebook title + release moment, soonest first.
  const releaseMap = new Map<string, UpcomingRelease>();
  const nowMs = now.getTime();

  const noteRelease = (
    title: string | null,
    releaseAt: string | null,
    isPreorder: boolean,
  ) => {
    if (!isPreorder || !releaseAt) {
      return;
    }

    const releaseMs = Date.parse(releaseAt);

    if (Number.isNaN(releaseMs) || releaseMs <= nowMs) {
      return;
    }

    const key = `${title ?? 'Unknown ebook'}|${releaseAt}`;
    const entry = releaseMap.get(key) ?? {
      title: title ?? 'Unknown ebook',
      releaseAt,
      preorderCount: 0,
    };
    entry.preorderCount += 1;
    releaseMap.set(key, entry);
  };

  for (const row of paidOrders) {
    noteRelease(
      row.ebook_title,
      row.ebook_release_at ?? row.release_at_snapshot,
      row.is_preorder,
    );
  }

  for (const item of paidItems) {
    noteRelease(
      item.ebook_title,
      item.ebook_release_at ?? item.release_at_snapshot,
      item.is_preorder,
    );
  }

  const upcomingReleases = [...releaseMap.values()]
    .sort((a, b) => Date.parse(a.releaseAt) - Date.parse(b.releaseAt))
    .slice(0, 5);

  const recentPaid = [...paidOrders]
    .sort((a, b) => Date.parse(b.paid_at as string) - Date.parse(a.paid_at as string))
    .slice(0, 5)
    .map((row) => ({
      id: row.id,
      orderNumber: row.order_number,
      productName: row.bundle_name ?? row.ebook_title ?? 'Unknown ebook',
      currency: row.currency,
      amountPkr: row.amount_pkr,
      amountUsdCents: row.amount_usd_cents,
      paidAt: row.paid_at as string,
    }));

  return {
    today,
    last7Days,
    thisMonth,
    allTime,
    refundsThisMonth,
    pendingApprovals,
    preorderOrders,
    upcomingReleases,
    topEbooks,
    recentPaid,
  };
}

type OrderQueryRow = Omit<
  SalesOrderRow,
  'ebook_title' | 'ebook_release_at' | 'bundle_name'
> & {
  ebook: { title: string; release_at: string | null } | null;
  bundle: { name: string } | null;
};

type ItemQueryRow = Omit<SalesItemRow, 'ebook_title' | 'ebook_release_at'> & {
  ebook: { title: string; release_at: string | null } | null;
};

/**
 * Loads the sales summary for the admin dashboard. The store is
 * single-author scale, so paid/refunded orders are aggregated
 * server-side in memory; the row cap is far above expected volume
 * and keeps the query bounded.
 */
export async function getSalesSummary(): Promise<SalesSummary | null> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return null;
  }

  const [ordersResult, itemsResult, pendingResult] = await Promise.all([
    supabase
      .from('orders')
      .select(
        'id,order_number,status,currency,amount_pkr,amount_usd_cents,refunded_usd_cents,paid_at,refunded_at,is_preorder,release_at_snapshot,ebook_id,bundle_id,ebook:ebooks(title,release_at),bundle:bundles(name)',
      )
      .in('status', ['paid', 'refunded'])
      .order('paid_at', { ascending: false })
      .limit(5000),
    supabase
      .from('order_items')
      .select(
        'order_id,ebook_id,is_preorder,release_at_snapshot,ebook:ebooks(title,release_at)',
      )
      .limit(10000),
    supabase
      .from('manual_payment_submissions')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending_review'),
  ]);

  if (ordersResult.error || itemsResult.error || pendingResult.error) {
    logError('Sales summary query failed', {
      orders: ordersResult.error?.code,
      items: itemsResult.error?.code,
      pending: pendingResult.error?.code,
    });
    return null;
  }

  if ((ordersResult.data ?? []).length >= 5000) {
    logWarn('Sales summary hit the 5000-order cap; totals may be incomplete');
  }

  if ((itemsResult.data ?? []).length >= 10000) {
    logWarn('Sales summary hit the 10000-item cap; totals may be incomplete');
  }

  const orders: SalesOrderRow[] = (
    (ordersResult.data ?? []) as unknown as OrderQueryRow[]
  ).map((row) => ({
    ...row,
    ebook_title: row.ebook?.title ?? null,
    ebook_release_at: row.ebook?.release_at ?? null,
    bundle_name: row.bundle?.name ?? null,
  }));

  const items: SalesItemRow[] = (
    (itemsResult.data ?? []) as unknown as ItemQueryRow[]
  ).map((row) => ({
    ...row,
    ebook_title: row.ebook?.title ?? null,
    ebook_release_at: row.ebook?.release_at ?? null,
  }));

  return computeSalesSummary(
    orders,
    items,
    pendingResult.count ?? 0,
    new Date(),
  );
}
