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
    adminUserId: auth.user.id,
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
      },
    });
    auditOk = audit.ok;
  }

  revalidateOrder(result.orderId);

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
