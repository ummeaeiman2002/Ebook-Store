import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import { downloadCookieName, parseDownloadCookie } from '@/backend/downloads/cookie';
import { getClientKey } from '@/backend/http/client-ip';
import { isCrossOriginRequest } from '@/backend/http/origin';
import { logError } from '@/backend/lib/logger';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const bodySchema = z.object({ purchaseId: z.string().uuid() });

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

function safeFilename(title: string | null): string {
  const cleaned = (title ?? 'ebook')
    .replace(/[^\p{L}\p{N} _-]+/gu, '')
    .trim()
    .slice(0, 80);

  return `${cleaned || 'ebook'}.pdf`;
}

/**
 * Hidden one-time download. The buyer presses "Download PDF"; the
 * form POSTs only the purchase id, and the one-time token arrives
 * in an httpOnly cookie set when the download was unlocked. The
 * token never appears in page HTML, a copyable href, or a redirect:
 * the PDF is streamed straight from private storage as an
 * attachment. All previous protections stay: atomic one-time
 * consumption, 10-minute expiry, download logging, refund
 * revocation (order must still be paid).
 */
export async function POST(request: Request) {
  if (isCrossOriginRequest(request)) {
    return errorResponse('Forbidden', 403);
  }

  let purchaseId: string | null = null;
  const contentType = request.headers.get('content-type') ?? '';

  try {
    if (contentType.includes('application/json')) {
      const parsed = bodySchema.safeParse(await request.json());
      purchaseId = parsed.success ? parsed.data.purchaseId : null;
    } else {
      const form = await request.formData();
      const parsed = bodySchema.safeParse({
        purchaseId: form.get('purchaseId'),
      });
      purchaseId = parsed.success ? parsed.data.purchaseId : null;
    }
  } catch {
    purchaseId = null;
  }

  if (!purchaseId) {
    return errorResponse('Invalid download request.', 400);
  }

  const token = parseDownloadCookie(
    request.headers.get('cookie'),
    purchaseId,
  );

  if (!token || !TOKEN_PATTERN.test(token)) {
    return errorResponse(
      'This download has expired or was already used. Unlock your ebook again from your order page or library.',
      410,
    );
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
    return errorResponse('Downloads are temporarily unavailable. Please try again later.', 503);
  }

  const { data: link, error: linkError } = await supabase
    .from('download_links')
    .select('id,purchase_id,expires_at,revoked_at')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (linkError) {
    logError('Download link lookup failed', { code: linkError.code });
    return errorResponse('Could not validate download.', 500);
  }

  if (!link || link.purchase_id !== purchaseId) {
    return errorResponse('Download not found.', 404);
  }

  if (link.revoked_at) {
    return errorResponse(
      'This download has already been used. Unlock your ebook again from your library.',
      410,
    );
  }

  if (new Date(link.expires_at).getTime() <= Date.now()) {
    return errorResponse(
      'This download has expired. Unlock your ebook again from your library.',
      410,
    );
  }

  const { data: purchase, error: purchaseError } = await supabase
    .from('purchases')
    .select('id,order_id,ebook_id,pdf_path,pdf_status')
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

  // Fetch the file before consuming, so a storage failure does not
  // burn the buyer's one-time download.
  const { data: file, error: fileError } = await supabase.storage
    .from('purchases')
    .download(purchase.pdf_path);

  if (fileError || !file) {
    logError('Download file fetch failed', {
      code: fileError?.statusCode ?? fileError?.name,
    });
    return errorResponse('Could not prepare the download.', 500);
  }

  const { data: ebook } = await supabase
    .from('ebooks')
    .select('title')
    .eq('id', purchase.ebook_id)
    .maybeSingle();

  // One-time use: atomically consume before streaming. Exactly one
  // request wins; repeats get a clear "already used" response.
  const nowIso = new Date().toISOString();
  const { data: consumed, error: consumeError } = await supabase
    .from('download_links')
    .update({
      revoked_at: nowIso,
      last_used_at: nowIso,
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
    return errorResponse('Could not validate download.', 500);
  }

  if (!consumed) {
    return errorResponse(
      'This download has already been used. Unlock your ebook again from your library.',
      410,
    );
  }

  const filename = safeFilename(ebook?.title ?? null);
  const response = new NextResponse(file.stream(), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

  // Clear the one-time cookie so nothing reusable stays in the browser.
  response.cookies.set(downloadCookieName(purchaseId), '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/downloads',
    maxAge: 0,
  });

  return response;
}
