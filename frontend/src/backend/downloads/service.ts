import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { logError } from '@/backend/lib/logger';
import { DOWNLOAD_TOKEN_TTL_MS } from './constants';
import { generateDownloadToken, hashDownloadToken } from './tokens';

export type IssueDownloadLinkResult =
  | { status: 'ok'; token: string; expiresAt: string }
  | { status: 'error' };

export async function issueDownloadLink(
  supabase: SupabaseClient,
  args: {
    purchaseId: string;
    createdBy?: string | null;
  },
): Promise<IssueDownloadLinkResult> {
  const token = generateDownloadToken();
  const tokenHash = hashDownloadToken(token);
  const expiresAt = new Date(Date.now() + DOWNLOAD_TOKEN_TTL_MS).toISOString();

  const { error } = await supabase.from('download_links').insert({
    purchase_id: args.purchaseId,
    token_hash: tokenHash,
    expires_at: expiresAt,
    created_by: args.createdBy ?? null,
  });

  if (error) {
    logError('Download link issue failed', { code: error.code });
    return { status: 'error' };
  }

  // Record issuance on the purchase so retention cleanup of expired link
  // rows can never re-enable buyer self-service issuance (constitution §6).
  // The conditional update keeps the first issuance timestamp.
  const { error: flagError } = await supabase
    .from('purchases')
    .update({ download_issued_at: new Date().toISOString() })
    .eq('id', args.purchaseId)
    .is('download_issued_at', null);

  if (flagError) {
    logError('Download link issuance flag failed', { code: flagError.code });

    // Compensating revoke: never leave an active link on a purchase whose
    // issuance flag could not be recorded.
    const revoked = await revokeActiveDownloadLinks(supabase, args.purchaseId);

    if (!revoked.ok) {
      logError('Download link issuance compensation revoke failed', {
        purchaseId: args.purchaseId,
      });
    }

    return { status: 'error' };
  }

  return { status: 'ok', token, expiresAt };
}

/**
 * Revokes every still-active download link across all purchases of an
 * order (bundle orders have one purchase per ebook). Used when an
 * order is refunded.
 */
export async function revokeOrderDownloadLinks(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ ok: boolean }> {
  const { data: purchases, error: purchasesError } = await supabase
    .from('purchases')
    .select('id')
    .eq('order_id', orderId);

  if (purchasesError) {
    logError('Order download link revoke: purchase lookup failed', {
      code: purchasesError.code,
    });
    return { ok: false };
  }

  const purchaseIds = ((purchases ?? []) as { id: string }[]).map(
    (purchase) => purchase.id,
  );

  if (purchaseIds.length === 0) {
    return { ok: true };
  }

  const { error } = await supabase
    .from('download_links')
    .update({ revoked_at: new Date().toISOString() })
    .in('purchase_id', purchaseIds)
    .is('revoked_at', null);

  if (error) {
    logError('Order download link revoke failed', { code: error.code });
    return { ok: false };
  }

  return { ok: true };
}

export async function revokeActiveDownloadLinks(
  supabase: SupabaseClient,
  purchaseId: string,
): Promise<{ ok: boolean }> {
  const { error } = await supabase
    .from('download_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('purchase_id', purchaseId)
    .is('revoked_at', null);

  if (error) {
    logError('Download link revoke failed', { code: error.code });
    return { ok: false };
  }

  return { ok: true };
}
