'use server';

import { headers } from 'next/headers';
import { z } from 'zod';

import { getClientKey } from '@/backend/http/client-ip';
import {
  isPakistanMarket,
  resolveStoreCurrency,
} from '@/backend/currency/resolver';
import {
  computeDiscountedAmount,
  discountErrorMessage,
  validateDiscountCode,
} from '@/backend/discounts/service';
import { resolveEbookPrice } from '@/features/ebooks/price';
import { createOrder } from '@/backend/orders/service';
import { createOrderSchema } from '@/backend/orders/validation';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type OrderFormState =
  | { status: 'idle' }
  | { status: 'field-error'; fieldErrors: Partial<Record<'ebookId' | 'name' | 'email' | 'mobile', string>> }
  | { status: 'error'; message: string }
  | { status: 'success'; orderNumber: string };

function extractFieldErrors(error: z.ZodError): Partial<Record<'ebookId' | 'name' | 'email' | 'mobile', string>> {
  const fieldErrors: Partial<Record<'ebookId' | 'name' | 'email' | 'mobile', string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && !fieldErrors[field as keyof typeof fieldErrors]) {
      fieldErrors[field as keyof typeof fieldErrors] = issue.message;
    }
  }
  return fieldErrors;
}

export async function createOrderAction(
  _prevState: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const raw = {
    ebookId: formData.get('ebookId'),
    name: formData.get('name'),
    email: formData.get('email'),
    mobile: formData.get('mobile'),
  };

  const parsed = createOrderSchema.safeParse(raw);

  if (!parsed.success) {
    return { status: 'field-error', fieldErrors: extractFieldErrors(parsed.error) };
  }

  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);
  const ipLimit = rateLimit(`order:ip:${clientKey}`, 5, 10 * 60 * 1000);
  // The email bucket is deliberately generous: keyed by a submitted
  // address, a tight limit would let an attacker block a victim's email
  // from ordering. The IP bucket above is the primary throttle.
  const emailLimit = rateLimit(
    `order:email:${parsed.data.email.toLowerCase()}`,
    10,
    30 * 60 * 1000,
  );

  if (!ipLimit.ok || !emailLimit.ok) {
    return {
      status: 'error',
      message: 'Too many order attempts. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return { status: 'error', message: 'Store is not configured.' };
  }

  // Currency is resolved server-side and never taken from the client form.
  // A known non-PK country is always charged in USD (PKR checkout and the
  // manual JazzCash route are Pakistan-only).
  const { currency, country } = await resolveStoreCurrency();

  const discountCode = formData.get('discountCode');
  const result = await createOrder(supabase, {
    ...parsed.data,
    currency,
    discountCode: typeof discountCode === 'string' ? discountCode : null,
  });

  if (result.status === 'discount-invalid') {
    return {
      status: 'error',
      message: discountErrorMessage(result.reason),
    };
  }

  if (result.status === 'not-found') {
    return { status: 'error', message: 'This ebook is not available.' };
  }

  if (result.status === 'unpublished') {
    return { status: 'error', message: 'This ebook is not published yet.' };
  }

  if (result.status === 'currency-unavailable') {
    return {
      status: 'error',
      message: isPakistanMarket(country)
        ? 'This ebook is currently only available in PKR. Switch the store currency to PKR to purchase it.'
        : 'This ebook is not available for purchase in your country yet.',
    };
  }

  if (result.status === 'error') {
    return { status: 'error', message: 'Could not create the order. Please try again.' };
  }

  return { status: 'success', orderNumber: result.order.order_number };
}

export type DiscountPreviewState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | {
      status: 'applied';
      code: string;
      percentOff: number;
      currency: 'PKR' | 'USD';
      amountBefore: number;
      discountAmount: number;
      total: number;
    };

/**
 * Checkout discount preview: validates the code server-side and
 * returns the price breakdown. The order creation re-validates, so
 * this preview is display-only and can never force a discount.
 */
export async function validateDiscountAction(
  _prevState: DiscountPreviewState,
  formData: FormData,
): Promise<DiscountPreviewState> {
  const ebookId = formData.get('ebookId');
  const code = formData.get('discountCode');

  if (typeof ebookId !== 'string' || typeof code !== 'string' || !code.trim()) {
    return { status: 'error', message: 'Enter a discount code first.' };
  }

  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);
  const limit = rateLimit(`discount:ip:${clientKey}`, 20, 10 * 60 * 1000);
  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Too many discount attempts. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return { status: 'error', message: 'Store is not configured.' };
  }

  const { data: ebook, error } = await supabase
    .from('ebooks')
    .select(
      'id,price_pkr,price_usd_cents,release_at,preorder_price_pkr,preorder_price_usd_cents,status',
    )
    .eq('id', ebookId)
    .maybeSingle();

  if (error || !ebook || ebook.status !== 'published') {
    return { status: 'error', message: 'This ebook is not available.' };
  }

  const validation = await validateDiscountCode(supabase, {
    code,
    ebookId: ebook.id,
  });

  if (validation.status !== 'ok') {
    return { status: 'error', message: discountErrorMessage(validation.status) };
  }

  const { currency } = await resolveStoreCurrency();
  const price = resolveEbookPrice(ebook, currency);
  const { discount, total } = computeDiscountedAmount(
    price.amount,
    validation.discount.percent_off,
  );

  return {
    status: 'applied',
    code: validation.discount.code,
    percentOff: validation.discount.percent_off,
    currency: price.currency,
    amountBefore: price.amount,
    discountAmount: discount,
    total,
  };
}
