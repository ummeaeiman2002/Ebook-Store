import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  getPolarConfig,
} from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import {
  isPendingOrderExpired,
  PENDING_ORDER_TTL_MS,
} from '@/backend/orders/expiry';
import { checkOrderProductAvailability } from '@/backend/orders/product-availability';
import type { OrderStatus } from '@/types/domain';
import {
  createPolarCheckoutSession,
  createPolarProduct,
  isAllowedPolarCheckoutUrl,
} from './client';

type CheckoutOrderRow = {
  id: string;
  order_number: string;
  status: OrderStatus;
  amount_usd_cents: number | null;
  currency: string;
  created_at: string;
  polar_checkout_id: string | null;
  polar_checkout_url: string | null;
  polar_checkout_expires_at: string | null;
  ebook_id: string | null;
  bundle_id: string | null;
  buyer: { id: string; email: string } | null;
  ebook: {
    id: string;
    title: string;
    polar_product_id: string | null;
    polar_price_id: string | null;
    polar_price_amount_cents: number | null;
  } | null;
  bundle: {
    id: string;
    name: string;
    polar_product_id: string | null;
    polar_price_id: string | null;
    polar_price_amount_cents: number | null;
  } | null;
};

export type EnsurePolarCheckoutResult =
  | { status: 'ok'; checkoutUrl: string }
  | { status: 'unconfigured' }
  | { status: 'not-found' }
  | { status: 'not-payable' }
  | { status: 'unavailable' }
  | { status: 'error' };

function checkoutStillValid(row: CheckoutOrderRow): boolean {
  if (
    !row.polar_checkout_id ||
    !row.polar_checkout_url ||
    // A stored URL outside Polar's hosts is never handed to a buyer;
    // a fresh session is created instead.
    !isAllowedPolarCheckoutUrl(row.polar_checkout_url)
  ) {
    return false;
  }

  if (row.polar_checkout_expires_at) {
    return new Date(row.polar_checkout_expires_at).getTime() > Date.now();
  }

  // A missing expiry must not make a checkout valid forever: fall back
  // to the pending-order TTL from creation.
  return Date.now() - new Date(row.created_at).getTime() < PENDING_ORDER_TTL_MS;
}

function orderExpired(row: CheckoutOrderRow): boolean {
  return isPendingOrderExpired(row.created_at);
}

/**
 * Returns a Polar hosted-checkout URL for a pending USD order, creating the
 * Polar product and checkout session server-side when needed. The amount
 * always comes from the order snapshot, never from the browser. An order
 * only becomes paid through the verified Polar webhook.
 */
export async function ensurePolarCheckoutForOrder(
  supabase: SupabaseClient,
  orderNumber: string,
): Promise<EnsurePolarCheckoutResult> {
  // Manual-only launch switch: no new card checkout while card
  // payments are off, even if Polar keys are configured. Existing
  // webhook events are still processed by the webhook handler.
  if (!(await isCardPaymentsEffectivelyEnabled(supabase))) {
    return { status: 'unconfigured' };
  }

  const config = getPolarConfig();

  if (!config) {
    return { status: 'unconfigured' };
  }

  const normalized = orderNumber.trim().toUpperCase();

  if (!normalized) {
    return { status: 'not-found' };
  }

  const { data, error } = await supabase
    .from('orders')
    .select(
      'id,order_number,status,amount_usd_cents,currency,created_at,polar_checkout_id,polar_checkout_url,polar_checkout_expires_at,ebook_id,bundle_id,buyer:buyers(id,email),ebook:ebooks(id,title,polar_product_id,polar_price_id,polar_price_amount_cents),bundle:bundles(id,name,polar_product_id,polar_price_id,polar_price_amount_cents)',
    )
    .eq('order_number', normalized)
    .maybeSingle();

  if (error) {
    logError('Polar checkout: order lookup failed', { code: error.code });
    return { status: 'error' };
  }

  if (!data) {
    return { status: 'not-found' };
  }

  const order = data as unknown as CheckoutOrderRow;

  // The Polar product mirrors the purchased product: the ebook for
  // single orders, the bundle for bundle orders.
  const productSource = order.ebook
    ? {
        table: 'ebooks' as const,
        id: order.ebook.id,
        name: order.ebook.title,
        polar_product_id: order.ebook.polar_product_id,
        polar_price_amount_cents: order.ebook.polar_price_amount_cents,
      }
    : order.bundle
      ? {
          table: 'bundles' as const,
          id: order.bundle.id,
          name: order.bundle.name,
          polar_product_id: order.bundle.polar_product_id,
          polar_price_amount_cents: order.bundle.polar_price_amount_cents,
        }
      : null;

  if (
    order.status !== 'pending_payment' ||
    order.currency !== 'USD' ||
    order.amount_usd_cents === null ||
    !order.buyer ||
    !productSource
  ) {
    return { status: 'not-payable' };
  }

  // Pending orders expire after 7 days so an old order cannot be paid
  // forever at a stale snapshot price. The buyer places a fresh order.
  if (orderExpired(order)) {
    return { status: 'not-payable' };
  }

  // The product may have been unpublished (or lost its PDF) after
  // checkout; never send the buyer to pay for an undeliverable ebook.
  const availability = await checkOrderProductAvailability(supabase, order);

  if (availability.status === 'error') {
    return { status: 'error' };
  }

  if (availability.status === 'unavailable') {
    return { status: 'unavailable' };
  }

  if (checkoutStillValid(order)) {
    return { status: 'ok', checkoutUrl: order.polar_checkout_url as string };
  }

  let productId = productSource.polar_product_id;

  if (
    !productId ||
    productSource.polar_price_amount_cents !== order.amount_usd_cents
  ) {
    const product = await createPolarProduct(config, {
      name: productSource.name,
      priceAmountCents: order.amount_usd_cents,
    });

    if (!product) {
      return { status: 'error' };
    }

    productId = product.id;

    const { error: productSaveError } = await supabase
      .from(productSource.table)
      .update({
        polar_product_id: product.id,
        polar_price_id: product.priceId,
        polar_price_amount_cents: product.priceAmountCents,
      })
      .eq('id', productSource.id);

    if (productSaveError) {
      logError('Polar checkout: product save failed', {
        code: productSaveError.code,
      });
      return { status: 'error' };
    }
  }

  const orderPageUrl = `${config.appUrl}/orders/${order.order_number}`;
  const metadata: Record<string, string> = {
    order_id: order.id,
    order_number: order.order_number,
  };
  if (order.ebook) {
    metadata.ebook_id = order.ebook.id;
  } else if (order.bundle) {
    metadata.bundle_id = order.bundle.id;
  }
  const session = await createPolarCheckoutSession(config, {
    productId,
    successUrl: `${orderPageUrl}?payment=card-success`,
    returnUrl: orderPageUrl,
    customerEmail: order.buyer.email,
    externalCustomerId: order.buyer.id,
    metadata,
  });

  if (!session) {
    return { status: 'error' };
  }

  const { error: saveError } = await supabase
    .from('orders')
    .update({
      polar_checkout_id: session.id,
      polar_checkout_url: session.url,
      polar_checkout_expires_at: session.expiresAt,
    })
    .eq('id', order.id)
    .eq('status', 'pending_payment');

  if (saveError) {
    logError('Polar checkout: session save failed', { code: saveError.code });
    return { status: 'error' };
  }

  return { status: 'ok', checkoutUrl: session.url };
}
