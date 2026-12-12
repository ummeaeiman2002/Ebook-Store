'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getClientKey } from '@/backend/http/client-ip';
import { orderNumberSchema } from '@/backend/orders/validation';
import { ensurePolarCheckoutForOrder } from '@/backend/payments/polar/checkout';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type PolarPaymentState =
  | { status: 'idle' }
  | { status: 'error'; message: string };

/**
 * Starts a Polar hosted checkout for a pending USD order and redirects the
 * buyer to it. Card details are entered on Polar's page only; this store
 * never sees them. The order becomes paid solely via the verified webhook.
 */
export async function startPolarPaymentAction(
  _prevState: PolarPaymentState,
  formData: FormData,
): Promise<PolarPaymentState> {
  const parsed = orderNumberSchema.safeParse(formData.get('orderNumber'));

  if (!parsed.success) {
    return { status: 'error', message: 'Invalid order number.' };
  }

  const orderNumber = parsed.data.toUpperCase();
  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);

  const ipLimit = rateLimit(`polar-pay:ip:${clientKey}`, 20, 10 * 60 * 1000);
  if (!ipLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts. Please try again in a few minutes.',
    };
  }

  const orderLimit = rateLimit(
    `polar-pay:order:${orderNumber}`,
    10,
    10 * 60 * 1000,
  );
  if (!orderLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts for this order. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'error',
      message: 'Card payment is temporarily unavailable. Please try again later, or contact support.',
    };
  }

  const result = await ensurePolarCheckoutForOrder(supabase, orderNumber);

  switch (result.status) {
    case 'ok':
      redirect(result.checkoutUrl);
    case 'unconfigured':
      return {
        status: 'error',
        message: 'Card payment is temporarily unavailable. Please try again later.',
      };
    case 'not-found':
      return {
        status: 'error',
        message: 'We could not find this order.',
      };
    case 'unavailable':
      return {
        status: 'error',
        message:
          'This ebook is temporarily unavailable, so payment cannot be taken right now. Please contact the store owner.',
      };
    case 'not-payable':
      return {
        status: 'error',
        message:
          'This order is not awaiting card payment. If you already paid, refresh the order page.',
      };
    default:
      return {
        status: 'error',
        message: 'Could not start checkout. Please try again.',
      };
  }
}
