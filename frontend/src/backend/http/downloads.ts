import { createHash } from 'crypto';
import { NextResponse } from 'next/server';

import { getClientKey } from '@/backend/http/client-ip';
import { logError } from '@/backend/lib/logger';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function errorResponse(
  error: string,
  status: number,
  retryAfterMs?: number,
): NextResponse {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };

  if (retryAfterMs && retryAfterMs > 0) {
    headers['Retry-After'] = String(Math.ceil(retryAfterMs / 1000));
  }

  return NextResponse.json({ error }, { status, headers });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;

  if (!TOKEN_PATTERN.test(token)) {
    return errorResponse('Invalid link.', 400);
  }

  const clientKey = getClientKey(request.headers);
  const ipLimit = rateLimit(`download:ip:${clientKey}`, 30, 10 * 60 * 1000);

  if (!ipLimit.ok) {
    return errorResponse(
      'Too many download attempts. Please try again later.',
      429,
      ipLimit.retryAfterMs,
    );
  }

  const tokenHash = hashToken(token);
  const tokenLimit = rateLimit(`download:token:${tokenHash}`, 10, 10 * 60 * 1000);

  if (!tokenLimit.ok) {
    return errorResponse(
      'Too many download attempts. Please try again later.',
      429,
      tokenLimit.retryAfterMs,
    );
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return errorResponse('Store not configured.', 503);
  }

  const { data: link, error: linkError } = await supabase
    .from('download_links')
    .select('id,purchase_id,expires_at,revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (linkError) {
    logError('Download link lookup failed', { code: linkError.code });
    return errorResponse('Could not validate link.', 500);
  }

  if (!link) {
    return errorResponse('Link not found.', 404);
  }

  if (link.revoked_at) {
    return errorResponse(
      'This link has already been used. Contact the store owner for a new one.',
      410,
    );
  }

  if (new Date(link.expires_at).getTime() <= Date.now()) {
    return errorResponse(
      'This link has expired. Contact the store owner for a new one.',
      410,
    );
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from('purchases')
    .select('id,order_id,pdf_path,pdf_status')
    .eq('id', link.purchase_id)
    .maybeSingle();

  if (purchaseError) {
    logError('Purchase lookup failed', { code: purchaseError.code });
    return errorResponse('Could not validate purchase.', 500);
  }

  if (!purchase || !purchase.pdf_path || purchase.pdf_status !== 'ready') {
    return errorResponse('Download is not ready.', 409);
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('status')
    .eq('id', purchase.order_id)
    .maybeSingle();

  if (orderError) {
    logError('Download order lookup failed', { code: orderError.code });
    return errorResponse('Could not validate purchase.', 500);
  }

  if (order?.status !== 'paid') {
    return errorResponse('Download is not available.', 403);
  }

  const { data: signedUrlData, error: signedUrlError } = await supabase.storage
    .from('purchases')
    .createSignedUrl(purchase.pdf_path, 60);

  if (signedUrlError || !signedUrlData?.signedUrl) {
    logError('Signed URL failed', {
      code: signedUrlError?.statusCode ?? signedUrlError?.name,
    });
    return errorResponse('Could not create download link.', 500);
  }

  // One-time use: atomically consume the link before redirecting. The
  // conditional update wins for exactly one request; concurrent or repeat
  // uses get a clear "already used" response instead of a fresh URL.
  const nowIso = new Date().toISOString();
  const { data: consumed, error: consumeError } = await supabase
    .from('download_links')
    .update({
      revoked_at: nowIso,
      last_used_at: nowIso,
      // Download activity log (admin-visible): when the file was
      // actually downloaded and from where, so suspicious patterns
      // (e.g. a link used from an unexpected network) are visible.
      downloaded_at: nowIso,
      downloaded_ip: clientKey === 'unknown' ? null : clientKey,
      downloaded_user_agent:
        request.headers.get('user-agent')?.slice(0, 300) ?? null,
    })
    .eq('id', link.id)
    .is('revoked_at', null)
    .select('id')
    .maybeSingle();

  if (consumeError) {
    logError('Download link consume failed', { code: consumeError.code });
    return errorResponse('Could not validate link.', 500);
  }

  if (!consumed) {
    return errorResponse(
      'This link has already been used. Contact the store owner for a new one.',
      410,
    );
  }

  const response = NextResponse.redirect(signedUrlData.signedUrl, 302);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
