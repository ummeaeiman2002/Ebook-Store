'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import {
  rejectOrderWithTemplate,
  sendAdminOrderMessage,
} from '@/backend/orders/admin-messages';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type AdminMessageState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string; body?: string };

const adminMessageSchema = z.object({
  orderId: z.string().uuid(),
  templateId: z.string().min(1).max(64),
  language: z.enum(['en', 'roman-urdu']),
});

function parseForm(formData: FormData) {
  return adminMessageSchema.safeParse({
    orderId: formData.get('orderId'),
    templateId: formData.get('templateId'),
    language: formData.get('language'),
  });
}

function revalidateOrder(orderId: string): void {
  revalidatePath('/admin/orders');
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath('/orders/[orderNumber]', 'page');
}

async function audit(
  orderId: string,
  adminUserId: string,
  action: string,
  metadata: Record<string, unknown>,
): Promise<boolean> {
  const server = await createSupabaseServerClient();
  const service = createSupabaseServiceRoleClient();

  if (!server || !service) {
    return false;
  }

  const result = await recordAdminAudit({
    client: server,
    serviceClient: service,
    adminUserId,
    action,
    entityType: 'order',
    entityId: orderId,
    metadata,
  });

  return result.ok;
}

/**
 * One-click preset buyer message by email. Rate-limited per admin and
 * order; when email is not configured the message is saved on the
 * order and returned so the UI can offer copy-for-WhatsApp.
 */
export async function sendAdminMessageAction(
  _prevState: AdminMessageState,
  formData: FormData,
): Promise<AdminMessageState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = parseForm(formData);

  if (!parsed.success) {
    return { status: 'error', message: 'Choose a message template first.' };
  }

  const limit = rateLimit(
    `admin-message:${auth.user.id}:${parsed.data.orderId}`,
    10,
    60 * 60 * 1000,
  );

  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Too many messages for this order. Try again in an hour.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await sendAdminOrderMessage(supabase, parsed.data);

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'unknown-template') {
    return { status: 'error', message: 'Choose a message template first.' };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message:
        'Email could not be sent. The message is saved on the order page; copy it for WhatsApp instead.',
    };
  }

  await audit(parsed.data.orderId, auth.user.id, 'order.admin_message_sent', {
    template_id: parsed.data.templateId,
    language: parsed.data.language,
    email_sent: result.status === 'sent',
  });

  revalidateOrder(parsed.data.orderId);

  return {
    status: 'success',
    message:
      result.status === 'sent'
        ? 'Message email bhej diya gaya hai buyer ko.'
        : 'Email setup nahi hai, message order page par save kar diya hai. Neeche se copy karke WhatsApp par bhej dein.',
    body: result.body,
  };
}

/**
 * One-click reject/cancel with a preset template. The order is
 * cancelled, nothing unlocks, and a refund-pending note is recorded
 * for the owner to return the money herself.
 */
export async function rejectOrderWithTemplateAction(
  _prevState: AdminMessageState,
  formData: FormData,
): Promise<AdminMessageState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = parseForm(formData);

  if (!parsed.success) {
    return { status: 'error', message: 'Choose a message template first.' };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await rejectOrderWithTemplate(supabase, {
    ...parsed.data,
    adminUserId: auth.user.id,
  });

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'unknown-template') {
    return { status: 'error', message: 'Choose a message template first.' };
  }

  if (result.status === 'not-cancellable') {
    return {
      status: 'error',
      message:
        'Sirf pending payment wala order cancel ho sakta hai. Paid order ke liye refund wala button istemal karein.',
    };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message: 'Order cancel nahi ho saka. Dobara koshish karein.',
    };
  }

  const auditOk = await audit(
    parsed.data.orderId,
    auth.user.id,
    'order.cancelled_with_template',
    {
      template_id: parsed.data.templateId,
      language: parsed.data.language,
      refund_pending: true,
    },
  );

  revalidateOrder(parsed.data.orderId);

  return {
    status: 'success',
    message: auditOk
      ? 'Order cancel kar diya gaya hai. Ebook issue nahi hui. Buyer ke paisay wapis karna yaad rakhna hai, refund pending note lag gaya hai.'
      : 'Order cancel ho gaya hai, lekin audit record nahi likha ja saka. Is cancellation ko khud note kar lein.',
    body: result.body,
  };
}
