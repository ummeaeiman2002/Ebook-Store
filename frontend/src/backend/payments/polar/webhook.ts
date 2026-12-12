import 'server-only';

import { createHmac, timingSafeEqual } from 'crypto';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { recordDiscountUse } from '@/backend/discounts/service';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { sendOrderReceipt } from '@/backend/email/service';
import { revokeOrderDownloadLinks } from '@/backend/downloads/service';
import { logError, logWarn } from '@/backend/lib/logger';
import { isPendingOrderExpired } from '@/backend/orders/expiry';
import type { OrderStatus } from '@/types/domain';

const envelopeSchema = z.object({
  type: z.string().min(1).max(100),
  data: z.unknown(),
});

const orderSchema = z.object({
  id: z.string().min(1).max(200),
  status: z.string().min(1).max(50).optional(),
  currency: z.string().min(1).max(10),
  subtotal_amount: z.number().int().nullable().optional(),
  discount_amount: z.number().int().nullable().optional(),
  tax_amount: z.number().int().nullable().optional(),
  total_amount: z.number().int().nullable().optional(),
  refunded_amount: z.number().int().nullable().optional(),
  checkout_id: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});

const refundSchema = z.object({
  id: z.string().min(1).max(200),
  order_id: z.string().min(1).max(200),
  amount: z.number().int().nullable().optional(),
  currency: z.string().min(1).max(10).nullable().optional(),
  status: z.string().min(1).max(50).nullable().optional(),
});

type PolarOrder = z.infer<typeof orderSchema>;

type OrderRow = {
  id: string;
  order_number: string;
  status: OrderStatus;
  amount_usd_cents: number | null;
  currency: string;
  created_at: string;
  refunded_usd_cents: number | null;
  polar_checkout_id: string | null;
  polar_order_id: string | null;
  ebook_id: string | null;
  bundle_id: string | null;
};

export type PolarWebhookResult =
  | {
      status: 'ok';
      action:
        | 'paid'
        | 'duplicate'
        | 'ignored'
        | 'refunded'
        | 'partial-refund'
        | 'refund-needed';
    }
  | { status: 'invalid'; reason: string }
  | { status: 'error'; reason: string };

const SIGNATURE_TOLERANCE_SECONDS = 300;

function signatureKey(secret: string): Buffer {
  // Standard Webhooks secrets carry a "whsec_" prefix over a base64 key.
  if (secret.startsWith('whsec_')) {
    return Buffer.from(secret.slice('whsec_'.length), 'base64');
  }

  return Buffer.from(secret, 'utf8');
}

