import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  getConfiguredAppOrigin,
  getEmailConfig,
  type EmailConfig,
} from '@/backend/config/env';
import { logError, logInfo } from '@/backend/lib/logger';
import type { StoreCurrency } from '@/types/domain';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { buildReceiptEmail, type ReceiptItem } from './receipt';

export type SendReceiptResult =
  | { status: 'sent' }
  | { status: 'already-sent' }
  | { status: 'unconfigured' }
  | { status: 'not-paid' }
  | { status: 'not-found' }
  | { status: 'error' };

type ReceiptOrderRow = {
  id: string;
  order_number: string;
  status: string;
  currency: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  paid_at: string | null;
  is_preorder: boolean;
  release_at_snapshot: string | null;
  receipt_sent_at: string | null;
  buyer_name_snapshot: string | null;
  buyer: { name: string; email: string } | null;
  ebook: { title: string; release_at: string | null } | null;
  bundle: { name: string } | null;
};

type ReceiptItemRow = {
  is_preorder: boolean;
  release_at_snapshot: string | null;
  ebook: { title: string; release_at: string | null } | null;
};

export type ReceiptDeps = {
  config?: EmailConfig | null;
  appUrl?: string | null;
  fetchFn?: typeof fetch;
};

/**
 * Sends the buyer their order email receipt, once. Called on the
 * paid transition (Polar webhook, manual approval) and from the
 * admin "Resend receipt" button (force).
 *
 * Idempotency: the send is claimed by stamping receipt_sent_at only
 * while it is still null, so duplicate webhooks cannot double-send.
 * If the provider call fails, the claim is rolled back so a later
 * retry (or the admin resend) can still deliver the receipt.
 *
 * Never throws and never blocks payment: when email is not
 * configured it logs and returns 'unconfigured'.
 */
