'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { getAuthUser } from '@/backend/auth/admin';
import { setDownloadCookie } from '@/backend/downloads/cookie';
import { getClientKey } from '@/backend/http/client-ip';
import {
  reissueLibraryDownload,
  resolveAppOrigin,
  sendLibraryMagicLink,
  verifyLibraryOrderOwnership,
} from '@/backend/library/service';
import {
  libraryDownloadSchema,
  magicLinkSchema,
} from '@/backend/library/validation';
import { prepareBuyerDelivery } from '@/backend/orders/fulfillment';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type MagicLinkState =
  | { status: 'idle' }
  | { status: 'sent'; message: string }
  | { status: 'error'; message: string };

const MAGIC_LINK_SENT_MESSAGE =
  'If this email has orders, a sign-in link is on its way. Check your inbox (and spam folder) and open the link to enter your library.';

/**
 * Requests a library magic link. The response is deliberately
 * identical whether or not the email has orders (and whether or not
 * Supabase accepted the send), so the form cannot be used to probe
 * which emails bought from the store.
 */
export async function requestMagicLinkAction(
  _prevState: MagicLinkState,
  formData: FormData,
): Promise<MagicLinkState> {
  const parsed = magicLinkSchema.safeParse({
    email: formData.get('email'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Enter a valid email address.',
    };
  }

  const email = parsed.data.email.trim().toLowerCase();
  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);

  const ipLimit = rateLimit(
    `library-login:ip:${clientKey}`,
    5,
    30 * 60 * 1000,
  );
  const emailLimit = rateLimit(
    `library-login:email:${email}`,
    3,
    30 * 60 * 1000,
  );

  if (!ipLimit.ok || !emailLimit.ok) {
    return {
      status: 'error',
      message: 'Too many sign-in link requests. Please try again later.',
    };
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return {
      status: 'error',
      message: 'Sign-in is not available right now. Please try again later.',
    };
  }

  const appOrigin = resolveAppOrigin(requestHeaders);

  if (!appOrigin) {
    // Generic message: never reveal the missing configuration.
    return {
      status: 'error',
      message: 'Sign-in is not available right now. Please try again later.',
    };
  }

  await sendLibraryMagicLink(supabase, email, appOrigin);

  return { status: 'sent', message: MAGIC_LINK_SENT_MESSAGE };
}

export async function signOutLibraryAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();

  if (supabase) {
    await supabase.auth.signOut();
  }

  redirect('/library/login');
}

export type LibraryDownloadState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; purchaseId: string; expiresAt: string };

type LibraryDownloadContext =
  | {
      status: 'ok';
      userId: string;
      sessionEmail: string;
      orderId: string;
      ebookId: string;
    }
  | { status: 'error'; message: string };

const SESSION_EXPIRED_MESSAGE =
  'Your session has expired. Sign in again to continue.';
const ORDER_NOT_IN_LIBRARY_MESSAGE =
  'We could not find this order in your library.';

async function prepareLibraryDownload(
  formData: FormData,
): Promise<LibraryDownloadContext> {
  const user = await getAuthUser();

  if (!user?.email) {
    return { status: 'error', message: SESSION_EXPIRED_MESSAGE };
  }

  // Unchecked checkboxes submit nothing; normalize nulls to '' so
  // validation reports the friendly field messages instead of a raw
  // type error.
  const parsed = libraryDownloadSchema.safeParse({
    orderId: formData.get('orderId') ?? '',
    ebookId: formData.get('ebookId') ?? '',
    acknowledged: formData.get('acknowledged') ?? '',
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: parsed.error.issues[0]?.message ?? 'Check the form and try again.',
    };
  }

  const userLimit = rateLimit(
    `library-download:user:${user.id}`,
    10,
    24 * 60 * 60 * 1000,
  );

  if (!userLimit.ok) {
    return {
      status: 'error',
      message:
        'You have reached today\u2019s download limit. Please try again tomorrow.',
    };
  }

  return {
    status: 'ok',
    userId: user.id,
    sessionEmail: user.email,
    orderId: parsed.data.orderId,
    ebookId: parsed.data.ebookId,
  };
}

/**
 * Per-purchase daily cap, counted only after ownership is verified
 * so one buyer cannot burn another buyer's bucket by submitting
 * foreign order ids.
 */
function purchaseRateLimited(orderId: string, ebookId: string): boolean {
  const limit = rateLimit(
    `library-download:purchase:${orderId}:${ebookId}`,
    3,
    24 * 60 * 60 * 1000,
  );

  return !limit.ok;
}

const PURCHASE_LIMIT_MESSAGE =
  'You have reached today\u2019s download limit for this ebook. Please try again tomorrow.';

function preorderMessage(releaseAt: string): string {
  return `This ebook is pre-booked and will unlock on ${new Date(
    releaseAt,
  ).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Karachi',
  })}. Please come back on the release date.`;
}

