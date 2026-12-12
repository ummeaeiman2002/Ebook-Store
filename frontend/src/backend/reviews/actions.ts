'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';

import { checkAdminApi } from '@/backend/auth/admin';
import { getClientKey } from '@/backend/http/client-ip';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { isUuid } from '@/backend/lib/uuid';
import { SLUG_REGEX } from '@/features/ebooks/constants';
import {
  reviewInputSchema,
  setReviewStatus,
  submitReview,
} from './service';

export type ReviewFormState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

export async function submitReviewAction(
  _prevState: ReviewFormState,
  formData: FormData,
): Promise<ReviewFormState> {
  const ebookId = formData.get('ebookId');
  const ebookSlug = formData.get('ebookSlug');

  if (!isUuid(ebookId)) {
    return { status: 'error', message: 'This ebook is not available.' };
  }

  const parsed = reviewInputSchema.safeParse({
    orderNumber: formData.get('orderNumber'),
    buyerEmail: formData.get('buyerEmail'),
    rating: formData.get('rating'),
    body: formData.get('body') ?? '',
    displayName: formData.get('displayName') ?? undefined,
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);
  const ipLimit = rateLimit(`review:ip:${clientKey}`, 10, 30 * 60 * 1000);
  const orderLimit = rateLimit(
    `review:order:${parsed.data.orderNumber.trim().toUpperCase()}`,
    5,
    30 * 60 * 1000,
  );

  if (!ipLimit.ok || !orderLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return { status: 'error', message: 'This is temporarily unavailable. Please try again later, or contact support if the problem continues.' };
  }

  const result = await submitReview(supabase, { ...parsed.data, ebookId });

  switch (result.status) {
    case 'ok':
      if (
        typeof ebookSlug === 'string' &&
        ebookSlug.length <= 120 &&
        SLUG_REGEX.test(ebookSlug)
      ) {
        revalidatePath(`/ebooks/${ebookSlug}`);
      }
      return {
        status: 'success',
        message: result.edited
          ? 'Your review was updated. It will appear after the store owner approves it.'
          : 'Thank you. Your review was sent and will appear after the store owner approves it.',
      };
    case 'order-not-found':
    case 'email-mismatch':
      // One generic message: distinct answers would confirm whether an
      // order number exists to anyone probing with guessed numbers.
      return {
        status: 'error',
        message:
          'We could not verify this order. Check the order number and the checkout email, then try again.',
      };
    case 'not-paid':
      return {
        status: 'error',
        message: 'Only buyers with a confirmed payment can review this ebook.',
      };
    case 'wrong-ebook':
      return {
        status: 'error',
        message: 'This order is for a different ebook.',
      };
    default:
      return { status: 'error', message: 'Could not save your review. Please try again.' };
  }
}

export async function moderateReviewAction(formData: FormData): Promise<void> {
  const auth = await checkAdminApi();
  if (!auth.ok) {
    return;
  }

  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return;
  }

  const id = formData.get('id');
  const status = formData.get('status');

  if (!isUuid(id)) {
    return;
  }

  if (status !== 'approved' && status !== 'hidden' && status !== 'pending') {
    return;
  }

  await setReviewStatus(supabase, id, status);
  revalidatePath('/admin/reviews');
}
