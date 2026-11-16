// 'use server';
// 
// import { headers } from 'next/headers';
// import { redirect } from 'next/navigation';
// 
// import { getClientKey } from '@/backend/http/client-ip';
// import { orderNumberSchema } from '@/backend/orders/validation';
// import { ensureWhopCheckoutForOrder } from '@/backend/payments/whop/checkout';
// import { rateLimit } from '@/backend/rate-limit/memory';
// import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
// 
// export type OrderPaymentState =
//   | { status: 'idle' }
//   | { status: 'error'; message: string };
// 
// export async function startPaymentAction(
//   _prevState: OrderPaymentState,
//   formData: FormData,
// ): Promise<OrderPaymentState> {
//   const parsed = orderNumberSchema.safeParse(formData.get('orderNumber'));
// 
//   if (!parsed.success) {
//     return { status: 'error', message: 'Invalid order number.' };
//   }
// 
//   const orderNumber = parsed.data.toUpperCase();
//   const requestHeaders = await headers();
//   const clientKey = getClientKey(requestHeaders);
// 
//   const ipLimit = rateLimit(`pay:ip:${clientKey}`, 20, 10 * 60 * 1000);
//   if (!ipLimit.ok) {
//     return {
//       status: 'error',
//       message: 'Too many attempts. Please try again in a few minutes.',
//     };
//   }
// 
//   const orderLimit = rateLimit(
//     `pay:order:${orderNumber}`,
//     10,
//     10 * 60 * 1000,
//   );
//   if (!orderLimit.ok) {
//     return {
//       status: 'error',
//       message: 'Too many attempts for this order. Please try again later.',
//     };
//   }
// 
//   const supabase = createSupabaseServiceRoleClient();
// 
//   if (!supabase) {
//     return {
//       status: 'error',
//       message: 'Payment is not configured. Please try again later.',
//     };
//   }
// 
//   const result = await ensureWhopCheckoutForOrder(supabase, orderNumber);
// 
//   switch (result.status) {
//     case 'ok':
//       redirect(result.purchaseUrl);
//     case 'unconfigured':
//       return {
//         status: 'error',
//         message: 'Payment is temporarily unavailable. Please try again later.',
//       };
//     case 'not-found':
//       return {
//         status: 'error',
//         message: 'We could not find this order.',
//       };
//     case 'not-payable':
//       return {
//         status: 'error',
//         message:
//           'This order is not awaiting payment. If you already paid, refresh the order page.',
//       };
//     default:
//       return {
//         status: 'error',
//         message: 'Could not start checkout. Please try again.',
//       };
//   }
// }
