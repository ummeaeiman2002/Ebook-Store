'use server';

import { headers } from 'next/headers';

import { setDownloadCookie } from '@/backend/downloads/cookie';
import { getClientKey } from '@/backend/http/client-ip';
import { prepareBuyerDelivery } from '@/backend/orders/fulfillment';
import { getOrderByNumber, getOrderItems } from '@/backend/orders/queries';
import { acknowledgeDeliverySchema } from '@/backend/orders/validation';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { isUuid } from '@/backend/lib/uuid';

export type DeliveryActionState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'link-issued'; message: string }
  | { status: 'success'; purchaseId: string; expiresAt: string };

export async function prepareDeliveryAction(
  _prevState: DeliveryActionState,
  formData: FormData,
): Promise<DeliveryActionState> {
  const parsed = acknowledgeDeliverySchema.safeParse({
    orderNumber: formData.get('orderNumber'),
    buyerEmail: formData.get('buyerEmail'),
    acknowledged: formData.get('acknowledged'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message:
        parsed.error.issues[0]?.message ??
        'Check the form and try again.',
    };
  }

  const orderNumber = parsed.data.orderNumber.toUpperCase();
  // Bundle orders unlock one ebook at a time; the panel sends the
  // ebook id and membership is verified against the order below.
  const ebookIdRaw = formData.get('ebookId');
  const ebookId =
    typeof ebookIdRaw === 'string' && ebookIdRaw.trim()
      ? ebookIdRaw.trim()
      : undefined;

  if (ebookId !== undefined && !isUuid(ebookId)) {
    return { status: 'error', message: 'Invalid request.' };
  }
  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);

  const ipLimit = rateLimit(`delivery:ip:${clientKey}`, 20, 10 * 60 * 1000);
  if (!ipLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts. Please try again in a few minutes.',
    };
  }

  const orderLimit = rateLimit(
    `delivery:order:${orderNumber}:${ebookId ?? ''}`,
    5,
    10 * 60 * 1000,
  );
  if (!orderLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts for this order. Please try again later.',
    };
  }

  const lookup = await getOrderByNumber(orderNumber);

  if (lookup.status === 'unconfigured') {
    return { status: 'error', message: 'This is temporarily unavailable. Please try again later, or contact support if the problem continues.' };
  }

  if (lookup.status !== 'ok') {
    return {
      status: 'error',
      message: 'We could not find this order. Check the order number and try again.',
    };
  }

  // Second factor: the order number alone must not let a stranger burn
  // the buyer's one-time download issuance. The email must match the
  // email the order was placed with.
  if (
    lookup.buyer.email.toLowerCase() !==
    parsed.data.buyerEmail.trim().toLowerCase()
  ) {
    return {
      status: 'error',
      message:
        'This email does not match the email used for this order. Enter the checkout email and try again.',
    };
  }

  if (lookup.order.status !== 'paid') {
    return {
      status: 'error',
      message: 'Payment has not been confirmed for this order yet.',
    };
  }

  if (lookup.bundle) {
    if (!ebookId) {
      return {
        status: 'error',
        message: 'Choose which ebook to unlock and try again.',
      };
    }

    const items = await getOrderItems(lookup.order.id);

    if (!items.some((item) => item.ebookId === ebookId)) {
      return {
        status: 'error',
        message: 'This ebook is not part of this order.',
      };
    }
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'error',
      message: 'Downloads are temporarily unavailable. Please try again later, or contact support.',
    };
  }

  const result = await prepareBuyerDelivery(supabase, lookup.order.id, ebookId);

  switch (result.status) {
    case 'ok':
      // Hidden download: the token goes into an httpOnly cookie,
      // never into page HTML or a copyable link.
      await setDownloadCookie(result.purchaseId, result.token, result.expiresAt);
      return {
        status: 'success',
        purchaseId: result.purchaseId,
        expiresAt: result.expiresAt,
      };
    case 'link-already-issued':
      return {
        status: 'link-issued',
        message:
          'Your download was already prepared for this order. Downloads work once and expire in 10 minutes. If it has expired, sign in to My Library to unlock it again, or contact the store owner.',
      };
    case 'preorder-not-released':
      return {
        status: 'error',
        message: `This ebook is pre-booked and will unlock on ${new Date(
          result.releaseAt,
        ).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'Asia/Karachi',
        })}. Please come back on the release date.`,
      };
    case 'not-paid':
      return {
        status: 'error',
        message: 'Payment has not been confirmed for this order yet.',
      };
    case 'missing-source':
      return {
        status: 'error',
        message:
          'This ebook file is not available right now. Please contact the store owner.',
      };
    default:
      return {
        status: 'error',
        message: 'We could not prepare your copy right now. Please try again.',
      };
  }
}