export async function sendOrderReceipt(
  supabase: SupabaseClient,
  orderId: string,
  options: { force?: boolean } & ReceiptDeps = {},
): Promise<SendReceiptResult> {
  const config = options.config === undefined ? getEmailConfig() : options.config;

  if (!config) {
    logInfo('Order receipt skipped: email is not configured', { orderId });
    return { status: 'unconfigured' };
  }

  const appUrl =
    options.appUrl === undefined ? getConfiguredAppOrigin() : options.appUrl;

  if (!appUrl) {
    logInfo('Order receipt skipped: NEXT_PUBLIC_APP_URL is not set', {
      orderId,
    });
    return { status: 'unconfigured' };
  }

  try {
    const { data: orderData, error: orderError } = await supabase
      .from('orders')
      .select(
        'id,order_number,status,currency,amount_pkr,amount_usd_cents,paid_at,is_preorder,release_at_snapshot,receipt_sent_at,buyer_name_snapshot,buyer:buyers(name,email),ebook:ebooks(title,release_at),bundle:bundles(name)',
      )
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      logError('Order receipt: order lookup failed', { code: orderError.code });
      return { status: 'error' };
    }

    if (!orderData) {
      return { status: 'not-found' };
    }

    const order = orderData as unknown as ReceiptOrderRow;

    if (order.status !== 'paid') {
      return { status: 'not-paid' };
    }

    if (!order.buyer?.email) {
      logError('Order receipt: buyer email missing', { orderId });
      return { status: 'error' };
    }

    const currency: StoreCurrency | null =
      order.currency === 'USD' || order.currency === 'PKR'
        ? order.currency
        : null;
    const amount =
      currency === 'USD' ? order.amount_usd_cents : order.amount_pkr;

    if (!currency || amount === null) {
      logError('Order receipt: order amount snapshot invalid', { orderId });
      return { status: 'error' };
    }

    // Claim the send. Without force, only the caller that stamps a
    // still-null receipt_sent_at may send; everyone else sees
    // 'already-sent'. With force (admin resend) the claim is still
    // conditional on the stamp we just read, so two concurrent
    // resends cannot both send, and a resend within a minute of the
    // last send is refused as a double-click.
    const previousReceiptSentAt = order.receipt_sent_at;

    if (
      options.force &&
      previousReceiptSentAt &&
      Date.now() - new Date(previousReceiptSentAt).getTime() < 60_000
    ) {
      return { status: 'already-sent' };
    }

    const claimedAt = new Date().toISOString();
    let claimQuery = supabase
      .from('orders')
      .update({ receipt_sent_at: claimedAt })
      .eq('id', order.id)
      .eq('status', 'paid');

    if (!options.force || !previousReceiptSentAt) {
      claimQuery = claimQuery.is('receipt_sent_at', null);
    } else {
      claimQuery = claimQuery.eq('receipt_sent_at', previousReceiptSentAt);
    }

    const { data: claimed, error: claimError } = await claimQuery
      .select('id')
      .maybeSingle();

    if (claimError) {
      logError('Order receipt: claim failed', { code: claimError.code });
      return { status: 'error' };
    }

    if (!claimed) {
      return { status: 'already-sent' };
    }

    const rollbackClaim = async () => {
      await supabase
        .from('orders')
        .update({ receipt_sent_at: previousReceiptSentAt })
        .eq('id', order.id)
        .eq('receipt_sent_at', claimedAt);
    };

    const items = await loadReceiptItems(supabase, order);

    if (!items) {
      await rollbackClaim();
      return { status: 'error' };
    }

    const cardEnabled =
      currency === 'USD'
        ? await isCardPaymentsEffectivelyEnabled(supabase)
        : false;
    const email = buildReceiptEmail({
      cardEnabled,
      orderNumber: order.order_number,
      // Greet the name from the order snapshot, not the buyer row
      // a later unverified checkout may have rewritten.
      buyerName: order.buyer_name_snapshot ?? order.buyer.name,
      bundleName: order.bundle?.name ?? null,
      items,
      currency,
      amount,
      paidAt: order.paid_at ?? claimedAt,
      appUrl,
    });

    const fetchFn = options.fetchFn ?? fetch;
    let response: Response;

    try {
      response = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          'Content-Type': 'application/json',
          // Provider-side dedupe: a retry of the same send (claim
          // rolled back after a lost response) reuses the key, so
          // Resend delivers once. An admin force-resend is a new
          // send and gets a fresh key from its claim stamp.
          'Idempotency-Key': options.force
            ? `order-receipt-${order.id}-${claimedAt}`
            : `order-receipt-${order.id}`,
        },
        body: JSON.stringify({
          from: config.from,
          to: [order.buyer.email],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      logError('Order receipt: provider request failed', {
        orderId,
        message: error instanceof Error ? error.message : 'unknown',
      });
      await rollbackClaim();
      return { status: 'error' };
    }

    if (!response.ok) {
      logError('Order receipt: provider rejected the email', {
        orderId,
        status: response.status,
      });
      await rollbackClaim();
      return { status: 'error' };
    }

    logInfo('Order receipt sent', { orderId, orderNumber: order.order_number });
    return { status: 'sent' };
  } catch (error) {
    logError('Order receipt: unexpected failure', {
      orderId,
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { status: 'error' };
  }
}

async function loadReceiptItems(
  supabase: SupabaseClient,
  order: ReceiptOrderRow,
): Promise<ReceiptItem[] | null> {
  if (!order.bundle) {
    if (!order.ebook) {
      return [];
    }

    return [
      {
        title: order.ebook.title,
        releaseAt: order.is_preorder
          ? (order.ebook.release_at ?? order.release_at_snapshot)
          : null,
      },
    ];
  }

  const { data, error } = await supabase
    .from('order_items')
    .select('is_preorder,release_at_snapshot,ebook:ebooks(title,release_at)')
    .eq('order_id', order.id);

  if (error) {
    logError('Order receipt: bundle items lookup failed', {
      code: error.code,
    });
    return null;
  }

  return ((data ?? []) as unknown as ReceiptItemRow[]).map((row) => ({
    title: row.ebook?.title ?? 'Ebook',
    releaseAt: row.is_preorder
      ? (row.ebook?.release_at ?? row.release_at_snapshot)
      : null,
  }));
}
