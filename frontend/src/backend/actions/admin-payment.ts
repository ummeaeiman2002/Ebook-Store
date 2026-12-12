'use server';

import { revalidatePath } from 'next/cache';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import {
  approveManualPayment,
  rejectManualPayment,
} from '@/backend/payments/manual/review';
import {
  rejectManualPaymentSchema,
  reviewManualPaymentSchema,
} from '@/backend/payments/manual/validation';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { markOrderRefundedManually } from '@/backend/orders/manual-refund';

export type ReviewPaymentState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

function revalidateOrder(orderId: string): void {
  revalidatePath('/admin/orders');
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath('/orders/[orderNumber]', 'page');
}

export async function approveManualPaymentAction(
  _prevState: ReviewPaymentState,
  formData: FormData,
): Promise<ReviewPaymentState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized to review payments.' };
  }

  const parsed = reviewManualPaymentSchema.safeParse({
    submissionId: formData.get('submissionId'),
    orderId: formData.get('orderId'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await approveManualPayment(supabase, {
    submissionId: parsed.data.submissionId,
    orderId: parsed.data.orderId,
    adminUserId: auth.user.id,
    confirmMismatch: formData.get('confirmMismatch') === 'yes',
  });

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Payment submission not found.' };
  }

  if (result.status === 'not-reviewable') {
    return {
      status: 'error',
      message: 'This payment submission has already been reviewed.',
    };
  }

  if (result.status === 'order-not-payable') {
    return {
      status: 'error',
      message: 'This order is not awaiting payment anymore.',
    };
  }

  if (result.status === 'order-expired') {
    return {
      status: 'error',
      message:
        'This order expired (not paid within 7 days), so it cannot be approved. Refund the buyer or ask them to place a new order, then reject this proof.',
    };
  }

  if (result.status === 'product-unavailable') {
    return {
      status: 'error',
      message:
        'This ebook is unpublished or its PDF is missing, so the order cannot be approved. Publish the ebook with its PDF first, or refund the buyer and reject this proof.',
    };
  }

  if (result.status === 'mismatch-confirmation-required') {
    return {
      status: 'error',
      message:
        'Warning: this payment does not match the order. ' +
        result.reasons.join(' ') +
        ' Tick the confirmation box only if you have verified the payment in your own bank or wallet statement.',
    };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message: 'Could not approve the payment. Please try again.',
    };
  }

  const server = await createSupabaseServerClient();
  let auditOk = false;

  if (server) {
    const audit = await recordAdminAudit({
      client: server,
      serviceClient: supabase,
      adminUserId: auth.user.id,
      action: 'order.payment_approved',
      entityType: 'order',
      entityId: result.orderId,
      metadata: {
        submission_id: result.submissionId,
        payment_method: result.paymentMethod,
        mismatch_reasons: result.mismatchReasons,
        confirm_mismatch: result.confirmMismatch,
        duplicate_refund_needed: result.duplicateRefundNeeded,
      },
    });
    auditOk = audit.ok;
  }

  revalidateOrder(result.orderId);

  if (result.duplicateRefundNeeded) {
    return {
      status: 'success',
      message:
        'This order was already paid by another route, so this manual payment is a duplicate. A refund-pending note with the amount has been added: please return this money to the buyer, then mark it returned on the order page.' +
        (auditOk
          ? ''
          : ' The audit record could not be written; please note this manually.'),
    };
  }

  return {
    status: 'success',
    message: auditOk
      ? 'Payment approved. The order is now paid.'
      : 'Payment approved and the order is paid, but the audit record could not be written. Please note this approval manually.',
  };
}

export async function rejectManualPaymentAction(
  _prevState: ReviewPaymentState,
  formData: FormData,
): Promise<ReviewPaymentState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized to review payments.' };
  }

  const parsed = rejectManualPaymentSchema.safeParse({
    submissionId: formData.get('submissionId'),
    orderId: formData.get('orderId'),
    reason: formData.get('reason'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await rejectManualPayment(supabase, {
    submissionId: parsed.data.submissionId,
    orderId: parsed.data.orderId,
    adminUserId: auth.user.id,
    reason: parsed.data.reason,
  });

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Payment submission not found.' };
  }

  if (result.status === 'not-reviewable') {
    return {
      status: 'error',
      message: 'This payment submission has already been reviewed.',
    };
  }

  if (result.status === 'order-not-payable') {
    return {
      status: 'error',
      message: 'This order is not awaiting payment anymore.',
    };
  }

  if (
    result.status === 'order-expired' ||
    result.status === 'product-unavailable' ||
    result.status === 'mismatch-confirmation-required'
  ) {
    return {
      status: 'error',
      message: 'This order cannot be reviewed anymore.',
    };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message: 'Could not reject the payment proof. Please try again.',
    };
  }

  const server = await createSupabaseServerClient();
  let auditOk = false;

  if (server) {
    const audit = await recordAdminAudit({
      client: server,
      serviceClient: supabase,
      adminUserId: auth.user.id,
      action: 'order.payment_rejected',
      entityType: 'order',
      entityId: result.orderId,
      metadata: {
        submission_id: result.submissionId,
        payment_method: result.paymentMethod,
        mismatch_reasons: result.mismatchReasons,
        confirm_mismatch: result.confirmMismatch,
      },
    });
    auditOk = audit.ok;
  }

  revalidateOrder(result.orderId);

  return {
    status: 'success',
    message: auditOk
      ? 'Payment proof rejected. The buyer can submit a new proof.'
      : 'Payment proof rejected, but the audit record could not be written. Please note this rejection manually.',
  };
}

const manualRefundSchema = reviewManualPaymentSchema.pick({ orderId: true });

/**
 * Marks a manually-paid order refunded after the owner sent the
 * money back (JazzCash/bank). Revokes download links and audit-logs;
 * Polar orders must be refunded in Polar instead.
 */
export async function markManualRefundAction(
  _prevState: ReviewPaymentState,
  formData: FormData,
): Promise<ReviewPaymentState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = manualRefundSchema.safeParse({
    orderId: formData.get('orderId'),
  });

  if (!parsed.success) {
    return { status: 'error', message: 'Invalid order.' };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await markOrderRefundedManually(supabase, {
    orderId: parsed.data.orderId,
    adminUserId: auth.user.id,
  });

  if (result.status === 'polar-order') {
    return {
      status: 'error',
      message:
        'This order was paid by card through Polar. Refund it in Polar instead; the order will update automatically.',
    };
  }

  if (result.status === 'not-paid') {
    return {
      status: 'error',
      message: 'Only a paid order can be marked refunded.',
    };
  }

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message:
        'Could not complete the refund. If the order already shows refunded, press the button again to finish revoking download links.',
    };
  }

  revalidateOrder(result.orderId);

  if (result.status === 'already-refunded') {
    return {
      status: 'success',
      message: 'This order was already refunded. Download links are revoked.',
    };
  }

  return {
    status: 'success',
    message: result.auditOk
      ? 'Order marked refunded. Download links have been revoked.'
      : 'Order marked refunded and links revoked, but the audit record could not be written. Please note this refund manually.',
  };
}
