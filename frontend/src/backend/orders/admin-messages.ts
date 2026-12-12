import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { getEmailConfig, type EmailConfig } from '@/backend/config/env';
import { escapeHtml } from '@/backend/email/receipt';
import { logError, logInfo } from '@/backend/lib/logger';
import {
  fillAdminMessageTemplate,
  getAdminMessageTemplate,
  type AdminMessageFields,
  type AdminMessageLanguage,
} from '@/features/orders/message-templates';

type OrderRow = {
  id: string;
  order_number: string;
  status: string;
  currency: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  admin_message: string | null;
  refund_pending: boolean;
  refund_pending_amount_pkr: number | null;
  refund_pending_amount_usd_cents: number | null;
  buyer: { email: string } | null;
  ebook: { title: string } | null;
  bundle: { name: string } | null;
};

type ProofRow = {
  id: string;
  status: string;
  stated_amount_pkr: number | null;
  stated_amount_usd_cents: number | null;
  submitted_at: string | null;
};

export type AdminMessageDeps = {
  config?: EmailConfig | null;
  fetchFn?: typeof fetch;
};

export type SendAdminMessageResult =
  | { status: 'sent'; subject: string; body: string; saved: true }
  | { status: 'unconfigured'; subject: string; body: string; saved: true }
  | { status: 'error'; subject: string; body: string; saved: boolean }
  | { status: 'not-found' }
  | { status: 'unknown-template' }
  | { status: 'cancel-template' }
  | { status: 'not-pending' };

export type RejectOrderResult =
  | {
      status: 'ok';
      orderId: string;
      body: string;
      refundPending: boolean;
      refundAmountPkr: number | null;
      refundAmountUsdCents: number | null;
      emailSent: boolean;
      emailConfigured: boolean;
    }
  | {
      status: 'already-cancelled';
      orderId: string;
      body: string;
      /** True when this retry actually reconciled something. */
      changed: boolean;
      refundPending: boolean;
      refundAmountPkr: number | null;
      refundAmountUsdCents: number | null;
      emailSent: boolean;
      emailConfigured: boolean;
    }
  | { status: 'not-found' }
  | { status: 'not-cancellable' }
  | { status: 'unknown-template' }
  | { status: 'not-cancel-template' }
  | { status: 'refund-amount-required' }
  | { status: 'error' };

const ORDER_FIELDS =
  'id,order_number,status,currency,amount_pkr,amount_usd_cents,admin_message,refund_pending,refund_pending_amount_pkr,refund_pending_amount_usd_cents,buyer:buyers(email),ebook:ebooks(title),bundle:bundles(name)';

async function loadOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ order: OrderRow | null; error: boolean }> {
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_FIELDS)
    .eq('id', orderId)
    .maybeSingle();

  if (error) {
    logError('Admin message: order lookup failed', { code: error.code });
    return { order: null, error: true };
  }

  return { order: (data as unknown as OrderRow | null) ?? null, error: false };
}

async function loadProofs(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ proofs: ProofRow[]; error: boolean }> {
  const { data, error } = await supabase
    .from('manual_payment_submissions')
    .select('id,status,stated_amount_pkr,stated_amount_usd_cents,submitted_at')
    .eq('order_id', orderId);

  if (error) {
    logError('Admin message: proof lookup failed', { code: error.code });
    return { proofs: [], error: true };
  }

  const proofs = ((data ?? []) as ProofRow[]).sort((a, b) =>
    String(b.submitted_at ?? '').localeCompare(String(a.submitted_at ?? '')),
  );

  return { proofs, error: false };
}

export function adminMessageFields(order: OrderRow): AdminMessageFields {
  const isUsd = order.currency === 'USD';
  const amount = isUsd
    ? ((order.amount_usd_cents ?? 0) / 100).toFixed(2)
    : String(order.amount_pkr ?? 0);

  return {
    orderNumber: order.order_number,
    amount,
    currency: isUsd ? 'USD' : 'PKR',
    ebook: order.bundle?.name ?? order.ebook?.title ?? 'your ebook',
  };
}

/**
 * Saves the message on the order, compare-and-swap on the expected
 * status so a message for a pending order cannot land on an order
 * that was paid or cancelled in the meantime (and vice versa).
 * Returns the stamp used, or null when nothing was saved.
 */
async function saveAdminMessage(
  supabase: SupabaseClient,
  orderId: string,
  body: string,
  expectedStatus: string,
): Promise<string | null> {
  const savedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from('orders')
    .update({
      admin_message: body.slice(0, 2000),
      admin_message_at: savedAt,
    })
    .eq('id', orderId)
    .eq('status', expectedStatus)
    .select('id')
    .maybeSingle();

  if (error) {
    logError('Admin message: saving message failed', { code: error.code });
    return null;
  }

  return data ? savedAt : null;
}

