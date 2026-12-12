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
};

export type ReviewManualPaymentResult =
  | {
      status: 'ok';
      orderId: string;
      submissionId: string;
      paymentMethod: ManualPaymentMethodId;
    }
  | { status: 'not-found' }
  | { status: 'not-reviewable' }
  | { status: 'order-not-payable' }
  | { status: 'order-expired' }
  | { status: 'product-unavailable' }
  | { status: 'mismatch-confirmation-required'; reasons: string[] }
  | { status: 'error' };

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
    .select('id,status,created_at,ebook_id,bundle_id,currency,amount_pkr,amount_usd_cents,checkout_country')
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

export async function approveManualPayment(
  supabase: SupabaseClient,
  args: {
    submissionId: string;
    adminUserId: string;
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

  if (submission.status === 'approved') {
    // Re-drive the idempotent side effects in case the first
    // approval died between the paid flip and counting/emailing.
    await recordDiscountUse(supabase, submission.order_id);
    await sendOrderReceipt(supabase, submission.order_id);
    return {
      status: 'ok',
      orderId: submission.order_id,
      submissionId: submission.id,
      paymentMethod: submission.payment_method,
    };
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

  const order = loadedOrder.order;

  // Fraud check: a proof whose country/method/amount does not match
  // the order needs the admin's explicit extra confirmation.
  const mismatch = checkManualPaymentMismatch({ order, submission });

  if (mismatch.mismatch && !args.confirmMismatch) {
    return {
      status: 'mismatch-confirmation-required',
      reasons: mismatch.reasons,
    };
  }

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
    // Already paid (retry after a partial failure): re-drive the
    // claim-guarded discount counting and receipt.
    await recordDiscountUse(supabase, order.id);
    await sendOrderReceipt(supabase, order.id);
  } else {
    return { status: 'order-not-payable' };
  }

  // If the order was already paid (for example on a retry after a partial
  // failure), still close out the pending submission.
  const { error: submissionError } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'approved',
      reviewed_at: new Date().toISOString(),
      reviewed_by: args.adminUserId,
      rejection_reason: null,
    })
    .eq('id', submission.id)
    .eq('status', 'pending_review');

  if (submissionError) {
    logError('Manual payment review: approval update failed', {
      code: submissionError.code,
    });
    return { status: 'error' };
  }

  return {
    status: 'ok',
    orderId: submission.order_id,
    submissionId: submission.id,
    paymentMethod: submission.payment_method,
  };
}

export async function rejectManualPayment(
  supabase: SupabaseClient,
  args: {
    submissionId: string;
    adminUserId: string;
    reason: string;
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

  if (submission.status === 'rejected') {
    return {
      status: 'ok',
      orderId: submission.order_id,
      submissionId: submission.id,
      paymentMethod: submission.payment_method,
    };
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

  const { error } = await supabase
    .from('manual_payment_submissions')
    .update({
      status: 'rejected',
      reviewed_at: new Date().toISOString(),
      reviewed_by: args.adminUserId,
      rejection_reason: args.reason,
    })
    .eq('id', submission.id)
    .eq('status', 'pending_review');

  if (error) {
    logError('Manual payment review: rejection update failed', {
      code: error.code,
    });
    return { status: 'error' };
  }

  return {
    status: 'ok',
    orderId: submission.order_id,
    submissionId: submission.id,
    paymentMethod: submission.payment_method,
  };
}
