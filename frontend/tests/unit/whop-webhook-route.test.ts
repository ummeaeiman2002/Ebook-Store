// import { createHmac } from 'crypto';
// import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// 
// const SECRET = 'whsec-route-test-secret';
// 
// const originalEnv = { ...process.env };
// 
// function whopRequest(
//   body: string,
//   headers: Record<string, string>,
// ): Request {
//   return new Request('https://example.com/api/payments/whop', {
//     method: 'POST',
//     body,
//     headers,
//   });
// }
// 
// function signedRequest(
//   body: string,
//   ip: string,
//   webhookId = 'msg_route_1',
// ): Request {
//   const timestamp = String(Math.floor(Date.now() / 1000));
//   const signature = createHmac('sha256', SECRET)
//     .update(`${webhookId}.${timestamp}.${body}`)
//     .digest('base64');
// 
//   return whopRequest(body, {
//     'content-type': 'application/json',
//     'webhook-id': webhookId,
//     'webhook-timestamp': timestamp,
//     'webhook-signature': `v1,${signature}`,
//     'x-forwarded-for': ip,
//   });
// }
// 
// function unsignedRequest(body: string, ip: string): Request {
//   return whopRequest(body, {
//     'content-type': 'application/json',
//     'webhook-id': 'msg_route_1',
//     'webhook-timestamp': String(Math.floor(Date.now() / 1000)),
//     'webhook-signature': 'v1,invalid-signature-value',
//     'x-forwarded-for': ip,
//   });
// }
// 
// async function importHandler() {
//   vi.resetModules();
//   const whopModule = await import('@/backend/http/whop');
//   return whopModule.POST;
// }
// 
// beforeEach(() => {
//   process.env.WHOP_WEBHOOK_SECRET = SECRET;
//   delete process.env.WHOP_WEBHOOK_TOLERANCE_SECONDS;
//   delete process.env.SUPABASE_SERVICE_ROLE_KEY;
//   delete process.env.NEXT_PUBLIC_SUPABASE_URL;
// });
// 
// afterEach(() => {
//   for (const key of Object.keys(originalEnv)) {
//     process.env[key] = originalEnv[key];
//   }
//   for (const key of Object.keys(process.env)) {
//     if (!(key in originalEnv)) {
//       delete process.env[key];
//     }
//   }
// });
// 
// describe('POST /api/payments/whop bad-signature throttling', () => {
//   it('rejects an invalid signature with 401', async () => {
//     const POST = await importHandler();
// 
//     const response = await POST(
//       unsignedRequest('{"id":"msg_route_1"}', '203.0.113.10'),
//     );
// 
//     expect(response.status).toBe(401);
//     await expect(response.json()).resolves.toEqual({ error: 'Invalid signature.' });
//   });
// 
//   it('throttles repeated invalid signatures from one client', async () => {
//     const POST = await importHandler();
//     const body = '{"id":"msg_route_1"}';
// 
//     for (let i = 0; i < 20; i += 1) {
//       const response = await POST(unsignedRequest(body, '203.0.113.11'));
//       expect(response.status).toBe(401);
//     }
// 
//     const throttled = await POST(unsignedRequest(body, '203.0.113.11'));
// 
//     expect(throttled.status).toBe(429);
//     expect(throttled.headers.get('retry-after')).toBeTruthy();
//     await expect(throttled.json()).resolves.toEqual({
//       error: 'Too many failed webhook attempts.',
//     });
//   });
// 
//   it('still accepts a correctly signed webhook after failures from another client', async () => {
//     const POST = await importHandler();
//     const body = JSON.stringify({
//       id: 'msg_route_2',
//       type: 'payment.succeeded',
//       api_version: 'v1',
//       data: { id: 'pay_route_2', status: 'paid' },
//     });
// 
//     const attacker = await POST(
//       unsignedRequest('{"id":"msg_route_2"}', '203.0.113.12'),
//     );
//     expect(attacker.status).toBe(401);
// 
//     const legitimate = await POST(signedRequest(body, '198.51.100.7', 'msg_route_2'));
// 
//     // Signature verification passed; the store is simply not configured in
//     // this environment, which proves the request got past verification.
//     expect(legitimate.status).toBe(503);
//     await expect(legitimate.json()).resolves.toEqual({
//       error: 'Store is not configured.',
//     });
//   });
// 
//   it('blocks even correctly signed deliveries once the failure budget is spent', async () => {
//     const POST = await importHandler();
//     const body = '{"id":"msg_route_3"}';
// 
//     for (let i = 0; i < 20; i += 1) {
//       await POST(unsignedRequest(body, '203.0.113.13'));
//     }
// 
//     const signed = signedRequest(body, '203.0.113.13', 'msg_route_3');
// 
//     // Same client exhausted its invalid-signature budget; the pre-check
//     // rejects before spending HMAC work.
//     const response = await POST(signed);
// 
//     expect(response.status).toBe(429);
//   });
// });

import { describe, it } from 'vitest';

describe.skip('Whop payments (disabled)', () => {
  it('is disabled in favour of manual payment review', () => {});
});