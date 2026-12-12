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
  buyer: { email: string } | null;
  ebook: { title: string } | null;
  bundle: { name: string } | null;
};

export type AdminMessageDeps = {
  config?: EmailConfig | null;
  fetchFn?: typeof fetch;
};

export type SendAdminMessageResult =
  | { status: 'sent'; subject: string; body: string }
  | { status: 'unconfigured'; subject: string; body: string }
  | { status: 'not-found' }
  | { status: 'unknown-template' }
  | { status: 'error' };

export type RejectOrderResult =
  | { status: 'ok'; orderId: string; body: string }
  | { status: 'not-found' }
  | { status: 'not-cancellable' }
  | { status: 'unknown-template' }
  | { status: 'error' };

async function loadOrder(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ order: OrderRow | null; error: boolean }> {
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id,order_number,status,currency,amount_pkr,amount_usd_cents,buyer:buyers(email),ebook:ebooks(title),bundle:bundles(name)',
    )
    .eq('id', orderId)
    .maybeSingle();

  if (error) {
    logError('Admin message: order lookup failed', { code: error.code });
    return { order: null, error: true };
  }

  return { order: (data as unknown as OrderRow | null) ?? null, error: false };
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

async function saveAdminMessage(
  supabase: SupabaseClient,
  orderId: string,
  body: string,
): Promise<boolean> {
  const { error } = await supabase
    .from('orders')
    .update({
      admin_message: body.slice(0, 2000),
      admin_message_at: new Date().toISOString(),
    })
    .eq('id', orderId);

  if (error) {
    logError('Admin message: saving message failed', { code: error.code });
    return false;
  }

  return true;
}

/**
 * Sends a preset buyer message by email (Resend, same infra as the
 * receipt) and stores it on the order so the buyer order page shows
 * the same text. When email is not configured the message is still
 * saved and returned, so the admin UI can offer copy-for-WhatsApp.
 * Never unlocks anything; it only communicates.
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

  // The buyer order page shows the message either way.
  await saveAdminMessage(supabase, order.id, body);

  const config = deps.config === undefined ? getEmailConfig() : deps.config;

  if (!config || !order.buyer?.email) {
    logInfo('Admin message saved; email not configured', {
      orderId: order.id,
      templateId: template.id,
    });
    return { status: 'unconfigured', subject, body };
  }

  const fetchFn = deps.fetchFn ?? fetch;

  try {
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.from,
        to: [order.buyer.email],
        subject,
        text: body,
        html: `<div style="font-family:Arial,sans-serif;color:#1c2b25;line-height:1.6;">${body
          .split('\n')
          .map((line) =>
            line.trim()
              ? `<p style="margin:0 0 12px 0;">${escapeHtml(line)}</p>`
              : '',
          )
          .join('')}</div>`,
      }),
    });

    if (!response.ok) {
      logError('Admin message: provider rejected the email', {
        orderId: order.id,
        status: response.status,
      });
      return { status: 'error' };
    }
  } catch (error) {
    logError('Admin message: provider request failed', {
      orderId: order.id,
      message: error instanceof Error ? error.message : 'unknown',
    });
    return { status: 'error' };
  }

  logInfo('Admin message email sent', {
    orderId: order.id,
    templateId: template.id,
  });
  return { status: 'sent', subject, body };
}

/**
 * Rejects/cancels an unpaid order with a preset template: the order
 * becomes cancelled (nothing unlocks), any pending proof is rejected
 * with the same message as the reason, the message is stored for the
 * buyer order page, and refund_pending records that the owner still
 * has to return the money herself. Paid orders are never cancelled
 * here; those go through the refund flow.
 */
export async function rejectOrderWithTemplate(
  supabase: SupabaseClient,
  args: {
    orderId: string;
    adminUserId: string;
    templateId: string;
    language: AdminMessageLanguage;
  },
): Promise<RejectOrderResult> {
  const template = getAdminMessageTemplate(args.templateId);

  if (!template) {
    return { status: 'unknown-template' };
  }

  const loaded = await loadOrder(supabase, args.orderId);

  if (loaded.error) {
    return { status: 'error' };
  }

  if (!loaded.order) {
    return { status: 'not-found' };
  }

  const order = loaded.order;

  if (order.status === 'cancelled') {
    const { body } = fillAdminMessageTemplate(
      template,
      args.language,
      adminMessageFields(order),
    );
    return { status: 'ok', orderId: order.id, body };
  }

  if (order.status !== 'pending_payment') {
    return { status: 'not-cancellable' };
  }

  const { body } = fillAdminMessageTemplate(
    template,
    args.language,
    adminMessageFields(order),
  );

  const { data: updated, error: orderError } = await supabase
    .from('orders')
    .update({
      status: 'cancelled',
      admin_message: body.slice(0, 2000),
      admin_message_at: new Date().toISOString(),
      refund_pending: true,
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

  // Close any pending proof with the same buyer-facing reason.
  const { error: proofError } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'rejected',
      reviewed_at: new Date().toISOString(),
      reviewed_by: args.adminUserId,
      rejection_reason: body.slice(0, 500),
    })
    .eq('order_id', order.id)
    .eq('status', 'pending_review');

  if (proofError) {
    logError('Admin message: proof rejection failed', {
      code: proofError.code,
    });
    return { status: 'error' };
  }

  return { status: 'ok', orderId: order.id, body };
}