function safeEqualBase64(expected: string, provided: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Verifies a Polar webhook using the Standard Webhooks scheme:
 * HMAC-SHA256 over "<webhook-id>.<webhook-timestamp>.<raw body>", compared
 * in constant time against every v1 signature in the header.
 */
export function verifyPolarSignature(args: {
  rawBody: string;
  headers: Headers;
  secret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  const webhookId = args.headers.get('webhook-id');
  const timestamp = args.headers.get('webhook-timestamp');
  const signatureHeader = args.headers.get('webhook-signature');

  if (
    !webhookId ||
    !timestamp ||
    !/^\d+$/.test(timestamp) ||
    !signatureHeader
  ) {
    return false;
  }

  const tolerance = args.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
  const nowSeconds = args.nowSeconds ?? Date.now() / 1000;

  if (Math.abs(nowSeconds - Number(timestamp)) > tolerance) {
    return false;
  }

  const expected = createHmac('sha256', signatureKey(args.secret))
    .update(`${webhookId}.${timestamp}.${args.rawBody}`)
    .digest('base64');

  return signatureHeader.split(' ').some((part) => {
    const [version, signature] = part.split(',', 2);
    return (
      version === 'v1' &&
      Boolean(signature) &&
      safeEqualBase64(expected, signature)
    );
  });
}

export type PolarReconcileResult =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * The paid amount must match the order snapshot exactly: USD currency, the
 * pre-tax subtotal equal to the snapshotted cents, and no discount applied
 * (discount codes are disabled at checkout creation). Tax is added by
 * Polar on top and never counts toward the ebook price.
 */
export function reconcilePolarOrderAmount(
  order: Pick<OrderRow, 'amount_usd_cents' | 'currency'>,
  polarOrder: PolarOrder,
): PolarReconcileResult {
  if (order.currency !== 'USD' || order.amount_usd_cents === null) {
    return { ok: false, reason: 'order is not a USD order' };
  }

  if (polarOrder.currency.toLowerCase() !== 'usd') {
    return { ok: false, reason: 'currency mismatch' };
  }

  if ((polarOrder.discount_amount ?? 0) !== 0) {
    return { ok: false, reason: 'unexpected discount' };
  }

  const subtotal =
    polarOrder.subtotal_amount ??
    (polarOrder.total_amount !== null &&
    polarOrder.total_amount !== undefined
      ? polarOrder.total_amount - (polarOrder.tax_amount ?? 0)
      : null);

  if (subtotal === null || subtotal !== order.amount_usd_cents) {
    return { ok: false, reason: 'amount mismatch' };
  }

  return { ok: true };
}

function metadataString(
  metadata: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

const ORDER_FIELDS =
  'id,order_number,status,amount_usd_cents,currency,created_at,refunded_usd_cents,polar_checkout_id,polar_order_id,ebook_id,bundle_id';

async function findOrder(
  supabase: SupabaseClient,
  polarOrder: PolarOrder,
): Promise<{ order: OrderRow | null; error: boolean }> {
  const metadataOrderId = metadataString(polarOrder.metadata, 'order_id');
  const metadataOrderNumber = metadataString(
    polarOrder.metadata,
    'order_number',
  );

  const lookups: { column: string; value: string }[] = [];

  if (metadataOrderId && z.string().uuid().safeParse(metadataOrderId).success) {
    lookups.push({ column: 'id', value: metadataOrderId });
  }

  if (polarOrder.checkout_id) {
    lookups.push({ column: 'polar_checkout_id', value: polarOrder.checkout_id });
  }

  if (metadataOrderNumber) {
    lookups.push({
      column: 'order_number',
      value: metadataOrderNumber.toUpperCase(),
    });
  }

  for (const lookup of lookups) {
    const { data, error } = await supabase
      .from('orders')
      .select(ORDER_FIELDS)
      .eq(lookup.column, lookup.value)
      .maybeSingle();

    if (error) {
      logError('Polar webhook: order lookup failed', { code: error.code });
      return { order: null, error: true };
    }

    if (data) {
      return { order: data as OrderRow, error: false };
    }
  }

  return { order: null, error: false };
}

async function recordWebhookEvent(
  supabase: SupabaseClient,
  args: { webhookId: string; eventType: string; polarOrderId: string; orderId: string },
): Promise<void> {
  const { error } = await supabase.from('payment_webhook_events').insert({
    webhook_id: `polar:${args.webhookId}`,
    provider: 'polar',
    event_type: args.eventType,
    payment_id: args.polarOrderId,
    order_id: args.orderId,
  });

  // A duplicate delivery conflicts on the primary key; that is expected and
  // harmless because order state is the idempotency source of truth.
  if (error && error.code !== '23505') {
    logError('Polar webhook: event record failed', { code: error.code });
  }
}

/**
 * Inserts an audit/queue entry, ignoring the unique-index conflict
 * that means this external payment event was already recorded
 * (migration 0021). Returns false only on a real insert failure.
 */
async function insertAuditEntry(
  supabase: SupabaseClient,
  args: {
    action: string;
    orderId: string;
    metadata: Record<string, unknown>;
  },
): Promise<boolean> {
  const { error } = await supabase.from('admin_audit_logs').insert({
    admin_user_id: null,
    action: args.action,
    entity_type: 'order',
    entity_id: args.orderId,
    metadata: args.metadata,
  });

  if (error && error.code !== '23505') {
    logError('Polar webhook: audit insert failed', {
      action: args.action,
      code: error.code,
    });
    return false;
  }

  return true;
}

/**
 * Applies a confirmed full refund: the order flips to refunded, every
 * active download link is revoked, and the refund is audit-logged.
 *
 * If the revoke sweep fails this returns an error so Polar retries
 * (HTTP 500); the retry lands in the already-refunded branch, which
 * re-runs the sweep and writes the audit entry if the first attempt
 * died before it. A refunded order must never keep live links just
 * because one sweep failed.
 */
async function applyFullRefund(
  supabase: SupabaseClient,
  args: {
    webhookId: string;
    eventType: string;
    polarOrderId: string;
    refundId: string | null;
    refundAmountCents: number | null;
    order: OrderRow;
  },
): Promise<PolarWebhookResult> {
  const { order } = args;
  const wasAlreadyRefunded = order.status === 'refunded';

  if (order.status !== 'paid' && order.status !== 'refunded') {
    return { status: 'ok', action: 'ignored' };
  }

  if (order.status === 'paid') {
    const { data: updated, error: updateError } = await supabase
      .from('orders')
      .update({
        status: 'refunded',
        refunded_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .eq('status', 'paid')
      .select('id')
      .maybeSingle();

    if (updateError) {
      logError('Polar webhook: refund update failed', {
        code: updateError.code,
      });
      return { status: 'error', reason: 'refund update failed' };
    }

    if (!updated) {
      // Lost a race with another delivery; it owns the sweep. This
      // delivery still re-runs it below via the refunded path on
      // retry, so report duplicate now.
      return { status: 'ok', action: 'duplicate' };
    }
  }

  // Revoke every still-active download link across all of this
  // order's purchases (a bundle order has one purchase per ebook).
  const revoked = await revokeOrderDownloadLinks(supabase, order.id);

  if (!revoked.ok) {
    logError('Polar webhook: refund link revoke failed');
    return { status: 'error', reason: 'refund link revoke failed' };
  }

  await insertAuditEntry(supabase, {
    action: 'polar_refund_confirmed',
    orderId: order.id,
    metadata: {
      polar_order_id: args.polarOrderId,
      polar_refund_id: args.refundId,
      refund_amount_usd_cents: args.refundAmountCents,
    },
  });

  await recordWebhookEvent(supabase, {
    webhookId: args.webhookId,
    eventType: args.eventType,
    polarOrderId: args.polarOrderId,
    orderId: order.id,
  });

  return {
    status: 'ok',
    action: wasAlreadyRefunded ? 'duplicate' : 'refunded',
  };
}

async function processRefundEvent(
  supabase: SupabaseClient,
  args: { webhookId: string; eventType: string; data: unknown },
): Promise<PolarWebhookResult> {
  const parsedRefund = refundSchema.safeParse(args.data);

  if (!parsedRefund.success) {
    return { status: 'invalid', reason: 'malformed refund payload' };
  }

  const refund = parsedRefund.data;

  const { data: orderData, error } = await supabase
    .from('orders')
    .select(ORDER_FIELDS)
    .eq('polar_order_id', refund.order_id)
    .maybeSingle();

  if (error) {
    logError('Polar webhook: refund order lookup failed', {
      code: error.code,
    });
    return { status: 'error', reason: 'order lookup failed' };
  }

  if (!orderData) {
    return { status: 'ok', action: 'ignored' };
  }

  const order = orderData as OrderRow;

  // Only a succeeded USD refund with a real amount moves money. A
  // pending/failed refund, a missing status, another currency, or a
  // null amount is recorded and acknowledged (200, so Polar stops
  // retrying) with no state change.
  const isActionable =
    refund.status === 'succeeded' &&
    refund.currency?.toLowerCase() === 'usd' &&
    refund.amount !== null &&
    refund.amount !== undefined &&
    refund.amount > 0;

  if (!isActionable) {
    logWarn('Polar webhook: refund event not actionable', {
      orderNumber: order.order_number,
      refundStatus: refund.status ?? null,
      refundCurrency: refund.currency ?? null,
      hasAmount: refund.amount !== null && refund.amount !== undefined,
    });
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: args.eventType,
      polarOrderId: refund.order_id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'ignored' };
  }

  const amount = refund.amount as number;

  // Cumulative tracking deduped by refund id (migration 0021 RPC):
  // partial refunds add up across events, and refund.created +
  // refund.updated for the same refund count once.
  const { data: recorded, error: recordError } = await supabase.rpc(
    'record_polar_refund',
    {
      p_order_id: order.id,
      p_polar_order_id: refund.order_id,
      p_polar_refund_id: refund.id,
      p_amount_usd_cents: amount,
    },
  );

  if (recordError) {
    logError('Polar webhook: refund record failed', {
      code: recordError.code,
    });
    return { status: 'error', reason: 'refund record failed' };
  }

  const recordedRows = recorded as
    | { cumulative_usd_cents: number; duplicate: boolean }[]
    | { cumulative_usd_cents: number; duplicate: boolean }
    | null;
  const row = Array.isArray(recordedRows)
    ? recordedRows[0]
    : recordedRows;
  const cumulative = row?.cumulative_usd_cents ?? amount;

  // A refund counts as full when the cumulative refunded total
  // covers the ebook subtotal (Polar refunds the tax portion on top
  // of it). Below that the buyer keeps the ebook.
  const isFullRefund =
    order.amount_usd_cents !== null && cumulative >= order.amount_usd_cents;

  if (!isFullRefund) {
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: args.eventType,
      polarOrderId: refund.order_id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'partial-refund' };
  }

  return applyFullRefund(supabase, {
    webhookId: args.webhookId,
    eventType: args.eventType,
    polarOrderId: refund.order_id,
    refundId: refund.id,
    refundAmountCents: cumulative,
    order,
  });
}

/**
 * The paid-transition CAS matched no row: the order changed state
 * between lookup and update (for example the admin cancelled it, or
 * a duplicate delivery won). Re-read the order instead of assuming
 * a harmless duplicate: money settled for a cancelled/failed/
 * refunded order, or for an order paid by a different Polar
 * payment, needs a refund queued for the owner.
 */
async function handlePaidCasLoser(
  supabase: SupabaseClient,
  args: {
    webhookId: string;
    eventType: string;
    polarOrder: PolarOrder;
    order: OrderRow;
  },
): Promise<PolarWebhookResult> {
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_FIELDS)
    .eq('id', args.order.id)
    .maybeSingle();

  if (error) {
    logError('Polar webhook: CAS loser re-read failed', {
      code: error.code,
    });
    return { status: 'error', reason: 'order re-read failed' };
  }

  const fresh = (data as OrderRow | null) ?? args.order;
  const needsRefund =
    fresh.status === 'cancelled' ||
    fresh.status === 'failed' ||
    fresh.status === 'refunded' ||
    (fresh.status === 'paid' &&
      fresh.polar_order_id !== args.polarOrder.id);

  if (!needsRefund) {
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: args.eventType,
      polarOrderId: args.polarOrder.id,
      orderId: fresh.id,
    });
    return { status: 'ok', action: 'duplicate' };
  }

  logWarn('Polar webhook: settled payment needs refund after CAS loss', {
    orderNumber: fresh.order_number,
    orderStatus: fresh.status,
    polarOrderId: args.polarOrder.id,
  });
  await insertAuditEntry(supabase, {
    action: 'duplicate_payment_refund_needed',
    orderId: fresh.id,
    metadata: {
      polar_order_id: args.polarOrder.id,
      original_polar_order_id: fresh.polar_order_id,
      order_status: fresh.status,
      amount_usd_cents: fresh.amount_usd_cents,
      polar_subtotal_amount: args.polarOrder.subtotal_amount ?? null,
      polar_total_amount: args.polarOrder.total_amount ?? null,
      cas_loser: true,
    },
  });
  await recordWebhookEvent(supabase, {
    webhookId: args.webhookId,
    eventType: args.eventType,
    polarOrderId: args.polarOrder.id,
    orderId: fresh.id,
  });
  return { status: 'ok', action: 'refund-needed' };
}

