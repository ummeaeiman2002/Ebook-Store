// import { NextResponse } from 'next/server';
// 
// import { getWhopWebhookConfig } from '@/backend/config/env';
// import { getClientKey } from '@/backend/http/client-ip';
// import { logError, logWarn } from '@/backend/lib/logger';
// import {
//   processWhopWebhook,
//   verifyWhopSignature,
// } from '@/backend/payments/whop/webhook';
// import { peekRateLimit, rateLimit } from '@/backend/rate-limit/memory';
// import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
// 
// export const runtime = 'nodejs';
// 
// const MAX_BODY_BYTES = 512_000;
// const BAD_SIGNATURE_LIMIT = 20;
// const BAD_SIGNATURE_WINDOW_MS = 10 * 60 * 1000;
// 
// function jsonError(
//   error: string,
//   status: number,
//   retryAfterMs?: number,
// ): NextResponse {
//   const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
// 
//   if (retryAfterMs && retryAfterMs > 0) {
//     headers['Retry-After'] = String(Math.ceil(retryAfterMs / 1000));
//   }
// 
//   return NextResponse.json({ error }, { status, headers });
// }
// 
// export async function POST(request: Request) {
//   const config = getWhopWebhookConfig();
// 
//   if (!config) {
//     logError('Whop webhook: WHOP_WEBHOOK_SECRET is not configured');
//     return jsonError('Webhook is not configured.', 503);
//   }
// 
//   const clientKey = getClientKey(request.headers);
//   const badSignatureKey = `whop-webhook:bad-signature:${clientKey}`;
//   const badSignaturePeek = peekRateLimit(badSignatureKey);
// 
//   if (badSignaturePeek.blocked) {
//     return jsonError(
//       'Too many failed webhook attempts.',
//       429,
//       badSignaturePeek.retryAfterMs,
//     );
//   }
// 
//   const rawBody = await request.text();
// 
//   if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
//     return jsonError('Payload too large.', 413);
//   }
// 
//   if (
//     !verifyWhopSignature({
//       rawBody,
//       headers: request.headers,
//       secret: config.secret,
//       toleranceSeconds: config.toleranceSeconds,
//     })
//   ) {
//     rateLimit(
//       badSignatureKey,
//       BAD_SIGNATURE_LIMIT,
//       BAD_SIGNATURE_WINDOW_MS,
//     );
//     logWarn('Whop webhook: invalid signature rejected');
//     return jsonError('Invalid signature.', 401);
//   }
// 
//   const webhookId = request.headers.get('webhook-id');
// 
//   if (!webhookId) {
//     return jsonError('Missing webhook id.', 400);
//   }
// 
//   let event: unknown;
// 
//   try {
//     event = JSON.parse(rawBody);
//   } catch {
//     return jsonError('Invalid JSON.', 400);
//   }
// 
//   const supabase = createSupabaseServiceRoleClient();
// 
//   if (!supabase) {
//     return jsonError('Store is not configured.', 503);
//   }
// 
//   const result = await processWhopWebhook(supabase, {
//     webhookId,
//     rawEvent: event,
//   });
// 
//   if (result.status === 'ok') {
//     return NextResponse.json(
//       { received: true, action: result.action },
//       { headers: { 'Cache-Control': 'no-store' } },
//     );
//   }
// 
//   if (result.status === 'invalid') {
//     logError('Whop webhook: rejected', { reason: result.reason });
//     return jsonError('Webhook rejected.', 400);
//   }
// 
//   logError('Whop webhook: processing failed', { reason: result.reason });
//   return jsonError('Webhook processing failed.', 500);
// }

export async function POST() {
  return Response.json(
    { error: 'Whop payments are disabled. Use manual payment review.' },
    { status: 410 },
  );
}