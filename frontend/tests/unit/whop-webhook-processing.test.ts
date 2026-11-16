// import type { SupabaseClient } from '@supabase/supabase-js';
// import { describe, expect, it } from 'vitest';
// 
// import { processWhopWebhook } from '@/backend/payments/whop/webhook';
// 
// type FakeOrder = {
//   id: string;
//   order_number: string;
//   status: string;
//   amount_pkr: number | null;
//   amount_usd_cents: number | null;
//   currency: string;
//   whop_checkout_configuration_id: string | null;
//   whop_payment_id: string | null;
//   paid_at: string | null;
//   refunded_at?: string | null;
// };
// 
// type FakeEvent = Record<string, unknown>;
// 
// function baseOrder(overrides: Partial<FakeOrder> = {}): FakeOrder {
//   return {
//     id: 'order-1',
//     order_number: 'EB-0001',
//     status: 'pending_payment',
//     amount_pkr: 1500,
//     amount_usd_cents: null,
//     currency: 'PKR',
//     whop_checkout_configuration_id: 'ch_1',
//     whop_payment_id: null,
//     paid_at: null,
//     ...overrides,
//   };
// }
// 
// function baseUsdOrder(overrides: Partial<FakeOrder> = {}): FakeOrder {
//   return baseOrder({
//     amount_pkr: null,
//     amount_usd_cents: 499,
//     currency: 'USD',
//     ...overrides,
//   });
// }
// 
// function fakeSupabase(order: FakeOrder, events: FakeEvent[] = []) {
//   const client = {
//     from(table: string) {
//       const filters: Record<string, unknown> = {};
//       let update: Record<string, unknown> | null = null;
// 
//       const builder = {
//         select() {
//           return builder;
//         },
//         eq(column: string, value: unknown) {
//           filters[column] = value;
//           return builder;
//         },
//         update(values: Record<string, unknown>) {
//           update = values;
//           return builder;
//         },
//         async maybeSingle() {
//           if (table !== 'orders') {
//             return { data: null, error: null };
//           }
// 
//           const matches = Object.entries(filters).every(
//             ([key, value]) => order[key as keyof FakeOrder] === value,
//           );
// 
//           if (!matches) {
//             return { data: null, error: null };
//           }
// 
//           if (update) {
//             Object.assign(order, update);
//             return { data: { id: order.id }, error: null };
//           }
// 
//           return { data: { ...order }, error: null };
//         },
//         async upsert(row: FakeEvent) {
//           events.push(row);
//           return { error: null };
//         },
//       };
// 
//       return builder;
//     },
//   };
// 
//   return client as unknown as SupabaseClient;
// }
// 
// function paymentEvent(overrides: {
//   webhookId?: string;
//   paymentId?: string;
//   amount?: number;
//   status?: string;
//   configId?: string;
//   currency?: string;
// } = {}) {
//   const webhookId = overrides.webhookId ?? 'msg_payment_1';
// 
//   return {
//     id: webhookId,
//     type: 'payment.succeeded',
//     api_version: 'v1',
//     data: {
//       id: overrides.paymentId ?? 'pay_1',
//       status: overrides.status ?? 'paid',
//       substatus: 'succeeded',
//       currency: overrides.currency ?? 'pkr',
//       subtotal: overrides.amount ?? 1500,
//       total: overrides.amount ?? 1500,
//       paid_at: '2026-01-01T12:00:00.000Z',
//       checkout_configuration_id: overrides.configId ?? 'ch_1',
//       metadata: {
//         order_id: 'order-1',
//         order_number: 'EB-0001',
//       },
//     },
//   };
// }
// 
// function refundEvent(overrides: {
//   webhookId?: string;
//   refundId?: string;
//   paymentId?: string;
//   amount?: number;
//   status?: string;
//   type?: string;
//   currency?: string;
// } = {}) {
//   const webhookId = overrides.webhookId ?? 'msg_refund_1';
// 
//   return {
//     id: webhookId,
//     type: overrides.type ?? 'refund.created',
//     api_version: 'v1',
//     data: {
//       id: overrides.refundId ?? 'rf_1',
//       amount: overrides.amount ?? 1500,
//       currency: overrides.currency ?? 'pkr',
//       status: overrides.status ?? 'succeeded',
//       created_at: '2026-01-02T12:00:00.000Z',
//       payment: { id: overrides.paymentId ?? 'pay_1' },
//     },
//   };
// }
// 
// describe('Whop webhook payment processing', () => {
//   it('marks a pending order paid and treats a replay as a duplicate', async () => {
//     const order = baseOrder();
//     const events: FakeEvent[] = [];
//     const supabase = fakeSupabase(order, events);
// 
//     const first = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent(),
//     });
// 
//     expect(first).toEqual({ status: 'ok', action: 'paid' });
//     expect(order.status).toBe('paid');
//     expect(order.whop_payment_id).toBe('pay_1');
//     expect(order.paid_at).toBe('2026-01-01T12:00:00.000Z');
//     expect(events).toHaveLength(1);
// 
//     const replay = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_2',
//       rawEvent: paymentEvent({ webhookId: 'msg_payment_2' }),
//     });
// 
//     expect(replay).toEqual({ status: 'ok', action: 'duplicate' });
//   });
// 
//   it('rejects an amount mismatch without marking the order paid', async () => {
//     const order = baseOrder();
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent({ amount: 1400 }),
//     });
// 
//     expect(result).toEqual({ status: 'invalid', reason: 'amount mismatch' });
//     expect(order.status).toBe('pending_payment');
//     expect(order.whop_payment_id).toBeNull();
//   });
// 
//   it('rejects a checkout configuration mismatch', async () => {
//     const order = baseOrder();
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent({ configId: 'ch_other' }),
//     });
// 
//     expect(result).toEqual({
//       status: 'invalid',
//       reason: 'checkout configuration mismatch',
//     });
//   });
// 
//   it('rejects a payment sent in the wrong currency for the order', async () => {
//     const order = baseOrder();
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent({ currency: 'usd', amount: 1500 }),
//     });
// 
//     expect(result).toEqual({
//       status: 'invalid',
//       reason: 'order currency mismatch',
//     });
//     expect(order.status).toBe('pending_payment');
//   });
// });
// 
// describe('Whop webhook USD order processing', () => {
//   it('marks a USD order paid when the cents snapshot matches', async () => {
//     const order = baseUsdOrder();
//     const events: FakeEvent[] = [];
//     const supabase = fakeSupabase(order, events);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent({ currency: 'usd', amount: 4.99 }),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'paid' });
//     expect(order.status).toBe('paid');
//     expect(order.whop_payment_id).toBe('pay_1');
//   });
// 
//   it('rejects a USD amount that does not match the snapshot', async () => {
//     const order = baseUsdOrder();
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: paymentEvent({ currency: 'usd', amount: 5.99 }),
//     });
// 
//     expect(result).toEqual({ status: 'invalid', reason: 'amount mismatch' });
//     expect(order.status).toBe('pending_payment');
//   });
// 
//   it('rejects an underpaid USD checkout', async () => {
//     const order = baseUsdOrder();
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_payment_1',
//       rawEvent: {
//         ...paymentEvent({ currency: 'usd', amount: 4.99 }),
//         data: {
//           ...paymentEvent({ currency: 'usd', amount: 4.99 }).data,
//           subtotal: 4.99,
//           total: 3.99,
//         },
//       },
//     });
// 
//     expect(result).toEqual({ status: 'invalid', reason: 'underpayment' });
//   });
// 
//   it('marks a full USD refund refunded and records cents', async () => {
//     const order = baseUsdOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const events: FakeEvent[] = [];
//     const supabase = fakeSupabase(order, events);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ currency: 'usd', amount: 4.99 }),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'refunded' });
//     expect(order.status).toBe('refunded');
//     expect(events[0]).toMatchObject({
//       event_type: 'refund.created',
//       refund_id: 'rf_1',
//       currency: 'USD',
//       amount_usd_cents: 499,
//     });
//     expect(events[0].amount_pkr).toBeUndefined();
//   });
// 
//   it('rejects a USD refund event against a PKR order', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ currency: 'usd', amount: 4.99 }),
//     });
// 
//     expect(result).toEqual({
//       status: 'invalid',
//       reason: 'order currency mismatch',
//     });
//     expect(order.status).toBe('paid');
//   });
// 
//   it('keeps a USD order paid for a partial refund', async () => {
//     const order = baseUsdOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ currency: 'usd', amount: 1 }),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'ignored' });
//     expect(order.status).toBe('paid');
//   });
// });
// 
// describe('Whop webhook refund processing', () => {
//   it('marks the order refunded for a verified full refund', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const events: FakeEvent[] = [];
//     const supabase = fakeSupabase(order, events);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent(),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'refunded' });
//     expect(order.status).toBe('refunded');
//     expect(order.refunded_at).toBe('2026-01-02T12:00:00.000Z');
//     expect(events[0]).toMatchObject({
//       event_type: 'refund.created',
//       refund_id: 'rf_1',
//       amount_pkr: 1500,
//     });
//   });
// 
//   it('keeps the order paid for a partial refund', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ amount: 500 }),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'ignored' });
//     expect(order.status).toBe('paid');
//     expect(order.refunded_at).toBeUndefined();
//   });
// 
//   it('records but does not apply a pending refund', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const events: FakeEvent[] = [];
//     const supabase = fakeSupabase(order, events);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ status: 'pending' }),
//     });
// 
//     expect(result).toEqual({ status: 'ok', action: 'ignored' });
//     expect(order.status).toBe('paid');
//     expect(events).toHaveLength(1);
//   });
// 
//   it('treats a replayed full refund as a duplicate', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const supabase = fakeSupabase(order);
// 
//     await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent(),
//     });
// 
//     const replay = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_2',
//       rawEvent: refundEvent({
//         webhookId: 'msg_refund_2',
//         type: 'refund.updated',
//       }),
//     });
// 
//     expect(replay).toEqual({ status: 'ok', action: 'duplicate' });
//   });
// 
//   it('rejects an unknown refund payment', async () => {
//     const order = baseOrder({
//       status: 'paid',
//       whop_payment_id: 'pay_1',
//       paid_at: '2026-01-01T12:00:00.000Z',
//     });
//     const supabase = fakeSupabase(order);
// 
//     const result = await processWhopWebhook(supabase, {
//       webhookId: 'msg_refund_1',
//       rawEvent: refundEvent({ paymentId: 'pay_unknown' }),
//     });
// 
//     expect(result).toEqual({ status: 'invalid', reason: 'refund order not found' });
//     expect(order.status).toBe('paid');
//   });
// });

import { describe, it } from 'vitest';

describe.skip('Whop payments (disabled)', () => {
  it('is disabled in favour of manual payment review', () => {});
});