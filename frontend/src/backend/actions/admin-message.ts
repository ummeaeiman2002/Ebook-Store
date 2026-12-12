'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import {
  markRefundReturned,
  rejectOrderWithTemplate,
  sendAdminOrderMessage,
} from '@/backend/orders/admin-messages';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type AdminMessageState =
  | { status: 'idle' }
  | { status: 'error'; message: string; body?: string }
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
 * Cancelling templates are refused here; they must go through the
 * reject action so order state matches the message.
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

  if (result.status === 'cancel-template') {
    return {
      status: 'error',
      message:
        'Ye cancel wala message hai. Sirf message bhejne se order cancel nahi hoga; order cancel karne ke liye neeche wala Reject button istemal karein.',
    };
  }

  if (result.status === 'not-pending') {
    return {
      status: 'error',
      message:
        'Ye message sirf pending payment walay order par bheja ja sakta hai.',
    };
  }

  // Audit whenever the message was saved on the order, even when
  // the email itself failed: the buyer can still see it on their
  // order page, so the action must be on record.
  const auditOk = result.saved
    ? await audit(parsed.data.orderId, auth.user.id, 'order.admin_message_sent', {
        template_id: parsed.data.templateId,
        language: parsed.data.language,
        email_sent: result.status === 'sent',
        message_saved: result.saved,
      })
    : false;

  revalidateOrder(parsed.data.orderId);

  if (result.status === 'error') {
    return {
      status: 'error',
      message: result.saved
        ? 'Email could not be sent. The message is saved on the order page; copy it for WhatsApp instead.' +
          (auditOk
            ? ''
            : ' Audit record bhi nahi likha ja saka, is message ko khud note kar lein.')
        : 'Message save nahi ho saka. Order ki halat badal gayi hogi, page refresh karke dobara dekhein.',
      body: result.body || undefined,
    };
  }

  return {
    status: 'success',
    message:
      (result.status === 'sent'
        ? 'Message email bhej diya gaya hai buyer ko.'
        : 'Email setup nahi hai, message order page par save kar diya hai. Neeche se copy karke WhatsApp par bhej dein.') +
      (auditOk
        ? ''
        : ' Lekin audit record nahi likha ja saka, is message ko khud note kar lein.'),
    body: result.body,
  };
}