type EmailOutcome = 'sent' | 'unconfigured' | 'error';

async function sendTemplateEmail(
  order: OrderRow,
  args: { subject: string; body: string; idempotencyKey: string },
  deps: AdminMessageDeps,
): Promise<EmailOutcome> {
  const config = deps.config === undefined ? getEmailConfig() : deps.config;

  if (!config || !order.buyer?.email) {
    return 'unconfigured';
  }

  const fetchFn = deps.fetchFn ?? fetch;

  try {
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
        // Provider-side dedupe: retrying the same saved message or
        // the same cancellation must not email the buyer twice.
        'Idempotency-Key': args.idempotencyKey,
      },
      body: JSON.stringify({
        from: config.from,
        to: [order.buyer.email],
        subject: args.subject,
        text: args.body,
        html: `<div style="font-family:Arial,sans-serif;color:#1c2b25;line-height:1.6;">${args.body
          .split('\n')
          .map((line) =>
            line.trim()
              ? `<p style="margin:0 0 12px 0;">${escapeHtml(line)}</p>`
              : '',
          )
          .join('')}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      logError('Admin message: provider rejected the email', {
        orderId: order.id,
        status: response.status,
      });
      return 'error';
    }
  } catch (error) {
    logError('Admin message: provider request failed', {
      orderId: order.id,
      message: error instanceof Error ? error.message : 'unknown',
    });
    return 'error';
  }

  return 'sent';
}

/**
 * Sends a preset buyer message by email (Resend, same infra as the
 * receipt) and stores it on the order so the buyer order page shows
 * the same text. When email is not configured the message is still
 * saved and returned, so the admin UI can offer copy-for-WhatsApp.
 * Never unlocks anything; it only communicates.
 *
 * Only non-cancelling templates may be sent this way, and only
 * while the order is pending payment: a cancellation message must
 * go through rejectOrderWithTemplate so the order state, proof
 * rejection, and refund flag always match what the buyer was told.
 */
export async function sendAdminOrderMessage(
  supabase: SupabaseClient,
  args: {
    orderId: string;
    templateId: string;
    language: AdminMessageLanguage;
  },
  deps: AdminMessageDeps = {},
): Promise<SendAdminMessageResult> {
  const template = getAdminMessageTemplate(args.templateId);

  if (!template) {
    return { status: 'unknown-template' };
  }

  if (template.cancelsOrder) {
    return { status: 'cancel-template' };
  }

  const loaded = await loadOrder(supabase, args.orderId);

  if (loaded.error) {
    return { status: 'error', subject: '', body: '', saved: false };
  }

  if (!loaded.order) {
    return { status: 'not-found' };
  }

  const order = loaded.order;

  if (order.status !== 'pending_payment') {
    return { status: 'not-pending' };
  }

  const { subject, body } = fillAdminMessageTemplate(
    template,
    args.language,
    adminMessageFields(order),
  );

  // The buyer order page shows the message either way. If the CAS
  // save fails the order changed state under us; do not email a
  // message that no longer matches the order.
  const savedAt = await saveAdminMessage(
    supabase,
    order.id,
    body,
    'pending_payment',
  );

  if (!savedAt) {
    return { status: 'error', subject, body, saved: false };
  }

  const outcome = await sendTemplateEmail(
    order,
    {
      subject,
      body,
      idempotencyKey: `admin-message-${order.id}-${template.id}-${savedAt}`,
    },
    deps,
  );

  if (outcome === 'unconfigured') {
    logInfo('Admin message saved; email not configured', {
      orderId: order.id,
      templateId: template.id,
    });
    return { status: 'unconfigured', subject, body, saved: true };
  }

  if (outcome === 'error') {
    return { status: 'error', subject, body, saved: true };
  }

  logInfo('Admin message email sent', {
    orderId: order.id,
    templateId: template.id,
  });
  return { status: 'sent', subject, body, saved: true };
}

type RefundDecision =
  | {
      refundPending: boolean;
      refundAmountPkr: number | null;
      refundAmountUsdCents: number | null;
    }
  | { status: 'refund-amount-required' };

/**
 * refund_pending means real money has to go back. It is set only
 * when a payment proof exists as evidence, or the admin explicitly
 * confirms the buyer sent money (with an amount). The amount
 * defaults to the latest proof's stated amount, snapshotted so the
 * owner knows exactly what to return. An explicit admin "no money
 * received" (buyerSentMoney=false) overrides proof evidence, for
 * example a fake screenshot.
 */
function decideRefund(args: {
  proofs: ProofRow[];
  buyerSentMoney?: boolean;
  refundAmountPkr?: number;
  refundAmountUsdCents?: number;
}): RefundDecision {
  const latest = args.proofs[0] ?? null;
  const hasEvidence = args.proofs.length > 0;
  const sentMoney = args.buyerSentMoney ?? hasEvidence;

  if (!sentMoney) {
    return {
      refundPending: false,
      refundAmountPkr: null,
      refundAmountUsdCents: null,
    };
  }

  const refundAmountPkr =
    args.refundAmountPkr ?? latest?.stated_amount_pkr ?? null;
  const refundAmountUsdCents =
    args.refundAmountUsdCents ?? latest?.stated_amount_usd_cents ?? null;

  const validAmount = (value: number | null) =>
    value !== null && Number.isInteger(value) && value > 0;

  if (
    (refundAmountPkr !== null && !validAmount(refundAmountPkr)) ||
    (refundAmountUsdCents !== null && !validAmount(refundAmountUsdCents))
  ) {
    return { status: 'refund-amount-required' };
  }

  // Admin-confirmed money with no proof to snapshot from must carry
  // an explicit amount, otherwise the refund note is unactionable.
  if (!hasEvidence && !validAmount(refundAmountPkr) && !validAmount(refundAmountUsdCents)) {
    return { status: 'refund-amount-required' };
  }

  return { refundPending: true, refundAmountPkr, refundAmountUsdCents };
}

async function rejectPendingProofs(
  supabase: SupabaseClient,
  orderId: string,
  adminUserId: string,
  body: string,
): Promise<boolean> {
  const { error } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'rejected',
      reviewed_at: new Date().toISOString(),
      reviewed_by: adminUserId,
      rejection_reason: body.slice(0, 500),
    })
    .eq('order_id', orderId)
    .eq('status', 'pending_review');

  if (error) {
    logError('Admin message: proof rejection failed', {
      code: error.code,
    });
    return false;
  }

  return true;
}

/**
 * Rejects/cancels an unpaid order with a preset cancelling
 * template: the order becomes cancelled (nothing unlocks), any
 * pending proof is rejected with the same message as the reason,
 * the message is stored for the buyer order page and emailed when
 * configured, and refund_pending (with the amount to return) is
 * recorded only when money evidence exists or the admin confirms
 * the buyer sent money. Paid orders are never cancelled here;
 * those go through the refund flow.
 *
 * Retrying on an already-cancelled order reconciles whatever a
 * partial first attempt missed (pending proofs, missing message,
 * missing refund flag) and reports 'already-cancelled' so callers
 * do not audit it as a fresh cancellation.
 */
export async function rejectOrderWithTemplate(
  supabase: SupabaseClient,
  args: {
    orderId: string;
    adminUserId: string;
    templateId: string;
    language: AdminMessageLanguage;
    buyerSentMoney?: boolean;
    refundAmountPkr?: number;
    refundAmountUsdCents?: number;
  },
  deps: AdminMessageDeps = {},
): Promise<RejectOrderResult> {
  const template = getAdminMessageTemplate(args.templateId);

  if (!template) {
    return { status: 'unknown-template' };
  }

  if (!template.cancelsOrder) {
    return { status: 'not-cancel-template' };
  }

  const loaded = await loadOrder(supabase, args.orderId);

  if (loaded.error) {
    return { status: 'error' };
  }

  if (!loaded.order) {
    return { status: 'not-found' };
  }

  const order = loaded.order;
  const { subject, body } = fillAdminMessageTemplate(
    template,
    args.language,
    adminMessageFields(order),
  );

  const loadedProofs = await loadProofs(supabase, order.id);

  if (loadedProofs.error) {
    return { status: 'error' };
  }

  const refund = decideRefund({
    proofs: loadedProofs.proofs,
    buyerSentMoney: args.buyerSentMoney,
    refundAmountPkr: args.refundAmountPkr,
    refundAmountUsdCents: args.refundAmountUsdCents,
  });

  if ('status' in refund) {
    return refund;
  }

  if (order.status === 'cancelled') {
    let changed = false;

    if (loadedProofs.proofs.some((proof) => proof.status === 'pending_review')) {
      if (!(await rejectPendingProofs(supabase, order.id, args.adminUserId, body))) {
        return { status: 'error' };
      }
      changed = true;
    }

    const needsMessage = !order.admin_message;
    const needsRefundFlag = refund.refundPending && !order.refund_pending;

    if (needsMessage || needsRefundFlag) {
      const { data: updated, error } = await supabase
        .from('orders')
        .update({
          ...(needsMessage
            ? {
                admin_message: body.slice(0, 2000),
                admin_message_at: new Date().toISOString(),
              }
            : {}),
          ...(needsRefundFlag
            ? {
                refund_pending: true,
                refund_pending_amount_pkr: refund.refundAmountPkr,
                refund_pending_amount_usd_cents: refund.refundAmountUsdCents,
              }
            : {}),
        })
        .eq('id', order.id)
        .eq('status', 'cancelled')
        .select('id')
        .maybeSingle();

      if (error || !updated) {
        logError('Admin message: cancel reconcile failed', {
          code: error?.code,
        });
        return { status: 'error' };
      }

      changed = true;
    }

    const refundPending = order.refund_pending || refund.refundPending;

    return {
      status: 'already-cancelled',
      orderId: order.id,
      body,
      changed,
      refundPending,
      refundAmountPkr: order.refund_pending
        ? order.refund_pending_amount_pkr
        : refund.refundAmountPkr,
      refundAmountUsdCents: order.refund_pending
        ? order.refund_pending_amount_usd_cents
        : refund.refundAmountUsdCents,
      emailSent: false,
      emailConfigured:
        (deps.config === undefined ? getEmailConfig() : deps.config) !==
        null,
    };
  }

  if (order.status !== 'pending_payment') {
    return { status: 'not-cancellable' };
  }

  const { data: updated, error: orderError } = await supabase
    .from('orders')
    .update({
      status: 'cancelled',
      admin_message: body.slice(0, 2000),
      admin_message_at: new Date().toISOString(),
      refund_pending: refund.refundPending,
      refund_pending_amount_pkr: refund.refundAmountPkr,
      refund_pending_amount_usd_cents: refund.refundAmountUsdCents,
    })
    .eq('id', order.id)
    .eq('status', 'pending_payment')
    .select('id')
    .maybeSingle();

  if (orderError) {
    logError('Admin message: cancel update failed', { code: orderError.code });
    return { status: 'error' };
  }

  if (!updated) {
    return { status: 'not-cancellable' };
  }

  // Close any pending proof with the same buyer-facing reason. If
  // this fails the order is already cancelled; the admin retries
  // the same action and the already-cancelled path reconciles it.
  if (!(await rejectPendingProofs(supabase, order.id, args.adminUserId, body))) {
    return { status: 'error' };
  }

  const outcome = await sendTemplateEmail(
    order,
    {
      subject,
      body,
      idempotencyKey: `order-cancelled-${order.id}-${template.id}`,
    },
    deps,
  );

  return {
    status: 'ok',
    orderId: order.id,
    body,
    refundPending: refund.refundPending,
    refundAmountPkr: refund.refundAmountPkr,
    refundAmountUsdCents: refund.refundAmountUsdCents,
    emailSent: outcome === 'sent',
    emailConfigured: outcome !== 'unconfigured',
  };
}

export type MarkRefundReturnedResult =
  | {
      status: 'ok';
      orderId: string;
      refundAmountPkr: number | null;
      refundAmountUsdCents: number | null;
    }
  | { status: 'not-found' }
  | { status: 'not-pending' }
  | { status: 'error' };

/**
 * Clears refund_pending after the owner has actually returned the
 * money. CAS on refund_pending so a double click cannot clear a
 * newer refund flag, and returns the cleared amounts for auditing.
 */
export async function markRefundReturned(
  supabase: SupabaseClient,
  args: { orderId: string },
): Promise<MarkRefundReturnedResult> {
  const loaded = await loadOrder(supabase, args.orderId);

  if (loaded.error) {
    return { status: 'error' };
  }

  if (!loaded.order) {
    return { status: 'not-found' };
  }

  const order = loaded.order;

  if (!order.refund_pending) {
    return { status: 'not-pending' };
  }

  const { data: updated, error } = await supabase
    .from('orders')
    .update({
      refund_pending: false,
      refund_pending_amount_pkr: null,
      refund_pending_amount_usd_cents: null,
    })
    .eq('id', order.id)
    .eq('refund_pending', true)
    .select('id')
    .maybeSingle();

  if (error) {
    logError('Admin message: mark refund returned failed', {
      code: error.code,
    });
    return { status: 'error' };
  }

  if (!updated) {
    return { status: 'not-pending' };
  }

  return {
    status: 'ok',
    orderId: order.id,
    refundAmountPkr: order.refund_pending_amount_pkr,
    refundAmountUsdCents: order.refund_pending_amount_usd_cents,
  };
}
