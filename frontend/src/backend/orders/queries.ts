import 'server-only';

import { cache } from 'react';
import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { parseStoreCurrency } from '@/backend/currency/resolver';
import type {
  AdminAuditLog,
  DownloadLink,
  ManualPaymentStatus,
  ManualPaymentSubmission,
  OrderStatus,
  PdfStatus,
  StoreCurrency,
} from '@/types/domain';
import { ADMIN_ORDERS_PAGE_SIZE } from '@/features/orders/constants';
import { orderStatusSchema } from './validation';

const pageSchema = z.coerce.number().int().min(1).max(100_000);

function parsePage(value: string | number | undefined): number {
  const parsed = pageSchema.safeParse(value ?? 1);
  return parsed.success ? parsed.data : 1;
}

export type PublicOrder = {
  id: string;
  order_number: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  currency: StoreCurrency;
  status: OrderStatus;
  created_at: string;
  /** True when the order was placed during the pre-order window. */
  is_preorder: boolean;
  /** Release date known when the order was placed. */
  release_at_snapshot: string | null;
  /** Discount snapshot applied at checkout, if any. */
  discount_code: string | null;
  discount_percent: number | null;
  amount_before_discount_pkr: number | null;
  amount_before_discount_usd_cents: number | null;
  discount_amount_pkr: number | null;
  discount_amount_usd_cents: number | null;
  /** Latest preset admin message for the buyer, if any. */
  admin_message: string | null;
  admin_message_at: string | null;
  /** Cancelled order whose money the owner still has to return. */
  refund_pending: boolean;
};

export type PublicOrderEbook = {
  id: string;
  title: string;
  slug: string;
  /** The ebook's current release moment (orders follow this date). */
  release_at: string | null;
};

export type PublicOrderBundle = {
  id: string;
  name: string;
  slug: string;
};

export type PublicOrderBuyer = {
  name: string;
  email: string;
  mobile: string;
};

export type OrderDelivery = {
  purchaseId: string | null;
  pdfStatus: PdfStatus | null;
  acknowledgedAt: string | null;
  hasDownloadLink: boolean;
  hasActiveDownloadLink: boolean;
};

export type PublicManualPayment = {
  status: ManualPaymentStatus;
  reference: string;
  submittedAt: string;
  rejectionReason: string | null;
};

export type OrderLookupResult =
  | {
      status: 'ok';
      order: PublicOrder;
      /** Null for bundle orders. */
      ebook: PublicOrderEbook | null;
      /** Set for bundle orders; null for single-ebook orders. */
      bundle: PublicOrderBundle | null;
      buyer: PublicOrderBuyer;
      delivery: OrderDelivery;
      manualPayment: PublicManualPayment | null;
    }
  | { status: 'not-found' }
  | { status: 'unconfigured' }
  | { status: 'error' };

type PublicOrderRow = {
  order_id: string;
  order_number: string;
  order_status: OrderStatus;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  currency: string;
  order_created_at: string;
  ebook_id: string | null;
  ebook_title: string | null;
  ebook_slug: string | null;
  buyer_name: string;
  buyer_email: string;
  buyer_mobile: string;
  purchase_id: string | null;
  pdf_status: PdfStatus | null;
  watermark_acknowledged_at: string | null;
  has_download_link: boolean;
  has_active_download_link: boolean;
  manual_payment_status: string | null;
  manual_payment_reference: string | null;
  manual_payment_submitted_at: string | null;
  manual_payment_rejection_reason: string | null;
  order_is_preorder: boolean | null;
  order_release_at_snapshot: string | null;
  ebook_release_at: string | null;
  order_discount_code: string | null;
  order_discount_percent: number | null;
  order_amount_before_discount_pkr: number | null;
  order_amount_before_discount_usd_cents: number | null;
  order_discount_amount_pkr: number | null;
  order_discount_amount_usd_cents: number | null;
  bundle_id: string | null;
  bundle_name: string | null;
  bundle_slug: string | null;
  order_admin_message: string | null;
  order_admin_message_at: string | null;
  order_refund_pending: boolean | null;
};

function parseManualPaymentStatus(
  value: string | null,
): ManualPaymentStatus | null {
  return value === 'pending_review' ||
    value === 'approved' ||
    value === 'rejected'
    ? value
    : null;
}

