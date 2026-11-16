// import 'server-only';
// 
// import type { SupabaseClient } from '@supabase/supabase-js';
// 
// import { getWhopApiConfig } from '@/backend/config/env';
// import { logError } from '@/backend/lib/logger';
// import type { OrderStatus, StoreCurrency } from '@/types/domain';
// import { createWhopCheckout } from './client';
// 
// type CheckoutOrderRow = {
//   id: string;
//   order_number: string;
//   status: OrderStatus;
//   amount_pkr: number | null;
//   amount_usd_cents: number | null;
//   currency: StoreCurrency;
//   whop_checkout_configuration_id: string | null;
//   whop_purchase_url: string | null;
//   ebook: { title: string } | null;
// };
// 
// export type EnsureWhopCheckoutResult =
//   | { status: 'ok'; purchaseUrl: string }
//   | { status: 'unconfigured' }
//   | { status: 'not-found' }
//   | { status: 'not-payable' }
//   | { status: 'error' };
// 
// export async function ensureWhopCheckoutForOrder(
//   supabase: SupabaseClient,
//   orderNumber: string,
// ): Promise<EnsureWhopCheckoutResult> {
//   const config = getWhopApiConfig();
// 
//   if (!config) {
//     return { status: 'unconfigured' };
//   }
// 
//   const normalized = orderNumber.trim().toUpperCase();
// 
//   if (!normalized) {
//     return { status: 'not-found' };
//   }
// 
//   const { data, error } = await supabase
//     .from('orders')
//     .select(
//       'id,order_number,status,amount_pkr,amount_usd_cents,currency,whop_checkout_configuration_id,whop_purchase_url,ebook:ebooks(title)',
//     )
//     .eq('order_number', normalized)
//     .maybeSingle();
// 
//   if (error) {
//     logError('Whop checkout: order lookup failed', { code: error.code });
//     return { status: 'error' };
//   }
// 
//   if (!data) {
//     return { status: 'not-found' };
//   }
// 
//   const order = data as unknown as CheckoutOrderRow;
// 
//   if (order.status !== 'pending_payment') {
//     return { status: 'not-payable' };
//   }
// 
//   if (order.whop_purchase_url) {
//     return { status: 'ok', purchaseUrl: order.whop_purchase_url };
//   }
// 
//   if (!order.ebook) {
//     return { status: 'error' };
//   }
// 
//   // The charge amount must match the currency the order snapshot stored.
//   // PKR amounts are whole rupees; USD amounts are converted from cents.
//   let amount: number | null = null;
// 
//   if (order.currency === 'USD') {
//     amount = order.amount_usd_cents !== null ? order.amount_usd_cents / 100 : null;
//   } else if (order.currency === 'PKR') {
//     amount = order.amount_pkr;
//   }
// 
//   if (amount === null || !Number.isFinite(amount) || amount <= 0) {
//     logError('Whop checkout: order amount snapshot is invalid', {
//       currency: order.currency,
//     });
//     return { status: 'error' };
//   }
// 
//   const created = await createWhopCheckout({
//     orderId: order.id,
//     orderNumber: order.order_number,
//     ebookTitle: order.ebook.title,
//     currency: order.currency,
//     amount,
//     redirectUrl: `${config.appUrl}/orders/${encodeURIComponent(order.order_number)}`,
//   });
// 
//   if (created.status === 'unconfigured') {
//     return { status: 'unconfigured' };
//   }
// 
//   if (created.status !== 'ok') {
//     return { status: 'error' };
//   }
// 
//   const { data: updated, error: updateError } = await supabase
//     .from('orders')
//     .update({
//       whop_checkout_configuration_id: created.checkoutConfigurationId,
//       whop_purchase_url: created.purchaseUrl,
//     })
//     .eq('id', order.id)
//     .eq('status', 'pending_payment')
//     .select('id')
//     .maybeSingle();
// 
//   if (updateError) {
//     logError('Whop checkout: order update failed', {
//       code: updateError.code,
//     });
//     return { status: 'error' };
//   }
// 
//   if (!updated) {
//     return { status: 'not-payable' };
//   }
// 
//   return { status: 'ok', purchaseUrl: created.purchaseUrl };
// }