/**
 * Processes one verified Polar webhook. Only a signature-verified
 * order.paid (or order.updated reporting paid) whose amount reconciles
 * with the order snapshot may mark the order paid. Marking paid unlocks
 * the same buyer delivery flow as a manual approval: the buyer then
 * acknowledges the watermark notice on the order page, which generates
 * the personalized PDF and issues the 10-minute download link.
 * Full refunds (refund.created, or order.updated reporting a refunded
 * status/amount) flip the order to refunded and revoke download links.
 */
export async function processPolarWebhook(
  supabase: SupabaseClient,
  args: { webhookId: string; rawEvent: unknown },
): Promise<PolarWebhookResult> {
  const envelope = envelopeSchema.safeParse(args.rawEvent);

  if (!envelope.success) {
    return { status: 'invalid', reason: 'malformed envelope' };
  }

  const { type } = envelope.data;

  if (type === 'refund.created' || type === 'refund.updated') {
    return processRefundEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      data: envelope.data.data,
    });
  }

  if (type !== 'order.paid' && type !== 'order.updated') {
    return { status: 'ok', action: 'ignored' };
  }

  const parsedOrder = orderSchema.safeParse(envelope.data.data);

  if (!parsedOrder.success) {
    return { status: 'invalid', reason: 'malformed order payload' };
  }

  const polarOrder = parsedOrder.data;

  const isRefundedOrderUpdate =
    type === 'order.updated' &&
    (polarOrder.status === 'refunded' ||
      (polarOrder.refunded_amount !== null &&
        polarOrder.refunded_amount !== undefined &&
        polarOrder.refunded_amount > 0));

  if (type === 'order.updated' && polarOrder.status !== 'paid' && !isRefundedOrderUpdate) {
    return { status: 'ok', action: 'ignored' };
  }

  const found = await findOrder(supabase, polarOrder);

  if (found.error) {
    return { status: 'error', reason: 'order lookup failed' };
  }

  if (!found.order) {
    return { status: 'invalid', reason: 'order not found' };
  }

  const order = found.order;

  // Cross-check the product identity in metadata when present: a
  // bundle checkout carries bundle_id, a single checkout ebook_id,
  // and either must match the order it claims to pay for.
  const metadataEbookId = metadataString(polarOrder.metadata, 'ebook_id');
  const metadataBundleId = metadataString(polarOrder.metadata, 'bundle_id');

  if (metadataEbookId && metadataEbookId !== order.ebook_id) {
    return { status: 'invalid', reason: 'product mismatch' };
  }

  if (metadataBundleId && metadataBundleId !== order.bundle_id) {
    return { status: 'invalid', reason: 'product mismatch' };
  }

  if (isRefundedOrderUpdate) {
    // order.updated carries Polar's cumulative refunded_amount. It is
    // used to confirm a FULL refund (and synced into the cumulative
    // total), but partial amounts are not added here: the matching
    // refund.created/updated event carries the same money, and
    // counting both would double it.
    const refundedAmount = polarOrder.refunded_amount ?? null;
    const isFullRefund =
      polarOrder.status === 'refunded' ||
      (refundedAmount !== null &&
        order.amount_usd_cents !== null &&
        refundedAmount >= order.amount_usd_cents);

    if (!isFullRefund) {
      await recordWebhookEvent(supabase, {
        webhookId: args.webhookId,
        eventType: type,
        polarOrderId: polarOrder.id,
        orderId: order.id,
      });
      return { status: 'ok', action: 'partial-refund' };
    }

    const syncAmount =
      refundedAmount ?? order.amount_usd_cents ?? 0;

    if (syncAmount > 0) {
      const { error: syncError } = await supabase.rpc(
        'sync_polar_refunded_amount',
        { p_order_id: order.id, p_refunded_usd_cents: syncAmount },
      );

      if (syncError) {
        logError('Polar webhook: refunded amount sync failed', {
          code: syncError.code,
        });
        return { status: 'error', reason: 'refund sync failed' };
      }
    }

    return applyFullRefund(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      refundId: null,
      refundAmountCents: refundedAmount,
      order,
    });
  }

  // A second, different Polar payment for an order that is already
  // paid (or refunded): the money was taken, so this must not bounce
  // as a 400. Queue an admin-visible refund-needed entry (deduped by
  // Polar order id) and acknowledge so Polar stops retrying.
  if (
    (order.status === 'paid' ||
      order.status === 'refunded' ||
      order.status === 'cancelled' ||
      order.status === 'failed') &&
    order.polar_order_id !== polarOrder.id
  ) {
    logWarn('Polar webhook: duplicate payment needs refund', {
      orderNumber: order.order_number,
      polarOrderId: polarOrder.id,
    });
    await insertAuditEntry(supabase, {
      action: 'duplicate_payment_refund_needed',
      orderId: order.id,
      metadata: {
        polar_order_id: polarOrder.id,
        original_polar_order_id: order.polar_order_id,
        order_status: order.status,
        amount_usd_cents: order.amount_usd_cents,
        polar_subtotal_amount: polarOrder.subtotal_amount ?? null,
        polar_total_amount: polarOrder.total_amount ?? null,
      },
    });
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'refund-needed' };
  }

  if (order.status === 'paid') {
    // Same payment redelivered. Re-drive the idempotent side effects
    // in case the first delivery died between the paid flip and
    // counting/emailing; both are claim-guarded against doubles.
    await recordDiscountUse(supabase, order.id);
    await sendOrderReceipt(supabase, order.id);
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'duplicate' };
  }

  if (order.status === 'refunded') {
    // The same payment redelivered after its refund: acknowledge.
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'duplicate' };
  }

  if (order.status !== 'pending_payment') {
    return { status: 'invalid', reason: 'order is not payable' };
  }

  if (order.polar_order_id && order.polar_order_id !== polarOrder.id) {
    return { status: 'invalid', reason: 'order already paid by another payment' };
  }

  // Card switch off (manual-only launch): a checkout created before
  // the switch was turned off can still settle at Polar. The money
  // was taken, but the store is not selling by card, so do not mark
  // the order paid or unlock anything. Queue a refund-needed entry
  // for the owner to refund in Polar and acknowledge (200) so Polar
  // stops retrying. Refund events above still process normally.
  if (!(await isCardPaymentsEffectivelyEnabled(supabase))) {
    logWarn('Polar webhook: card payment settled while card switch is off', {
      orderNumber: order.order_number,
      polarOrderId: polarOrder.id,
    });
    await insertAuditEntry(supabase, {
      action: 'card_disabled_payment_refund_needed',
      orderId: order.id,
      metadata: {
        polar_order_id: polarOrder.id,
        order_status: order.status,
        amount_usd_cents: order.amount_usd_cents,
        polar_subtotal_amount: polarOrder.subtotal_amount ?? null,
        polar_total_amount: polarOrder.total_amount ?? null,
      },
    });
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'refund-needed' };
  }

  // Checkout-id mismatch: a buyer can end up paying through a second
  // checkout session for the same order (for example a refreshed
  // checkout page). When the signed metadata names this order and
  // the amount reconciles below, the payment is real and must not
  // strand as paid-but-unfulfilled; it is accepted with a warning.
  // Without matching signed metadata the mismatch still rejects.
  const metadataOrderId = metadataString(polarOrder.metadata, 'order_id');
  const metadataOrderNumber = metadataString(
    polarOrder.metadata,
    'order_number',
  );
  const metadataMatchesOrder =
    metadataOrderId === order.id ||
    metadataOrderNumber?.toUpperCase() === order.order_number;
  const checkoutMismatch = Boolean(
    polarOrder.checkout_id &&
      order.polar_checkout_id &&
      polarOrder.checkout_id !== order.polar_checkout_id,
  );

  if (checkoutMismatch && !metadataMatchesOrder) {
    return { status: 'invalid', reason: 'checkout mismatch' };
  }

  const reconciled = reconcilePolarOrderAmount(order, polarOrder);

  // A full refund was already recorded for this order (an
  // order.updated refund landed before the paid event). Never
  // fulfil it: flip straight to refunded with both timestamps.
  if (
    reconciled.ok &&
    order.amount_usd_cents !== null &&
    (order.refunded_usd_cents ?? 0) >= order.amount_usd_cents
  ) {
    const nowIso = new Date().toISOString();
    const { data: refunded, error: refundError } = await supabase
      .from('orders')
      .update({
        status: 'refunded',
        paid_at: nowIso,
        refunded_at: nowIso,
        polar_order_id: polarOrder.id,
      })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .select('id')
      .maybeSingle();

    if (refundError) {
      logError('Polar webhook: pre-refunded update failed', {
        code: refundError.code,
      });
      return { status: 'error', reason: 'refund update failed' };
    }

    if (!refunded) {
      return handlePaidCasLoser(supabase, {
        webhookId: args.webhookId,
        eventType: type,
        polarOrder,
        order,
      });
    }

    const revoked = await revokeOrderDownloadLinks(supabase, order.id);

    if (!revoked.ok) {
      return { status: 'error', reason: 'refund link revoke failed' };
    }

    await insertAuditEntry(supabase, {
      action: 'polar_refund_confirmed',
      orderId: order.id,
      metadata: {
        polar_order_id: polarOrder.id,
        refund_amount_usd_cents: order.refunded_usd_cents,
        refund_before_paid: true,
      },
    });
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'refunded' };
  }

  // Pending orders expire after 7 days. A payment that arrives after
  // the deadline is real money taken for a stale order: do not mark
  // it paid, queue it for an admin refund, and acknowledge (200) so
  // Polar stops retrying.
  if (isPendingOrderExpired(order.created_at)) {
    logWarn('Polar webhook: payment for expired pending order', {
      orderNumber: order.order_number,
      polarOrderId: polarOrder.id,
      reconciled: reconciled.ok,
    });
    await insertAuditEntry(supabase, {
      action: 'expired_order_payment_refund_needed',
      orderId: order.id,
      metadata: {
        polar_order_id: polarOrder.id,
        order_created_at: order.created_at,
        amount_usd_cents: order.amount_usd_cents,
        polar_subtotal_amount: polarOrder.subtotal_amount ?? null,
        polar_total_amount: polarOrder.total_amount ?? null,
        reconciled: reconciled.ok,
      },
    });
    await recordWebhookEvent(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrderId: polarOrder.id,
      orderId: order.id,
    });
    return { status: 'ok', action: 'refund-needed' };
  }

  if (!reconciled.ok) {
    logWarn('Polar webhook: amount reconciliation failed', {
      reason: reconciled.reason,
      orderNumber: order.order_number,
    });
    return { status: 'invalid', reason: reconciled.reason };
  }

  if (checkoutMismatch) {
    logWarn('Polar webhook: accepting payment from a second checkout', {
      orderNumber: order.order_number,
      storedCheckoutId: order.polar_checkout_id,
      paidCheckoutId: polarOrder.checkout_id,
    });
  }

  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update({
      status: 'paid',
      paid_at: new Date().toISOString(),
      polar_order_id: polarOrder.id,
      // Record the checkout that actually took the payment.
      ...(checkoutMismatch && polarOrder.checkout_id
        ? { polar_checkout_id: polarOrder.checkout_id }
        : {}),
    })
    .eq('id', order.id)
    .eq('status', 'pending_payment')
    .select('id')
    .maybeSingle();

  if (updateError) {
    if (updateError.code === '23505') {
      return { status: 'invalid', reason: 'payment already used for another order' };
    }

    logError('Polar webhook: order update failed', { code: updateError.code });
    return { status: 'error', reason: 'order update failed' };
  }

  if (!updated) {
    return handlePaidCasLoser(supabase, {
      webhookId: args.webhookId,
      eventType: type,
      polarOrder,
      order,
    });
  }

  // Count the discount use on the paid transition (claim-guarded, so
  // a duplicate delivery re-driving it cannot double-count).
  await recordDiscountUse(supabase, order.id);

  // Email the buyer their receipt (order number + store links, never
  // a download link). Idempotent and never blocks the payment flow.
  await sendOrderReceipt(supabase, order.id);

  await insertAuditEntry(supabase, {
    action: 'polar_payment_confirmed',
    orderId: order.id,
    metadata: {
      polar_order_id: polarOrder.id,
      amount_usd_cents: order.amount_usd_cents,
      ...(checkoutMismatch ? { checkout_mismatch: true } : {}),
    },
  });

  await recordWebhookEvent(supabase, {
    webhookId: args.webhookId,
    eventType: type,
    polarOrderId: polarOrder.id,
    orderId: order.id,
  });

  return { status: 'ok', action: 'paid' };
}
