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
};

export type PublicOrderEbook = {
  id: string;
  title: string;
  slug: string;
  /** The ebook's current release moment (orders follow this date). */
  release_at: string | null;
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
      ebook: PublicOrderEbook;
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
  ebook_id: string;
  ebook_title: string;
  ebook_slug: string;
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
      },
      ebook: {
        id: row.ebook_id,
        title: row.ebook_title,
        slug: row.ebook_slug,
        release_at: row.ebook_release_at,
      },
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

const ADMIN_ORDER_LIST_FIELDS =
  'id,order_number,amount_pkr,amount_usd_cents,currency,status,created_at,buyer:buyers(name,email),ebook:ebooks(title,slug),manual_payment_submissions(status)';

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

export type AdminOrderDetail = {
  order: {
    id: string;
    order_number: string;
    ebook_id: string;
    buyer_id: string;
    amount_pkr: number | null;
    amount_usd_cents: number | null;
    currency: string;
    is_preorder: boolean;
    release_at_snapshot: string | null;
    status: OrderStatus;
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
  };
  purchase: {
    id: string;
    order_id: string;
    pdf_status: PdfStatus;
    pdf_path: string | null;
    watermark_acknowledged_at: string | null;
    created_at: string;
    updated_at: string;
  } | null;
  links: SafeDownloadLink[];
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
      'id,order_number,ebook_id,buyer_id,amount_pkr,amount_usd_cents,currency,is_preorder,release_at_snapshot,status,created_at,updated_at,buyer:buyers(id,name,email,mobile,created_at),ebook:ebooks(id,title,slug,release_at)',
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

  const { data: purchase, error: purchaseError } = await supabase
    .from('purchases')
    .select(
      'id,order_id,pdf_status,pdf_path,watermark_acknowledged_at,created_at,updated_at',
    )
    .eq('order_id', orderId)
    .maybeSingle();

  if (purchaseError) {
    logError('Admin purchase lookup failed', {
      code: purchaseError.code,
    });
    return { status: 'error' };
  }

  let links: SafeDownloadLink[] = [];

  if (purchase) {
    const { data: linkRows, error: linkError } = await supabase
      .from('download_links')
      .select(
        'id,purchase_id,expires_at,revoked_at,created_by,last_used_at,downloaded_at,downloaded_ip,downloaded_user_agent,created_at',
      )
      .eq('purchase_id', purchase.id)
      .order('created_at', { ascending: false });

    if (linkError) {
      logError('Admin download link lookup failed', {
        code: linkError.code,
      });
    } else {
      links = (linkRows ?? []) as SafeDownloadLink[];
    }
  }

  const { data: manualPaymentRows, error: manualPaymentError } = await supabase
    .from('manual_payment_submissions')
    .select(
      'id,order_id,payment_method,reference,note,screenshot_path,status,submitted_at,reviewed_at,rejection_reason',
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

  const entityIds = purchase ? [order.id, purchase.id] : [order.id];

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
      order: order as unknown as AdminOrderDetail['order'],
      purchase: (purchase as unknown as AdminOrderDetail['purchase']) ?? null,
      links,
      manualPayments: manualPaymentsWithScreenshots,
      audits: (auditRows ?? []) as AdminAuditLog[],
    },
  };
}
