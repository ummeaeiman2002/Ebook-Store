import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { recordDiscountUse } from '@/backend/discounts/service';
import { sendOrderReceipt } from '@/backend/email/service';
import { logError } from '@/backend/lib/logger';
import { isPendingOrderExpired } from '@/backend/orders/expiry';
import { checkOrderProductAvailability } from '@/backend/orders/product-availability';
import type { ManualPaymentMethodId, ManualPaymentStatus } from '@/types/domain';
import { checkManualPaymentMismatch } from './mismatch';

type SubmissionRow = {
  id: string;
  order_id: string;
  status: ManualPaymentStatus;
  payment_method: ManualPaymentMethodId;
  reference: string;
  stated_amount_pkr: number | null;
  stated_amount_usd_cents: number | null;
};

type OrderRow = {
  id: string;
  status: string;
  created_at: string;
  ebook_id: string | null;
  bundle_id: string | null;
  currency: string;
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  checkout_country: string | null;
  polar_order_id: string | null;
};

export type ReviewManualPaymentResult =
  | {
      status: 'ok';
      orderId: string;
      submissionId: string;
      paymentMethod: ManualPaymentMethodId;
      /** Fraud-check reasons at approval time (empty when clean). */
      mismatchReasons: string[];
      /** Whether the admin explicitly confirmed a mismatch. */
      confirmMismatch: boolean;
      /**
       * The order was already paid by another route, so this manual
       * payment is a duplicate the owner must return.
       */
      duplicateRefundNeeded: boolean;
    }
  | { status: 'not-found' }
  | { status: 'not-reviewable' }
  | { status: 'order-not-payable' }
  | { status: 'order-expired' }
  | { status: 'product-unavailable' }
  | { status: 'mismatch-confirmation-required'; reasons: string[] }
  | { status: 'error' };

function okResult(
  submission: SubmissionRow,
  extra: Partial<{
    mismatchReasons: string[];
    confirmMismatch: boolean;
    duplicateRefundNeeded: boolean;
  }> = {},
): ReviewManualPaymentResult {
  return {
    status: 'ok',
    orderId: submission.order_id,
    submissionId: submission.id,
    paymentMethod: submission.payment_method,
    mismatchReasons: extra.mismatchReasons ?? [],
    confirmMismatch: extra.confirmMismatch ?? false,
    duplicateRefundNeeded: extra.duplicateRefundNeeded ?? false,
  };
}

async function loadSubmission(
  supabase: SupabaseClient,
  submissionId: string,
): Promise<{ submission: SubmissionRow | null; error: boolean }> {
  const { data, error } = await supabase
    .from('manual_payment_submissions')
    .select('id,order_id,status,payment_method,reference,stated_amount_pkr,stated_amount_usd_cents')
    .eq('id', submissionId)
    .maybeSingle();

  if (error) {
    logError('Manual payment review: submission lookup failed', {
      code: error.code,
    });
    return { submission: null, error: true };
  }

  return { submission: (data as SubmissionRow | null) ?? null, error: false };
}

async function loadOrderStatus(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ order: OrderRow | null; error: boolean }> {
  const { data, error } = await supabase
    .from('orders')
    .select('id,status,created_at,ebook_id,bundle_id,currency,amount_pkr,amount_usd_cents,checkout_country,polar_order_id')
    .eq('id', orderId)
    .maybeSingle();

  if (error) {
    logError('Manual payment review: order lookup failed', {
      code: error.code,
    });
    return { order: null, error: true };
  }

  return { order: (data as OrderRow | null) ?? null, error: false };
}

/**
 * True when the order's paid state came from somewhere other than
 * this submission: a Polar card payment, or a different approved
 * manual proof. A pending proof on a paid order with neither is a
 * retry of this proof's own partial approval.
 */
async function paidByOtherRoute(
  supabase: SupabaseClient,
  order: OrderRow,
  submission: SubmissionRow,
): Promise<boolean> {
  if (order.polar_order_id) {
    return true;
  }

  const { data, error } = await supabase
    .from('manual_payment_submissions')
    .select('id')
    .eq('order_id', order.id)
    .eq('status', 'approved')
    .limit(5);

  if (error) {
    logError('Manual payment review: approved proof lookup failed', {
      code: error.code,
    });
    return false;
  }

  return (data ?? []).some(
    (row) => (row as { id: string }).id !== submission.id,
  );
}

