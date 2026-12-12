import 'server-only';

import { z } from 'zod';

import type { PolarConfig } from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';

const productResponseSchema = z.object({
  id: z.string().min(1),
  prices: z
    .array(
      z.object({
        id: z.string().min(1),
        price_amount: z.number().int().nullable().optional(),
        price_currency: z.string().nullable().optional(),
      }),
    )
    .min(1),
});

const checkoutResponseSchema = z.object({
  id: z.string().min(1),
  url: z.string().url(),
  expires_at: z.string().nullable().optional(),
});

export type PolarProduct = {
  id: string;
  priceId: string;
  priceAmountCents: number;
};

export type PolarCheckoutSession = {
  id: string;
  url: string;
  expiresAt: string | null;
};

/**
 * Checkout URLs we redirect buyers to must be Polar's own HTTPS
 * hosts. A compromised or spoofed API response must never bounce a
 * buyer (with their payment intent) to an attacker's page.
 */
export function isAllowedPolarCheckoutUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'polar.sh' || url.hostname.endsWith('.polar.sh'))
    );
  } catch {
    return false;
  }
}

async function polarRequest(
  config: PolarConfig,
  path: string,
  body: Record<string, unknown>,
): Promise<unknown | null> {
  let response: Response;

  try {
    response = await fetch(`${config.apiBaseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    logError('Polar API request failed', { path });
    return null;
  }

  if (!response.ok) {
    // Never log response bodies: they can echo request metadata. Status is
    // enough to diagnose configuration problems.
    logError('Polar API returned an error status', {
      path,
      status: response.status,
    });
    return null;
  }

  try {
    return await response.json();
  } catch {
    logError('Polar API returned invalid JSON', { path });
    return null;
  }
}

/**
 * Creates a Polar product carrying one fixed USD price for an ebook. Polar
 * prices are immutable, so a price change creates a fresh product; the
 * caller stores the returned ids on the ebook row.
 */
export async function createPolarProduct(
  config: PolarConfig,
  args: { name: string; priceAmountCents: number },
): Promise<PolarProduct | null> {
  const data = await polarRequest(config, '/v1/products/', {
    name: args.name.slice(0, 200),
    prices: [
      {
        amount_type: 'fixed',
        price_amount: args.priceAmountCents,
        price_currency: 'usd',
      },
    ],
  });

  const parsed = productResponseSchema.safeParse(data);

  if (!parsed.success) {
    logError('Polar product response failed validation');
    return null;
  }

  const price = parsed.data.prices[0];

  // Trust the amount Polar actually stored, not the requested one: if
  // they ever diverge, the webhook reconciliation must compare against
  // reality and the mismatch should surface here, not at payment time.
  if (
    price.price_amount === null ||
    price.price_amount === undefined ||
    price.price_amount !== args.priceAmountCents
  ) {
    logError('Polar product price mismatch', {
      expected: args.priceAmountCents,
      actual: price.price_amount ?? null,
    });
    return null;
  }

  return {
    id: parsed.data.id,
    priceId: price.id,
    priceAmountCents: price.price_amount,
  };
}

/**
 * Creates a hosted Polar checkout session. Metadata is copied by Polar onto
 * the resulting order, which is how the webhook reconciles the payment with
 * our order row. Discount codes are disabled so the paid amount always
 * matches the order snapshot exactly.
 */
export async function createPolarCheckoutSession(
  config: PolarConfig,
  args: {
    productId: string;
    successUrl: string;
    returnUrl: string;
    customerEmail: string;
    externalCustomerId: string;
    metadata: Record<string, string>;
  },
): Promise<PolarCheckoutSession | null> {
  const data = await polarRequest(config, '/v1/checkouts/', {
    products: [args.productId],
    success_url: args.successUrl,
    return_url: args.returnUrl,
    customer_email: args.customerEmail,
    external_customer_id: args.externalCustomerId,
    allow_discount_codes: false,
    metadata: args.metadata,
  });

  const parsed = checkoutResponseSchema.safeParse(data);

  if (!parsed.success || !isAllowedPolarCheckoutUrl(parsed.data.url)) {
    logError('Polar checkout response failed validation');
    return null;
  }

  return {
    id: parsed.data.id,
    url: parsed.data.url,
    expiresAt: parsed.data.expires_at ?? null,
  };
}