/**
 * First unlock from the library: the same one-time issuance as the
 * guest order page, with the session email standing in for the
 * order-number + email second factor.
 */
export async function unlockLibraryDownloadAction(
  _prevState: LibraryDownloadState,
  formData: FormData,
): Promise<LibraryDownloadState> {
  const context = await prepareLibraryDownload(formData);

  if (context.status !== 'ok') {
    return context;
  }

  const serviceClient = createSupabaseServiceRoleClient();

  if (!serviceClient) {
    return {
      status: 'error',
      message: 'Downloads are temporarily unavailable. Please try again later, or contact support.',
    };
  }

  const ownership = await verifyLibraryOrderOwnership(
    serviceClient,
    context.orderId,
    context.sessionEmail,
  );

  if (ownership.status === 'refunded') {
    return {
      status: 'error',
      message:
        'This order was refunded, so its download links have been revoked.',
    };
  }

  if (ownership.status === 'not-paid') {
    return {
      status: 'error',
      message: 'Payment has not been confirmed for this order yet.',
    };
  }

  if (ownership.status !== 'ok') {
    return { status: 'error', message: ORDER_NOT_IN_LIBRARY_MESSAGE };
  }

  if (purchaseRateLimited(context.orderId, context.ebookId)) {
    return { status: 'error', message: PURCHASE_LIMIT_MESSAGE };
  }

  const result = await prepareBuyerDelivery(
    serviceClient,
    context.orderId,
    context.ebookId,
  );

  switch (result.status) {
    case 'ok':
      // Hidden download: token in an httpOnly cookie, button only.
      await setDownloadCookie(result.purchaseId, result.token, result.expiresAt);
      return {
        status: 'success',
        purchaseId: result.purchaseId,
        expiresAt: result.expiresAt,
      };
    case 'link-already-issued':
      return {
        status: 'error',
        message:
          'A download link was already issued for this ebook. Use \u201cRequest new download\u201d to prepare a fresh one.',
      };
    case 'preorder-not-released':
      return { status: 'error', message: preorderMessage(result.releaseAt) };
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
    case 'not-found':
      return { status: 'error', message: ORDER_NOT_IN_LIBRARY_MESSAGE };
    default:
      return {
        status: 'error',
        message: 'We could not prepare your copy right now. Please try again.',
      };
  }
}

/**
 * Fresh link from the library: revokes the previous link and issues
 * a new one-time link under session ownership checks, rate limits,
 * and an audit entry.
 */
export async function requestLibraryDownloadAction(
  _prevState: LibraryDownloadState,
  formData: FormData,
): Promise<LibraryDownloadState> {
  const context = await prepareLibraryDownload(formData);

  if (context.status !== 'ok') {
    return context;
  }

  const serviceClient = createSupabaseServiceRoleClient();
  const sessionClient = await createSupabaseServerClient();

  if (!serviceClient || !sessionClient) {
    return {
      status: 'error',
      message: 'Downloads are temporarily unavailable. Please try again later, or contact support.',
    };
  }

  // Ownership pre-check so the per-purchase cap below only counts
  // the owner's own requests; the service re-verifies ownership
  // before issuing (defense in depth).
  const ownership = await verifyLibraryOrderOwnership(
    serviceClient,
    context.orderId,
    context.sessionEmail,
  );

  if (ownership.status === 'refunded') {
    return {
      status: 'error',
      message:
        'This order was refunded, so its download links have been revoked.',
    };
  }

  if (ownership.status === 'not-paid') {
    return {
      status: 'error',
      message: 'Payment has not been confirmed for this order yet.',
    };
  }

  if (ownership.status !== 'ok') {
    return { status: 'error', message: ORDER_NOT_IN_LIBRARY_MESSAGE };
  }

  if (purchaseRateLimited(context.orderId, context.ebookId)) {
    return { status: 'error', message: PURCHASE_LIMIT_MESSAGE };
  }

  const result = await reissueLibraryDownload({
    serviceClient,
    sessionClient,
    userId: context.userId,
    sessionEmail: context.sessionEmail,
    orderId: context.orderId,
    ebookId: context.ebookId,
  });

  switch (result.status) {
    case 'ok':
      // Hidden download: token in an httpOnly cookie, button only.
      await setDownloadCookie(result.purchaseId, result.token, result.expiresAt);
      return {
        status: 'success',
        purchaseId: result.purchaseId,
        expiresAt: result.expiresAt,
      };
    case 'preorder-not-released':
      return { status: 'error', message: preorderMessage(result.releaseAt) };
    case 'refunded':
      return {
        status: 'error',
        message:
          'This order was refunded, so its download links have been revoked.',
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
    case 'not-found':
      return { status: 'error', message: ORDER_NOT_IN_LIBRARY_MESSAGE };
    default:
      return {
        status: 'error',
        message: 'We could not prepare your copy right now. Please try again.',
      };
  }
}
