import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { recordAdminAudit } from '@/backend/audit/service';
import { getConfiguredAppOrigin } from '@/backend/config/env';
import {
  issueDownloadLink,
  revokeActiveDownloadLinks,
} from '@/backend/downloads/service';
import { logError } from '@/backend/lib/logger';
import { ensurePurchaseReady } from '@/backend/orders/fulfillment';

import { emailsMatch } from './validation';

/**
 * The origin magic links point back to: the configured app origin
 * when set. Outside production it falls back to the origin of the
 * current request so local development works without configuration.
 * In production an unset NEXT_PUBLIC_APP_URL refuses (null): falling
 * back to x-forwarded-host would let a spoofed host header point
 * sign-in links at an attacker's domain.
 */
export function resolveAppOrigin(requestHeaders: Headers): string | null {
  const configured = getConfiguredAppOrigin();

  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    logError(
      'Library magic link refused: NEXT_PUBLIC_APP_URL is not set in production',
    );
    return null;
  }

  const host =
    requestHeaders.get('x-forwarded-host') ?? requestHeaders.get('host');

  if (host) {
    const proto =
      requestHeaders.get('x-forwarded-proto') ??
      (host.startsWith('localhost') || host.startsWith('127.0.0.1')
        ? 'http'
        : 'https');
    return `${proto}://${host}`;
  }

  return 'http://localhost:3000';
}

export function libraryMagicLinkRedirect(appOrigin: string): string {
  return `${appOrigin}/auth/callback?next=/library`;
}

/**
 * Sends a Supabase magic sign-in link. Returns only whether Supabase
 * accepted the request; callers must not surface the distinction to
 * the buyer (no account enumeration).
 */
export async function sendLibraryMagicLink(
  supabase: SupabaseClient,
  email: string,
  appOrigin: string,
): Promise<{ ok: boolean }> {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: libraryMagicLinkRedirect(appOrigin),
      shouldCreateUser: true,
    },
  });

  if (error) {
    logError('Library magic link send failed', { code: error.code });
    return { ok: false };
  }

  return { ok: true };
}

export type LibraryOrderOwnership =
  | {
      status: 'ok';
      order: {
        id: string;
        order_number: string;
        status: string;
        ebook_id: string | null;
        bundle_id: string | null;
        buyer_id: string;
      };
    }
  | { status: 'not-found' }
  | { status: 'refunded' }
  | { status: 'not-paid' }
  | { status: 'error' };

/**
 * Ownership gate for every library download: the order must exist,
 * belong to a buyer whose email matches the signed-in session email
 * (case-insensitive), and be paid. A mismatch is reported as
 * not-found so order ids cannot be probed across buyers.
 */
export async function verifyLibraryOrderOwnership(
  serviceClient: SupabaseClient,
  orderId: string,
  sessionEmail: string,
): Promise<LibraryOrderOwnership> {
  const { data: order, error: orderError } = await serviceClient
    .from('orders')
    .select('id,order_number,status,ebook_id,bundle_id,buyer_id')
    .eq('id', orderId)
    .maybeSingle();

  if (orderError) {
    logError('Library: order lookup failed', { code: orderError.code });
    return { status: 'error' };
  }

  if (!order) {
    return { status: 'not-found' };
  }

  const { data: buyer, error: buyerError } = await serviceClient
    .from('buyers')
    .select('email')
    .eq('id', order.buyer_id)
    .maybeSingle();

  if (buyerError) {
    logError('Library: buyer lookup failed', { code: buyerError.code });
    return { status: 'error' };
  }

  if (!buyer || !emailsMatch(buyer.email, sessionEmail)) {
    return { status: 'not-found' };
  }

  if (order.status === 'refunded') {
    return { status: 'refunded' };
  }

  if (order.status !== 'paid') {
    return { status: 'not-paid' };
  }

  return { status: 'ok', order };
}

export type LibraryReissueResult =
  | { status: 'ok'; token: string; expiresAt: string; purchaseId: string }
  | { status: 'preorder-not-released'; releaseAt: string }
  | { status: 'not-found' }
  | { status: 'refunded' }
  | { status: 'not-paid' }
  | { status: 'missing-source' }
  | { status: 'error' };

/**
 * Library reissue: for a signed-in buyer who owns a paid order,
 * ensures the personalized PDF exists (same path as guest delivery),
 * revokes every active link for the purchase, issues a fresh
 * one-time link, stamps the issuance, and audit-logs the reissue
 * under the buyer's auth user id. The watermark acknowledgement is
 * collected by the calling action before this runs.
 */
export async function reissueLibraryDownload(deps: {
  serviceClient: SupabaseClient;
  sessionClient: SupabaseClient;
  userId: string;
  sessionEmail: string;
  orderId: string;
  ebookId: string;
}): Promise<LibraryReissueResult> {
  const { serviceClient, sessionClient, userId, sessionEmail } = deps;

  const ownership = await verifyLibraryOrderOwnership(
    serviceClient,
    deps.orderId,
    sessionEmail,
  );

  if (ownership.status !== 'ok') {
    return ownership;
  }

  // Re-validates paid status, bundle membership, and the per-ebook
  // release guard, then generates the PDF when needed.
  const ensured = await ensurePurchaseReady(
    serviceClient,
    deps.orderId,
    deps.ebookId,
  );

  if (ensured.status !== 'ok') {
    return ensured.status === 'not-paid'
      ? { status: 'not-paid' }
      : ensured;
  }

  const purchase = ensured.purchase;

  const revoked = await revokeActiveDownloadLinks(serviceClient, purchase.id);

  if (!revoked.ok) {
    return { status: 'error' };
  }

  const issued = await issueDownloadLink(serviceClient, {
    purchaseId: purchase.id,
    createdBy: userId,
  });

  if (issued.status !== 'ok') {
    return { status: 'error' };
  }

  // Stamp this issuance. issueDownloadLink already guarantees the
  // flag is non-null (the guest one-time guard); refreshing the
  // timestamp records the latest library issuance.
  const { error: stampError } = await serviceClient
    .from('purchases')
    .update({ download_issued_at: new Date().toISOString() })
    .eq('id', purchase.id);

  if (stampError) {
    logError('Library reissue: issuance stamp failed', {
      code: stampError.code,
    });
  }

  const audit = await recordAdminAudit({
    client: sessionClient,
    serviceClient,
    adminUserId: userId,
    action: 'library.download_reissued',
    entityType: 'purchase',
    entityId: purchase.id,
    metadata: {
      orderId: deps.orderId,
      ebookId: deps.ebookId,
      pdfGenerated: ensured.pdfGenerated,
      expiresAt: issued.expiresAt,
    },
  });

  if (!audit.ok) {
    // Never leave an unaudited link live: revoke it so the buyer can
    // cleanly retry instead of holding a link we cannot account for.
    const compensated = await revokeActiveDownloadLinks(
      serviceClient,
      purchase.id,
    );

    if (!compensated.ok) {
      logError('Library reissue: audit compensation revoke failed', {
        purchaseId: purchase.id,
      });
    }

    return { status: 'error' };
  }

  return {
    status: 'ok',
    token: issued.token,
    expiresAt: issued.expiresAt,
    purchaseId: purchase.id,
  };
}
