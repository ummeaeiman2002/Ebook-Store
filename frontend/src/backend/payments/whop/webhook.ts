// import 'server-only';
// 
// import { createHmac, timingSafeEqual } from 'crypto';
// 
// import type { SupabaseClient } from '@supabase/supabase-js';
// import { z } from 'zod';
// 
// import { logError } from '@/backend/lib/logger';
// import type { OrderStatus, StoreCurrency } from '@/types/domain';
// 
// const envelopeSchema = z.object({
//   id: z.string().min(1).max(200),
//   type: z.string().min(1).max(100),
//   api_version: z.string().min(1).max(20).optional(),
//   data: z.unknown(),
// });
// 
// const paymentSchema = z.object({
//   id: z.string().min(1).max(200),
//   status: z.string().nullable().optional(),
//   substatus: z.string().nullable().optional(),
//   currency: z.string().min(1).max(10),
//   total: z.number().finite().nullable().optional(),
//   subtotal: z.number().finite().nullable().optional(),
//   paid_at: z.string().nullable().optional(),
//   metadata: z.record(z.string(), z.unknown()).nullable().optional(),
//   checkout_configuration_id: z.string().nullable().optional(),
// });
// 
// const refundSchema = z.object({
//   id: z.string().min(1).max(200),
//   amount: z.number().finite(),
//   currency: z.string().min(1).max(10),
//   status: z.string().min(1).max(50),
//   created_at: z.string().optional(),
//   payment: z
//     .object({
//       id: z.string().min(1).max(200),
//     })
//     .nullable()
//     .optional(),
//   payment_id: z.string().min(1).max(200).optional(),
// });
// 
// type PaymentRow = {
//   id: string;
//   order_number: string;
//   status: OrderStatus;
//   amount_pkr: number | null;
//   amount_usd_cents: number | null;
//   currency: string;
//   whop_checkout_configuration_id: string | null;
//   whop_payment_id: string | null;
// };
// 
// type RefundOrderRow = {
//   id: string;
//   status: OrderStatus;
//   amount_pkr: number | null;
//   amount_usd_cents: number | null;
//   currency: string;
//   whop_payment_id: string | null;
// };
// 
// export type WhopWebhookResult =
//   | { status: 'ok'; action: 'paid' | 'refunded' | 'duplicate' | 'ignored' }
//   | { status: 'invalid'; reason: string }
//   | { status: 'error'; reason: string };
// 
// function safeEqualBase64(expected: string, provided: string): boolean {
//   const a = Buffer.from(expected);
//   const b = Buffer.from(provided);
// 
//   return a.length === b.length && timingSafeEqual(a, b);
// }
// 
// export function verifyWhopSignature(args: {
//   rawBody: string;
//   headers: Headers;
//   secret: string;
//   toleranceSeconds: number;
// }): boolean {
//   const webhookId = args.headers.get('webhook-id');
//   const timestamp = args.headers.get('webhook-timestamp');
//   const signatureHeader = args.headers.get('webhook-signature');
// 
//   if (
//     !webhookId ||
//     !timestamp ||
//     !/^\d+$/.test(timestamp) ||
//     !signatureHeader
//   ) {
//     return false;
//   }
// 
//   const timestampSeconds = Number(timestamp);
// 
//   if (
//     args.toleranceSeconds > 0 &&
//     Math.abs(Date.now() / 1000 - timestampSeconds) > args.toleranceSeconds
//   ) {
//     return false;
//   }
// 
//   const expected = createHmac('sha256', args.secret)
//     .update(`${webhookId}.${timestamp}.${args.rawBody}`)
//     .digest('base64');
// 
//   return signatureHeader.split(' ').some((part) => {
//     const [version, signature] = part.split(',', 2);
//     return version === 'v1' && Boolean(signature) && safeEqualBase64(expected, signature);
//   });
// }
// 
// function metadataString(
//   metadata: Record<string, unknown> | null | undefined,
//   key: string,
// ): string | null {
//   const value = metadata?.[key];
//   return typeof value === 'string' && value.length > 0 ? value : null;
// }
// 
// function toMinorUnits(value: number): number {
//   return Math.round(value * 100);
// }
// 
// /**
//  * The order's snapshot amount converted to minor units (paisa for PKR,
//  * cents for USD) so webhook amounts can be compared regardless of currency.
//  * Returns null for a corrupted snapshot.
//  */
// function orderAmountMinor(order: {
//   currency: string;
//   amount_pkr: number | null;
//   amount_usd_cents: number | null;
// }): number | null {
//   if (order.currency === 'USD') {
//     return order.amount_usd_cents;
//   }
// 
//   if (order.currency === 'PKR') {
//     return order.amount_pkr === null ? null : toMinorUnits(order.amount_pkr);
//   }
// 
//   return null;
// }
// 
// async function recordEvent(
//   supabase: SupabaseClient,
//   args: {
//     webhookId: string;
//     eventType: string;
//     paymentId: string;
//     orderId: string;
//     refundId?: string;
//     amount?: number;
//     currency?: StoreCurrency;
//   },
// ): Promise<void> {
//   const { error } = await supabase.from('payment_webhook_events').upsert(
//     {
//       webhook_id: args.webhookId,
//       event_type: args.eventType,
//       payment_id: args.paymentId,
//       order_id: args.orderId,
//       ...(args.refundId ? { refund_id: args.refundId } : {}),
//       ...(args.currency ? { currency: args.currency } : {}),
//       ...(args.currency === 'PKR' && args.amount !== undefined
//         ? { amount_pkr: args.amount }
//         : {}),
//       ...(args.currency === 'USD' && args.amount !== undefined
//         ? { amount_usd_cents: toMinorUnits(args.amount) }
//         : {}),
//     },
//     { onConflict: 'webhook_id', ignoreDuplicates: true },
//   );
// 
//   if (error) {
//     logError('Whop webhook: event record failed', { code: error.code });
//   }
// }
// 
// async function processRefundEvent(
//   supabase: SupabaseClient,
//   args: { webhookId: string; eventType: string; data: unknown },
// ): Promise<WhopWebhookResult> {
//   const refund = refundSchema.safeParse(args.data);
// 
//   if (!refund.success) {
//     return { status: 'invalid', reason: 'malformed refund' };
//   }
// 
//   const value = refund.data;
//   const paymentId = value.payment?.id ?? value.payment_id;
// 
//   if (!paymentId) {
//     return { status: 'invalid', reason: 'missing refund payment' };
//   }
// 
//   const refundCurrency = value.currency.toUpperCase();
// 
//   if (refundCurrency !== 'PKR' && refundCurrency !== 'USD') {
//     return { status: 'invalid', reason: 'refund currency mismatch' };
//   }
// 
//   const { data, error } = await supabase
//     .from('orders')
//     .select('id,status,amount_pkr,amount_usd_cents,currency,whop_payment_id')
//     .eq('whop_payment_id', paymentId)
//     .maybeSingle();
// 
//   if (error) {
//     logError('Whop webhook: refund order lookup failed', {
//       code: error.code,
//     });
//     return { status: 'error', reason: 'order lookup failed' };
//   }
// 
//   if (!data) {
//     return { status: 'invalid', reason: 'refund order not found' };
//   }
// 
//   const order = data as RefundOrderRow;
// 
//   if (order.whop_payment_id !== paymentId) {
//     return { status: 'invalid', reason: 'refund payment mismatch' };
//   }
// 
//   if (order.currency.toUpperCase() !== refundCurrency) {
//     return { status: 'invalid', reason: 'order currency mismatch' };
//   }
// 
//   const orderMinor = orderAmountMinor(order);
// 
//   if (orderMinor === null) {
//     return { status: 'invalid', reason: 'order amount snapshot invalid' };
//   }
// 
//   const refundMinor = toMinorUnits(value.amount);
// 
//   if (refundMinor <= 0 || refundMinor > orderMinor) {
//     return { status: 'invalid', reason: 'refund amount mismatch' };
//   }
// 
//   const isFullRefund = refundMinor === orderMinor;
// 
//   if (value.status !== 'succeeded' || !isFullRefund) {
//     await recordEvent(supabase, {
//       webhookId: args.webhookId,
//       eventType: args.eventType,
//       paymentId,
//       orderId: order.id,
//       refundId: value.id,
//       amount: value.amount,
//       currency: refundCurrency as StoreCurrency,
//     });
//     return { status: 'ok', action: 'ignored' };
//   }
// 
//   if (order.status === 'refunded') {
//     await recordEvent(supabase, {
//       webhookId: args.webhookId,
//       eventType: args.eventType,
//       paymentId,
//       orderId: order.id,
//       refundId: value.id,
//       amount: value.amount,
//       currency: refundCurrency as StoreCurrency,
//     });
//     return { status: 'ok', action: 'duplicate' };
//   }
// 
//   if (order.status === 'pending_payment') {
//     return { status: 'error', reason: 'payment not confirmed yet' };
//   }
// 
//   if (order.status !== 'paid') {
//     return { status: 'invalid', reason: 'order not refundable' };
//   }
// 
//   const refundedAt = value.created_at ? new Date(value.created_at) : new Date();
//   const refundedAtIso = Number.isNaN(refundedAt.getTime())
//     ? new Date().toISOString()
//     : refundedAt.toISOString();
// 
//   const { data: updated, error: updateError } = await supabase
//     .from('orders')
//     .update({ status: 'refunded', refunded_at: refundedAtIso })
//     .eq('id', order.id)
//     .eq('status', 'paid')
//     .select('id')
//     .maybeSingle();
// 
//   if (updateError) {
//     logError('Whop webhook: refund order update failed', {
//       code: updateError.code,
//     });
//     return { status: 'error', reason: 'order update failed' };
//   }
// 
//   if (!updated) {
//     const { data: current, error: currentError } = await supabase
//       .from('orders')
//       .select('status')
//       .eq('id', order.id)
//       .maybeSingle();
// 
//     if (currentError) {
//       logError('Whop webhook: refund order recheck failed', {
//         code: currentError.code,
//       });
//       return { status: 'error', reason: 'order recheck failed' };
//     }
// 
//     if (current?.status === 'refunded') {
//       await recordEvent(supabase, {
//         webhookId: args.webhookId,
//         eventType: args.eventType,
//         paymentId,
//         orderId: order.id,
//         refundId: value.id,
//         amount: value.amount,
//         currency: refundCurrency as StoreCurrency,
//       });
//       return { status: 'ok', action: 'duplicate' };
//     }
// 
//     return { status: 'error', reason: 'order changed during processing' };
//   }
// 
//   await recordEvent(supabase, {
//     webhookId: args.webhookId,
//     eventType: args.eventType,
//     paymentId,
//     orderId: order.id,
//     refundId: value.id,
//     amount: value.amount,
//     currency: refundCurrency as StoreCurrency,
//   });
// 
//   return { status: 'ok', action: 'refunded' };
// }
// 
// export async function processWhopWebhook(
//   supabase: SupabaseClient,
//   args: { webhookId: string; rawEvent: unknown },
// ): Promise<WhopWebhookResult> {
//   const envelope = envelopeSchema.safeParse(args.rawEvent);
// 
//   if (!envelope.success) {
//     return { status: 'invalid', reason: 'malformed envelope' };
//   }
// 
//   if (envelope.data.id !== args.webhookId) {
//     return { status: 'invalid', reason: 'webhook id mismatch' };
//   }
// 
//   if (envelope.data.api_version && envelope.data.api_version !== 'v1') {
//     return { status: 'invalid', reason: 'unsupported api version' };
//   }
// 
//   if (
//     envelope.data.type === 'refund.created' ||
//     envelope.data.type === 'refund.updated'
//   ) {
//     return processRefundEvent(supabase, {
//       webhookId: args.webhookId,
//       eventType: envelope.data.type,
//       data: envelope.data.data,
//     });
//   }
// 
//   if (envelope.data.type !== 'payment.succeeded') {
//     return { status: 'ok', action: 'ignored' };
//   }
// 
//   const payment = paymentSchema.safeParse(envelope.data.data);
// 
//   if (!payment.success) {
//     return { status: 'invalid', reason: 'malformed payment' };
//   }
// 
//   const value = payment.data;
// 
//   if (value.status !== 'paid') {
//     return { status: 'invalid', reason: 'payment not paid' };
//   }
// 
//   if (
//     value.substatus !== null &&
//     value.substatus !== undefined &&
//     value.substatus !== 'succeeded'
//   ) {
//     return { status: 'invalid', reason: 'payment not succeeded' };
//   }
// 
//   const paymentCurrency = value.currency.toUpperCase();
// 
//   if (paymentCurrency !== 'PKR' && paymentCurrency !== 'USD') {
//     return { status: 'invalid', reason: 'currency mismatch' };
//   }
// 
//   const orderId = metadataString(value.metadata, 'order_id');
//   const orderNumber = metadataString(value.metadata, 'order_number');
// 
//   if (!orderId || !orderNumber) {
//     return { status: 'invalid', reason: 'missing order metadata' };
//   }
// 
//   const { data, error } = await supabase
//     .from('orders')
//     .select(
//       'id,order_number,status,amount_pkr,amount_usd_cents,currency,whop_checkout_configuration_id,whop_payment_id',
//     )
//     .eq('id', orderId)
//     .maybeSingle();
// 
//   if (error) {
//     logError('Whop webhook: order lookup failed', { code: error.code });
//     return { status: 'error', reason: 'order lookup failed' };
//   }
// 
//   if (!data) {
//     return { status: 'invalid', reason: 'order not found' };
//   }
// 
//   const order = data as PaymentRow;
// 
//   if (order.order_number !== orderNumber) {
//     return { status: 'invalid', reason: 'order number mismatch' };
//   }
// 
//   if (order.currency.toUpperCase() !== paymentCurrency) {
//     return { status: 'invalid', reason: 'order currency mismatch' };
//   }
// 
//   if (
//     !order.whop_checkout_configuration_id ||
//     !value.checkout_configuration_id ||
//     order.whop_checkout_configuration_id !== value.checkout_configuration_id
//   ) {
//     return { status: 'invalid', reason: 'checkout configuration mismatch' };
//   }
// 
//   const orderMinor = orderAmountMinor(order);
// 
//   if (orderMinor === null) {
//     return { status: 'invalid', reason: 'amount mismatch' };
//   }
// 
//   const baseAmount = value.subtotal ?? value.total;
// 
//   if (
//     baseAmount === null ||
//     baseAmount === undefined ||
//     toMinorUnits(baseAmount) !== orderMinor
//   ) {
//     return { status: 'invalid', reason: 'amount mismatch' };
//   }
// 
//   if (
//     value.total !== null &&
//     value.total !== undefined &&
//     toMinorUnits(value.total) < orderMinor
//   ) {
//     return { status: 'invalid', reason: 'underpayment' };
//   }
// 
//   if (order.status === 'paid') {
//     if (order.whop_payment_id !== value.id) {
//       return { status: 'invalid', reason: 'order already paid by another payment' };
//     }
// 
//     await recordEvent(supabase, {
//       webhookId: args.webhookId,
//       eventType: envelope.data.type,
//       paymentId: value.id,
//       orderId: order.id,
//     });
//     return { status: 'ok', action: 'duplicate' };
//   }
// 
//   if (order.status !== 'pending_payment') {
//     return { status: 'invalid', reason: 'order not payable' };
//   }
// 
//   const paidAt = value.paid_at ? new Date(value.paid_at) : new Date();
//   const paidAtIso = Number.isNaN(paidAt.getTime())
//     ? new Date().toISOString()
//     : paidAt.toISOString();
// 
//   const { data: updated, error: updateError } = await supabase
//     .from('orders')
//     .update({
//       status: 'paid',
//       whop_payment_id: value.id,
//       paid_at: paidAtIso,
//     })
//     .eq('id', order.id)
//     .eq('status', 'pending_payment')
//     .select('id')
//     .maybeSingle();
// 
//   if (updateError?.code === '23505') {
//     return { status: 'invalid', reason: 'payment already used by another order' };
//   }
// 
//   if (updateError) {
//     logError('Whop webhook: order update failed', {
//       code: updateError.code,
//     });
//     return { status: 'error', reason: 'order update failed' };
//   }
// 
//   if (!updated) {
//     const { data: current, error: currentError } = await supabase
//       .from('orders')
//       .select('status,whop_payment_id')
//       .eq('id', order.id)
//       .maybeSingle();
// 
//     if (currentError) {
//       logError('Whop webhook: order recheck failed', {
//         code: currentError.code,
//       });
//       return { status: 'error', reason: 'order recheck failed' };
//     }
// 
//     if (
//       current &&
//       current.status === 'paid' &&
//       current.whop_payment_id === value.id
//     ) {
//       await recordEvent(supabase, {
//         webhookId: args.webhookId,
//         eventType: envelope.data.type,
//         paymentId: value.id,
//         orderId: order.id,
//       });
//       return { status: 'ok', action: 'duplicate' };
//     }
// 
//     return { status: 'error', reason: 'order changed during processing' };
//   }
// 
//   await recordEvent(supabase, {
//     webhookId: args.webhookId,
//     eventType: envelope.data.type,
//     paymentId: value.id,
//     orderId: order.id,
//   });
// 
//   return { status: 'ok', action: 'paid' };
// }