export const getOrderByNumber = cache(
  async (orderNumber: string): Promise<OrderLookupResult> => {
    const normalized = orderNumber.trim().toUpperCase();

    if (!normalized) {
      return { status: 'not-found' };
    }

    // get_public_order is service-role only (migration 0012) so direct
    // PostgREST calls with the anon key cannot bypass the order-page
    // rate limiter. The service-role client runs server-side only.
    const supabase = createSupabaseServiceRoleClient();

    if (!supabase) {
      return { status: 'unconfigured' };
    }

    const { data, error } = await supabase.rpc('get_public_order', {
      p_order_number: normalized,
    });

    if (error) {
      logError('Public order lookup failed', { code: error.code });
      return { status: 'error' };
    }

    const row = ((data ?? []) as PublicOrderRow[])[0];

    if (!row) {
      return { status: 'not-found' };
    }

    if (!row.ebook_id && !row.bundle_id) {
      logError('Public order lookup returned an order with no product', {
        orderNumber: normalized,
      });
      return { status: 'error' };
    }

    const currency = parseStoreCurrency(row.currency);

    if (!currency) {
      logError('Public order lookup returned an unknown currency', {
        orderNumber: normalized,
      });
      return { status: 'error' };
    }

    return {
      status: 'ok',
      order: {
        id: row.order_id,
        order_number: row.order_number,
        amount_pkr: row.amount_pkr,
        amount_usd_cents: row.amount_usd_cents,
        currency,
        status: row.order_status,
        created_at: row.order_created_at,
        is_preorder: row.order_is_preorder ?? false,
        release_at_snapshot: row.order_release_at_snapshot,
        discount_code: row.order_discount_code,
        discount_percent: row.order_discount_percent,
        amount_before_discount_pkr: row.order_amount_before_discount_pkr,
        amount_before_discount_usd_cents:
          row.order_amount_before_discount_usd_cents,
        discount_amount_pkr: row.order_discount_amount_pkr,
        discount_amount_usd_cents: row.order_discount_amount_usd_cents,
        admin_message: row.order_admin_message,
        admin_message_at: row.order_admin_message_at,
        refund_pending: row.order_refund_pending ?? false,
      },
      ebook:
        row.ebook_id && row.ebook_title && row.ebook_slug
          ? {
              id: row.ebook_id,
              title: row.ebook_title,
              slug: row.ebook_slug,
              release_at: row.ebook_release_at,
            }
          : null,
      bundle:
        row.bundle_id && row.bundle_name && row.bundle_slug
          ? {
              id: row.bundle_id,
              name: row.bundle_name,
              slug: row.bundle_slug,
            }
          : null,
      buyer: {
        name: row.buyer_name,
        email: row.buyer_email,
        mobile: row.buyer_mobile,
      },
      delivery: {
        purchaseId: row.purchase_id,
        pdfStatus: row.pdf_status,
        acknowledgedAt: row.watermark_acknowledged_at,
        hasDownloadLink: row.has_download_link,
        hasActiveDownloadLink: row.has_active_download_link,
      },
      manualPayment: (() => {
        const status = parseManualPaymentStatus(row.manual_payment_status);

        if (
          !status ||
          !row.manual_payment_reference ||
          !row.manual_payment_submitted_at
        ) {
          return null;
        }

        return {
          status,
          reference: row.manual_payment_reference,
          submittedAt: row.manual_payment_submitted_at,
          rejectionReason: row.manual_payment_rejection_reason,
        };
      })(),
    };
  },
);

export type OrderItemDelivery = {
  ebookId: string;
  title: string;
  slug: string;
  /** The ebook's current release moment (items follow this date). */
  release_at: string | null;
  /** Pre-order state captured when the bundle order was placed. */
  is_preorder: boolean;
  release_at_snapshot: string | null;
  delivery: OrderDelivery;
};

type OrderItemRow = {
  ebook_id: string;
  is_preorder: boolean;
  release_at_snapshot: string | null;
  ebook: { title: string; slug: string; release_at: string | null } | null;
};

type ItemPurchaseRow = {
  id: string;
  ebook_id: string;
  pdf_status: PdfStatus;
  watermark_acknowledged_at: string | null;
  download_issued_at: string | null;
};

/**
 * Per-ebook delivery state for a bundle order, fetched server-side
 * with the service role (the order page is already rate limited and
 * delivery still requires the checkout email as a second factor).
 */