/**
 * Flags a duplicate manual payment for return: refund_pending with
 * the stated amounts snapshotted (migration 0026) so the admin
 * order screen shows exactly what to send back, plus a deduped
 * audit queue entry.
 */
async function flagDuplicateRefundNeeded(
  supabase: SupabaseClient,
  order: OrderRow,
  submission: SubmissionRow,
): Promise<void> {
  const { error: flagError } = await supabase
    .from('orders')
    .update({
      refund_pending: true,
      refund_pending_amount_pkr: submission.stated_amount_pkr,
      refund_pending_amount_usd_cents: submission.stated_amount_usd_cents,
    })
    .eq('id', order.id);

  if (flagError) {
    logError('Manual payment review: duplicate refund flag failed', {
      code: flagError.code,
    });
  }

  const { error: auditError } = await supabase
    .from('admin_audit_logs')
    .insert({
      admin_user_id: null,
      action: 'manual_duplicate_refund_needed',
      entity_type: 'order',
      entity_id: order.id,
      metadata: {
        submission_id: submission.id,
        payment_method: submission.payment_method,
        stated_amount_pkr: submission.stated_amount_pkr,
        stated_amount_usd_cents: submission.stated_amount_usd_cents,
        polar_order_id: order.polar_order_id,
      },
    });

  if (auditError && auditError.code !== '23505') {
    logError('Manual payment review: duplicate refund audit failed', {
      code: auditError.code,
    });
  }
}

export async function approveManualPayment(
  supabase: SupabaseClient,
  args: {
    submissionId: string;
    adminUserId: string;
    /** Order the admin screen was showing; must own the submission. */
    orderId?: string;
    /** Admin explicitly confirmed a fraud-check mismatch warning. */
    confirmMismatch?: boolean;
  },
): Promise<ReviewManualPaymentResult> {
  const loaded = await loadSubmission(supabase, args.submissionId);

  if (loaded.error) {
    return { status: 'error' };
  }

  if (!loaded.submission) {
    return { status: 'not-found' };
  }

  const submission = loaded.submission;

  if (args.orderId && submission.order_id !== args.orderId) {
    return { status: 'not-found' };
  }

  const loadedOrder = await loadOrderStatus(supabase, submission.order_id);

  if (loadedOrder.error) {
    return { status: 'error' };
  }

  if (!loadedOrder.order) {
    return { status: 'not-found' };
  }

  const order = loadedOrder.order;
  const mismatch = checkManualPaymentMismatch({ order, submission });

  if (submission.status === 'approved') {
    // Idempotent re-drive only while the order is still paid: an
    // order refunded or cancelled since approval must not get its
    // discount counted or receipt re-sent as if still paid.
    if (order.status !== 'paid') {
      return { status: 'order-not-payable' };
    }

    await recordDiscountUse(supabase, submission.order_id);
    await sendOrderReceipt(supabase, submission.order_id);
    return okResult(submission, {
      mismatchReasons: mismatch.reasons,
      confirmMismatch: Boolean(args.confirmMismatch),
    });
  }

  if (submission.status !== 'pending_review') {
    return { status: 'not-reviewable' };
  }

  // Fraud check: a proof whose country/method/amount does not match
  // the order needs the admin's explicit extra confirmation.
  if (mismatch.mismatch && !args.confirmMismatch) {
    return {
      status: 'mismatch-confirmation-required',
      reasons: mismatch.reasons,
    };
  }

  let duplicateRefundNeeded = false;

  if (order.status === 'pending_payment') {
    // Pending orders expire after 7 days: approving a stale order
    // would honor an old price snapshot. The admin refunds the
    // buyer or asks them to place a fresh order.
    if (isPendingOrderExpired(order.created_at)) {
      return { status: 'order-expired' };
    }

    const availability = await checkOrderProductAvailability(supabase, order);

    if (availability.status === 'error') {
      return { status: 'error' };
    }

    if (availability.status === 'unavailable') {
      return { status: 'product-unavailable' };
    }

    const paidAt = new Date().toISOString();

    const { data: updatedOrder, error: orderError } = await supabase
      .from('orders')
      .update({ status: 'paid', paid_at: paidAt })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .select('id')
      .maybeSingle();

    if (orderError) {
      logError('Manual payment review: order update failed', {
        code: orderError.code,
      });
      return { status: 'error' };
    }

    if (!updatedOrder) {
      return { status: 'order-not-payable' };
    }

    // Count the discount use only on the paid transition.
    await recordDiscountUse(supabase, order.id);

    // Email the buyer their receipt (order number + store links,
    // never a download link). Idempotent, never blocks approval.
    await sendOrderReceipt(supabase, order.id);
  } else if (order.status === 'paid') {
    if (await paidByOtherRoute(supabase, order, submission)) {
      // The buyer paid twice (for example by card and by bank
      // transfer). This manual money must go back: flag it instead
      // of silently closing the proof as a normal approval.
      duplicateRefundNeeded = true;
      await flagDuplicateRefundNeeded(supabase, order, submission);
    } else {
      // Retry after a partial failure of this proof's approval:
      // re-drive the claim-guarded discount counting and receipt.
      await recordDiscountUse(supabase, order.id);
      await sendOrderReceipt(supabase, order.id);
    }
  } else {
    return { status: 'order-not-payable' };
  }

  // Close out the pending submission, checking a row was actually
  // updated: a concurrent review may have closed it first.
  const { data: updatedSubmission, error: submissionError } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'approved',
      reviewed_at: new Date().toISOString(),
      reviewed_by: args.adminUserId,
      rejection_reason: null,
    })
    .eq('id', submission.id)
    .eq('status', 'pending_review')
    .select('id')
    .maybeSingle();

  if (submissionError) {
    logError('Manual payment review: approval update failed', {
      code: submissionError.code,
    });
    return { status: 'error' };
  }

  if (!updatedSubmission) {
    const reloaded = await loadSubmission(supabase, submission.id);

    if (reloaded.submission?.status === 'approved') {
      return okResult(submission, {
        mismatchReasons: mismatch.reasons,
        confirmMismatch: Boolean(args.confirmMismatch),
        duplicateRefundNeeded,
      });
    }

    return { status: 'not-reviewable' };
  }

  return okResult(submission, {
    mismatchReasons: mismatch.reasons,
    confirmMismatch: Boolean(args.confirmMismatch),
    duplicateRefundNeeded,
  });
}

