'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import { sendOrderReceipt } from '@/backend/email/service';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type ResendReceiptState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

const resendReceiptSchema = z.object({
  orderId: z.string().uuid(),
});

/**
 * Admin-only receipt resend. Rate-limited per admin and order so the
 * button cannot be used to spam a buyer's inbox, and audit-logged.
 */
export async function resendReceiptAction(
  _prevState: ResendReceiptState,
  formData: FormData,
): Promise<ResendReceiptState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = resendReceiptSchema.safeParse({
    orderId: formData.get('orderId'),
  });

  if (!parsed.success) {
    return { status: 'error', message: 'Invalid order.' };
  }

  const limit = rateLimit(
    `receipt-resend:${auth.user.id}:${parsed.data.orderId}`,
    5,
    60 * 60 * 1000,
  );

  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Too many resends for this order. Try again in an hour.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await sendOrderReceipt(supabase, parsed.data.orderId, {
    force: true,
  });

  if (result.status === 'unconfigured') {
    return {
      status: 'error',
      message:
        'Email is not set up yet. Add RESEND_API_KEY and EMAIL_FROM in the hosting settings.',
    };
  }

  if (result.status === 'not-paid') {
    return {
      status: 'error',
      message: 'Receipts are sent only after the order is paid.',
    };
  }

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'already-sent') {
    return {
      status: 'success',
      message:
        'A receipt was sent moments ago. Wait a minute before resending.',
    };
  }

  if (result.status !== 'sent') {
    return {
      status: 'error',
      message: 'Could not send the receipt. Please try again.',
    };
  }

  const server = await createSupabaseServerClient();

  if (server) {
    await recordAdminAudit({
      client: server,
      serviceClient: supabase,
      adminUserId: auth.user.id,
      action: 'order.receipt_resent',
      entityType: 'order',
      entityId: parsed.data.orderId,
      metadata: {},
    });
  }

  revalidatePath(`/admin/orders/${parsed.data.orderId}`);

  return { status: 'success', message: 'Receipt sent to the buyer.' };
}
