// import { createHmac } from 'node:crypto';
// 
// import { describe, expect, it } from 'vitest';
// 
// import { verifyWhopSignature } from '@/backend/payments/whop/webhook';
// 
// const secret = 'ws_test_secret';
// const webhookId = 'msg_test_delivery';
// const body = JSON.stringify({
//   id: webhookId,
//   type: 'payment.succeeded',
//   api_version: 'v1',
//   data: { id: 'pay_test' },
// });
// 
// function sign(args: {
//   body?: string;
//   id?: string;
//   timestamp: string;
//   key?: string;
// }): string {
//   return createHmac('sha256', args.key ?? secret)
//     .update(`${args.id ?? webhookId}.${args.timestamp}.${args.body ?? body}`)
//     .digest('base64');
// }
// 
// function headers(args: {
//   id?: string;
//   timestamp: string;
//   signature: string;
// }): Headers {
//   return new Headers({
//     'webhook-id': args.id ?? webhookId,
//     'webhook-timestamp': args.timestamp,
//     'webhook-signature': `v1,${args.signature}`,
//   });
// }
// 
// describe('Whop webhook signature', () => {
//   it('accepts a valid v1 signature', () => {
//     const timestamp = String(Math.floor(Date.now() / 1000));
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: headers({ timestamp, signature: sign({ timestamp }) }),
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(true);
//   });
// 
//   it('accepts any matching signature in a space-separated header', () => {
//     const timestamp = String(Math.floor(Date.now() / 1000));
//     const requestHeaders = new Headers({
//       'webhook-id': webhookId,
//       'webhook-timestamp': timestamp,
//       'webhook-signature': `v1,invalid v1,${sign({ timestamp })}`,
//     });
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: requestHeaders,
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(true);
//   });
// 
//   it('rejects a tampered body, wrong key, and missing headers', () => {
//     const timestamp = String(Math.floor(Date.now() / 1000));
//     const signature = sign({ timestamp });
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: `${body} `,
//         headers: headers({ timestamp, signature }),
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(false);
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: headers({
//           timestamp,
//           signature: sign({ timestamp, key: 'ws_wrong_secret' }),
//         }),
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(false);
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: new Headers(),
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(false);
//   });
// 
//   it('enforces the timestamp window only when a tolerance is configured', () => {
//     const oldTimestamp = String(Math.floor(Date.now() / 1000) - 3600);
//     const signature = sign({ timestamp: oldTimestamp });
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: headers({ timestamp: oldTimestamp, signature }),
//         secret,
//         toleranceSeconds: 300,
//       }),
//     ).toBe(false);
// 
//     expect(
//       verifyWhopSignature({
//         rawBody: body,
//         headers: headers({ timestamp: oldTimestamp, signature }),
//         secret,
//         toleranceSeconds: 0,
//       }),
//     ).toBe(true);
//   });
// });

import { describe, it } from 'vitest';

describe.skip('Whop payments (disabled)', () => {
  it('is disabled in favour of manual payment review', () => {});
});