export async function rejectManualPayment(
  supabase: SupabaseClient,
  args: {
    submissionId: string;
    adminUserId: string;
    reason: string;
    /** Order the admin screen was showing; must own the submission. */
    orderId?: string;
  },
): Promise<ReviewManualPaymentResult> {
  const loaded = await loadSubmission(supabase, args.submissionId);

  if (loaded.error) {
    return { status: 'error' };
  }

  if (!loaded.submission) {
    return { status: 'not-found' };
  }

  const submission = loaded.submission;

  if (args.orderId && submission.order_id !== args.orderId) {
    return { status: 'not-found' };
  }

  if (submission.status === 'rejected') {
    return okResult(submission);
  }

  if (submission.status !== 'pending_review') {
    return { status: 'not-reviewable' };
  }

  const loadedOrder = await loadOrderStatus(supabase, submission.order_id);

  if (loadedOrder.error) {
    return { status: 'error' };
  }

  if (!loadedOrder.order) {
    return { status: 'not-found' };
  }

  if (loadedOrder.order.status !== 'pending_payment') {
    return { status: 'order-not-payable' };
  }

  const { data: updatedSubmission, error } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'rejected',
      reviewed_at: new Date().toISOString(),
      reviewed_by: args.adminUserId,
      rejection_reason: args.reason,
    })
    .eq('id', submission.id)
    .eq('status', 'pending_review')
    .select('id')
    .maybeSingle();

  if (error) {
    logError('Manual payment review: rejection update failed', {
      code: error.code,
    });
    return { status: 'error' };
  }

  if (!updatedSubmission) {
    const reloaded = await loadSubmission(supabase, submission.id);

    if (reloaded.submission?.status === 'rejected') {
      return okResult(submission);
    }

    return { status: 'not-reviewable' };
  }

  return okResult(submission);
}