export async function getOrderItems(
  orderId: string,
): Promise<OrderItemDelivery[]> {
  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return [];
  }

  const { data: itemRows, error: itemsError } = await supabase
    .from('order_items')
    .select(
      'ebook_id,is_preorder,release_at_snapshot,ebook:ebooks(title,slug,release_at)',
    )
    .eq('order_id', orderId);

  if (itemsError) {
    logError('Order items lookup failed', { code: itemsError.code });
    return [];
  }

  const items = (itemRows ?? []) as unknown as OrderItemRow[];

  if (items.length === 0) {
    return [];
  }

  const { data: purchaseRows, error: purchasesError } = await supabase
    .from('purchases')
    .select(
      'id,ebook_id,pdf_status,watermark_acknowledged_at,download_issued_at',
    )
    .eq('order_id', orderId);

  if (purchasesError) {
    logError('Order item purchases lookup failed', {
      code: purchasesError.code,
    });
  }

  const purchases = (purchaseRows ?? []) as ItemPurchaseRow[];
  const purchaseByEbook = new Map(purchases.map((p) => [p.ebook_id, p]));

  const activeByPurchase = new Map<string, boolean>();

  if (purchases.length > 0) {
    const { data: linkRows, error: linksError } = await supabase
      .from('download_links')
      .select('purchase_id')
      .in(
        'purchase_id',
        purchases.map((p) => p.id),
      )
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString());

    if (linksError) {
      logError('Order item links lookup failed', { code: linksError.code });
    }

    for (const link of (linkRows ?? []) as { purchase_id: string }[]) {
      activeByPurchase.set(link.purchase_id, true);
    }
  }

  return items
    .filter((item) => item.ebook)
    .map((item) => {
      const purchase = purchaseByEbook.get(item.ebook_id) ?? null;

      return {
        ebookId: item.ebook_id,
        title: item.ebook?.title ?? 'Ebook',
        slug: item.ebook?.slug ?? '',
        release_at: item.ebook?.release_at ?? null,
        is_preorder: item.is_preorder,
        release_at_snapshot: item.release_at_snapshot,
        delivery: {
          purchaseId: purchase?.id ?? null,
          pdfStatus: purchase?.pdf_status ?? null,
          acknowledgedAt: purchase?.watermark_acknowledged_at ?? null,
          hasDownloadLink: Boolean(purchase?.download_issued_at),
          hasActiveDownloadLink: purchase
            ? (activeByPurchase.get(purchase.id) ?? false)
            : false,
        },
      };
    });
}

const ADMIN_ORDER_LIST_FIELDS =
  'id,order_number,amount_pkr,amount_usd_cents,currency,status,created_at,buyer:buyers(name,email),ebook:ebooks(title,slug),bundle:bundles(name,slug),manual_payment_submissions(status)';

export type AdminOrderListItem = {
  id: string;
  order_number: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  currency: string;
  status: OrderStatus;
  created_at: string;
  buyer: { name: string; email: string } | null;
  ebook: { title: string; slug: string } | null;
  bundle: { name: string; slug: string } | null;
  manual_payment_submissions: { status: string }[] | null;
};

export type AdminOrdersResult =
  | {
      status: 'ok';
      orders: AdminOrderListItem[];
      total: number;
      page: number;
      totalPages: number;
    }
  | { status: 'unconfigured' }
  | { status: 'error' };

export async function getAdminOrders({
  page: pageInput,
  status,
  q,
}: {
  page?: string | number;
  status?: string;
  q?: string;
}): Promise<AdminOrdersResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: 'unconfigured' };
  }

  const parsedStatus = orderStatusSchema.safeParse(status);
  const search = q?.trim().slice(0, 64);

  let countQuery = supabase
    .from('orders')
    .select('id', { count: 'exact', head: true });

  if (parsedStatus.success) {
    countQuery = countQuery.eq('status', parsedStatus.data);
  }

  if (search) {
    countQuery = countQuery.ilike('order_number', `%${search}%`);
  }

  const { count, error: countError } = await countQuery;

  if (countError) {
    logError('Admin order count failed', { code: countError.code });
    return { status: 'error' };
  }

  const total = count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_ORDERS_PAGE_SIZE));
  const page = Math.min(parsePage(pageInput), totalPages);
  const from = (page - 1) * ADMIN_ORDERS_PAGE_SIZE;

  let dataQuery = supabase
    .from('orders')
    .select(ADMIN_ORDER_LIST_FIELDS)
    .order('created_at', { ascending: false })
    .range(from, from + ADMIN_ORDERS_PAGE_SIZE - 1);

  if (parsedStatus.success) {
    dataQuery = dataQuery.eq('status', parsedStatus.data);
  }

  if (search) {
    dataQuery = dataQuery.ilike('order_number', `%${search}%`);
  }

  const { data, error } = await dataQuery;

  if (error) {
    logError('Admin order query failed', { code: error.code });
    return { status: 'error' };
  }

  return {
    status: 'ok',
    orders: (data ?? []) as unknown as AdminOrderListItem[],
    total,
    page,
    totalPages,
  };
}

