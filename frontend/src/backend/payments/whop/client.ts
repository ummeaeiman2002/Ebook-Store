// import 'server-only';
// 
// import { z } from 'zod';
// 
// import { getWhopApiConfig } from '@/backend/config/env';
// import { logError } from '@/backend/lib/logger';
// import type { StoreCurrency } from '@/types/domain';
// 
// const checkoutResponseSchema = z.object({
//   id: z.string().min(1),
//   purchase_url: z.string().min(1),
// });
// 
// export type CreateWhopCheckoutInput = {
//   orderId: string;
//   orderNumber: string;
//   ebookTitle: string;
//   /**
//    * Charge amount in the currency's major units (whole rupees for PKR,
//    * dollars for USD), matching Whop's initial_price convention.
//    */
//   currency: StoreCurrency;
//   amount: number;
//   redirectUrl: string;
// };
// 
// export type CreateWhopCheckoutResult =
//   | { status: 'ok'; checkoutConfigurationId: string; purchaseUrl: string }
//   | { status: 'unconfigured' }
//   | { status: 'error' };
// 
// function normalizePurchaseUrl(raw: string): string | null {
//   try {
//     const url = new URL(raw, 'https://whop.com');
// 
//     if (url.protocol !== 'https:') {
//       return null;
//     }
// 
//     return url.toString();
//   } catch {
//     return null;
//   }
// }
// 
// export async function createWhopCheckout(
//   input: CreateWhopCheckoutInput,
// ): Promise<CreateWhopCheckoutResult> {
//   const config = getWhopApiConfig();
// 
//   if (!config) {
//     return { status: 'unconfigured' };
//   }
// 
//   let response: Response;
// 
//   try {
//     response = await fetch(`${config.apiBaseUrl}/checkout_configurations`, {
//       method: 'POST',
//       headers: {
//         Authorization: `Bearer ${config.apiKey}`,
//         'Content-Type': 'application/json',
//       },
//       body: JSON.stringify({
//         mode: 'payment',
//         plan: {
//           company_id: config.companyId,
//           currency: input.currency.toLowerCase(),
//           plan_type: 'one_time',
//           initial_price: input.amount,
//           title: input.ebookTitle,
//           adaptive_pricing_enabled: false,
//         },
//         metadata: {
//           order_id: input.orderId,
//           order_number: input.orderNumber,
//         },
//         redirect_url: input.redirectUrl,
//       }),
//       cache: 'no-store',
//       signal: AbortSignal.timeout(10_000),
//     });
//   } catch (error) {
//     logError('Whop checkout request failed', {
//       reason: error instanceof Error ? error.name : 'unknown',
//     });
//     return { status: 'error' };
//   }
// 
//   if (!response.ok) {
//     logError('Whop checkout rejected', { status: response.status });
//     return { status: 'error' };
//   }
// 
//   let payload: unknown;
// 
//   try {
//     payload = await response.json();
//   } catch {
//     logError('Whop checkout response was not JSON');
//     return { status: 'error' };
//   }
// 
//   const parsed = checkoutResponseSchema.safeParse(payload);
// 
//   if (!parsed.success) {
//     logError('Whop checkout response was invalid');
//     return { status: 'error' };
//   }
// 
//   const purchaseUrl = normalizePurchaseUrl(parsed.data.purchase_url);
// 
//   if (!purchaseUrl) {
//     logError('Whop checkout returned an invalid purchase URL');
//     return { status: 'error' };
//   }
// 
//   return {
//     status: 'ok',
//     checkoutConfigurationId: parsed.data.id,
//     purchaseUrl,
//   };
// }