/**
 * One-click reject/cancel with a preset cancelling template. The
 * order is cancelled, nothing unlocks, and a refund-pending note
 * (with amount) is recorded only when money evidence exists or the
 * admin confirms the buyer sent money.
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

  if (formData.get('confirmCancel') !== 'yes') {
    return {
      status: 'error',
      message:
        'Pehle confirm wala box tick karein ke aap waqai ye order cancel karna chahti hain.',
    };
  }

  const limit = rateLimit(
    `admin-reject:${auth.user.id}`,
    20,
    60 * 60 * 1000,
  );

  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Too many cancellations. Try again in an hour.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  // The form always sends buyerSentMoneySet so an unchecked box is
  // an explicit "no money received", not a missing field.
  const buyerSentMoney =
    formData.get('buyerSentMoneySet') === '1'
      ? formData.get('buyerSentMoney') === 'yes'
      : undefined;

  const refundCurrency = formData.get('refundCurrency');
  const refundAmountRaw = String(formData.get('refundAmount') ?? '').trim();
  let refundAmountPkr: number | undefined;
  let refundAmountUsdCents: number | undefined;

  if (refundAmountRaw) {
    if (refundCurrency === 'USD') {
      const cents = Math.round(Number(refundAmountRaw) * 100);
      refundAmountUsdCents =
        Number.isFinite(cents) && cents > 0 ? cents : undefined;
    } else {
      const rupees = Number(refundAmountRaw);
      refundAmountPkr =
        Number.isInteger(rupees) && rupees > 0 ? rupees : undefined;
    }
  }

  const result = await rejectOrderWithTemplate(supabase, {
    ...parsed.data,
    adminUserId: auth.user.id,
    buyerSentMoney,
    refundAmountPkr,
    refundAmountUsdCents,
  });

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'unknown-template') {
    return { status: 'error', message: 'Choose a message template first.' };
  }

  if (result.status === 'not-cancel-template') {
    return {
      status: 'error',
      message:
        'Reject karne ke liye cancel wala template chunein (Order cancel + refund note). Baqi message sirf bhejne ke liye hain, un se order cancel nahi hota.',
    };
  }

  if (result.status === 'refund-amount-required') {
    return {
      status: 'error',
      message:
        'Aap ne kaha buyer ne paisay bhejay hain, to wapis karne wali raqam bhi likhein taake refund note mukammal ho.',
    };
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
      message:
        'Order cancel mukammal nahi ho saka. Dobara Reject dabayein, adhoora kaam khud mukammal ho jayega.',
    };
  }

  if (result.status === 'already-cancelled') {
    // No fresh cancellation happened; only audit when this retry
    // actually reconciled something, so the log stays truthful.
    const auditOk = result.changed
      ? await audit(
          parsed.data.orderId,
          auth.user.id,
          'order.cancel_reconciled',
          {
            template_id: parsed.data.templateId,
            language: parsed.data.language,
            refund_pending: result.refundPending,
            refund_amount_pkr: result.refundAmountPkr,
            refund_amount_usd_cents: result.refundAmountUsdCents,
          },
        )
      : true;

    revalidateOrder(parsed.data.orderId);

    return {
      status: 'success',
      message:
        (result.changed
          ? 'Order pehle se cancel tha, adhoora kaam mukammal kar diya gaya hai.'
          : 'Ye order pehle se cancel hai, kuch naya nahi kiya gaya.') +
        (result.refundPending
          ? ' Buyer ke paisay wapis karna baqi hai, refund pending note laga hai.'
          : '') +
        (auditOk
          ? ''
          : ' Audit record nahi likha ja saka, khud note kar lein.'),
      body: result.body,
    };
  }

  const auditOk = await audit(
    parsed.data.orderId,
    auth.user.id,
    'order.cancelled_with_template',
    {
      template_id: parsed.data.templateId,
      language: parsed.data.language,
      refund_pending: result.refundPending,
      refund_amount_pkr: result.refundAmountPkr,
      refund_amount_usd_cents: result.refundAmountUsdCents,
      email_sent: result.emailSent,
    },
  );

  revalidateOrder(parsed.data.orderId);

  return {
    status: 'success',
    message:
      'Order cancel kar diya gaya hai. Ebook issue nahi hui.' +
      (result.refundPending
        ? ' Buyer ke paisay wapis karna yaad rakhna hai, refund pending note lag gaya hai.'
        : ' Koi refund pending nahi lagaya gaya.') +
      (result.emailSent
        ? ' Buyer ko email bhi bhej diya gaya hai.'
        : result.emailConfigured
          ? ' Email nahi ja saka, neeche wala message copy karke WhatsApp par bhej dein.'
          : ' Email setup nahi hai, neeche wala message copy karke WhatsApp par bhej dein.') +
      (auditOk
        ? ''
        : ' Audit record nahi likha ja saka. Is cancellation ko khud note kar lein.'),
    body: result.body,
  };
}

/**
 * Marks a refund-pending amount as returned after the owner sent
 * the money back herself. Clears the flag and audit-logs amounts.
 */
export async function markRefundReturnedAction(
  _prevState: AdminMessageState,
  formData: FormData,
): Promise<AdminMessageState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = z
    .object({ orderId: z.string().uuid() })
    .safeParse({ orderId: formData.get('orderId') });

  if (!parsed.success) {
    return { status: 'error', message: 'Invalid order.' };
  }

  const limit = rateLimit(
    `admin-refund-returned:${auth.user.id}`,
    20,
    60 * 60 * 1000,
  );

  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Too many refund updates. Try again in an hour.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const result = await markRefundReturned(supabase, {
    orderId: parsed.data.orderId,
  });

  if (result.status === 'not-found') {
    return { status: 'error', message: 'Order not found.' };
  }

  if (result.status === 'not-pending') {
    return {
      status: 'error',
      message: 'Is order par koi refund pending nahi hai.',
    };
  }

  if (result.status === 'error') {
    return {
      status: 'error',
      message: 'Refund returned mark nahi ho saka. Dobara koshish karein.',
    };
  }

  const auditOk = await audit(
    parsed.data.orderId,
    auth.user.id,
    'order.refund_returned',
    {
      refund_amount_pkr: result.refundAmountPkr,
      refund_amount_usd_cents: result.refundAmountUsdCents,
    },
  );

  revalidateOrder(parsed.data.orderId);

  return {
    status: 'success',
    message: auditOk
      ? 'Refund returned mark kar diya gaya hai. Refund pending note hat gaya hai.'
      : 'Refund returned mark ho gaya hai, lekin audit record nahi likha ja saka. Khud note kar lein.',
  };
}