export type SafeDownloadLink = Omit<DownloadLink, 'token_hash'>;

export type AdminManualPayment = ManualPaymentSubmission & {
  screenshotUrl: string | null;
};

export type AdminOrderPurchase = {
  id: string;
  order_id: string;
  ebook_id: string;
  pdf_status: PdfStatus;
  pdf_path: string | null;
  watermark_acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminOrderItem = {
  ebookId: string;
  title: string;
  slug: string;
  /** The ebook's current release moment. */
  release_at: string | null;
  is_preorder: boolean;
  release_at_snapshot: string | null;
  purchase: AdminOrderPurchase | null;
  links: SafeDownloadLink[];
};

export type AdminOrderDetail = {
  order: {
    id: string;
    order_number: string;
    ebook_id: string | null;
    bundle_id: string | null;
    buyer_id: string;
    amount_pkr: number | null;
    amount_usd_cents: number | null;
    currency: string;
    checkout_country: string | null;
    is_preorder: boolean;
    release_at_snapshot: string | null;
    status: OrderStatus;
    paid_at: string | null;
    receipt_sent_at: string | null;
    admin_message: string | null;
    admin_message_at: string | null;
    refund_pending: boolean;
    refund_pending_amount_pkr: number | null;
    refund_pending_amount_usd_cents: number | null;
    polar_order_id: string | null;
    refunded_usd_cents: number;
    created_at: string;
    updated_at: string;
    buyer: {
      id: string;
      name: string;
      email: string;
      mobile: string;
      created_at: string;
    } | null;
    ebook: {
      id: string;
      title: string;
      slug: string;
      release_at: string | null;
    } | null;
    bundle: {
      id: string;
      name: string;
      slug: string;
    } | null;
  };
  /** One entry per ebook in the order (one for single-ebook orders). */
  items: AdminOrderItem[];
  manualPayments: AdminManualPayment[];
  audits: AdminAuditLog[];
};

export type AdminOrderDetailResult =
  | { status: 'ok'; detail: AdminOrderDetail }
  | { status: 'not-found' }
  | { status: 'unconfigured' }
  | { status: 'error' };

export async function getAdminOrderDetail(
  orderId: string,
): Promise<AdminOrderDetailResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: 'unconfigured' };
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(
      'id,order_number,ebook_id,bundle_id,buyer_id,amount_pkr,amount_usd_cents,currency,checkout_country,is_preorder,release_at_snapshot,status,paid_at,receipt_sent_at,admin_message,admin_message_at,refund_pending,refund_pending_amount_pkr,refund_pending_amount_usd_cents,polar_order_id,refunded_usd_cents,created_at,updated_at,buyer:buyers(id,name,email,mobile,created_at),ebook:ebooks(id,title,slug,release_at),bundle:bundles(id,name,slug)',
    )
    .eq('id', orderId)
    .maybeSingle();

  if (orderError) {
    logError('Admin order detail lookup failed', {
      code: orderError.code,
    });
    return { status: 'error' };
  }

  if (!order) {
    return { status: 'not-found' };
  }

  const { data: purchaseRows, error: purchaseError } = await supabase
    .from('purchases')
    .select(
      'id,order_id,ebook_id,pdf_status,pdf_path,watermark_acknowledged_at,created_at,updated_at',
    )
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });

  if (purchaseError) {
    logError('Admin purchase lookup failed', {
      code: purchaseError.code,
    });
    return { status: 'error' };
  }

  const purchases = (purchaseRows ?? []) as unknown as AdminOrderPurchase[];
  const purchaseByEbook = new Map(purchases.map((p) => [p.ebook_id, p]));

  const linksByPurchase = new Map<string, SafeDownloadLink[]>();

  if (purchases.length > 0) {
    const { data: linkRows, error: linkError } = await supabase
      .from('download_links')
      .select(
        'id,purchase_id,expires_at,revoked_at,created_by,last_used_at,downloaded_at,downloaded_ip,downloaded_user_agent,created_at',
      )
      .in(
        'purchase_id',
        purchases.map((p) => p.id),
      )
      .order('created_at', { ascending: false });

    if (linkError) {
      logError('Admin download link lookup failed', {
        code: linkError.code,
      });
    } else {
      for (const link of (linkRows ?? []) as SafeDownloadLink[]) {
        const list = linksByPurchase.get(link.purchase_id) ?? [];
        list.push(link);
        linksByPurchase.set(link.purchase_id, list);
      }
    }
  }

  // Bundle orders list their order_items; single-ebook orders are
  // presented as a one-item list so the admin page renders one shape.
  const orderRow = order as unknown as AdminOrderDetail['order'];
  let items: AdminOrderItem[] = [];

  if (orderRow.bundle_id) {
    const { data: itemRows, error: itemsError } = await supabase
      .from('order_items')
      .select(
        'ebook_id,is_preorder,release_at_snapshot,ebook:ebooks(id,title,slug,release_at)',
      )
      .eq('order_id', orderId);

    if (itemsError) {
      logError('Admin order items lookup failed', { code: itemsError.code });
    }

    items = ((itemRows ?? []) as unknown as {
      ebook_id: string;
      is_preorder: boolean;
      release_at_snapshot: string | null;
      ebook: {
        id: string;
        title: string;
        slug: string;
        release_at: string | null;
      } | null;
    }[])
      .filter((row) => row.ebook)
      .map((row) => {
        const purchase = purchaseByEbook.get(row.ebook_id) ?? null;
        return {
          ebookId: row.ebook_id,
          title: row.ebook?.title ?? 'Ebook',
          slug: row.ebook?.slug ?? '',
          release_at: row.ebook?.release_at ?? null,
          is_preorder: row.is_preorder,
          release_at_snapshot: row.release_at_snapshot,
          purchase,
          links: purchase ? (linksByPurchase.get(purchase.id) ?? []) : [],
        };
      });
  } else if (orderRow.ebook) {
    const purchase = purchaseByEbook.get(orderRow.ebook.id) ?? null;
    items = [
      {
        ebookId: orderRow.ebook.id,
        title: orderRow.ebook.title,
        slug: orderRow.ebook.slug,
        release_at: orderRow.ebook.release_at,
        is_preorder: orderRow.is_preorder,
        release_at_snapshot: orderRow.release_at_snapshot,
        purchase,
        links: purchase ? (linksByPurchase.get(purchase.id) ?? []) : [],
      },
    ];
  }

  const { data: manualPaymentRows, error: manualPaymentError } = await supabase
    .from('manual_payment_submissions')
    .select(
      'id,order_id,payment_method,reference,stated_amount_pkr,stated_amount_usd_cents,note,screenshot_path,status,submitted_at,reviewed_at,rejection_reason',
    )
    .eq('order_id', orderId)
    .order('submitted_at', { ascending: false });

  if (manualPaymentError) {
    logError('Admin manual payment lookup failed', {
      code: manualPaymentError.code,
    });
  }

  // Payment screenshots live in a private bucket; the admin page receives
  // short-lived signed URLs only (RLS restricts reads to admins).
  const manualPaymentsWithScreenshots = await Promise.all(
    ((manualPaymentRows ?? []) as unknown as ManualPaymentSubmission[]).map(
      async (submission) => {
        if (!submission.screenshot_path) {
          return { ...submission, screenshotUrl: null };
        }

        const { data: signed, error: signedError } = await supabase.storage
          .from('payment-proofs')
          .createSignedUrl(submission.screenshot_path, 600);

        if (signedError) {
          logError('Admin payment screenshot signing failed');
          return { ...submission, screenshotUrl: null };
        }

        return { ...submission, screenshotUrl: signed.signedUrl };
      },
    ),
  );

  const entityIds = [order.id, ...purchases.map((p) => p.id)];

  const { data: auditRows, error: auditError } = await supabase
    .from('admin_audit_logs')
    .select('id,admin_user_id,action,entity_type,entity_id,metadata,created_at')
    .in('entity_id', entityIds)
    .order('created_at', { ascending: false })
    .limit(25);

  if (auditError) {
    logError('Admin audit lookup failed', { code: auditError.code });
  }

  return {
    status: 'ok',
    detail: {
      order: orderRow,
      items,
      manualPayments: manualPaymentsWithScreenshots,
      audits: (auditRows ?? []) as AdminAuditLog[],
    },
  };
}
