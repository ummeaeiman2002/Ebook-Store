import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Buyer, Ebook, Order, StoreCurrency } from '@/types/domain';
import {
  computeDiscountedAmount,
  validateDiscountCode,
  type DiscountValidation,
} from '@/backend/discounts/service';
import { logError } from '@/backend/lib/logger';
import { generateOrderNumber } from './format';

export type CreateOrderResult =
  | { status: 'ok'; order: Order; buyer: Buyer; ebook: Ebook }
  | { status: 'not-found' }
  | { status: 'unpublished' }
  | { status: 'currency-unavailable' }
  | { status: 'discount-invalid'; reason: Exclude<DiscountValidation['status'], 'ok'> }
  | { status: 'error' };

export async function createOrder(
  supabase: SupabaseClient,
  input: {
    ebookId: string;
    name: string;
    email: string;
    mobile: string;
    currency: StoreCurrency;
    discountCode?: string | null;
  },
): Promise<CreateOrderResult> {
  const { data: ebook, error: ebookError } = await supabase
    .from('ebooks')
    .select('id,title,slug,description,price_pkr,price_usd_cents,cover_path,pdf_path,release_at,preorder_price_pkr,preorder_price_usd_cents,status,created_at,updated_at')
    .eq('id', input.ebookId)
    .maybeSingle();

  if (ebookError) {
    logError('Order create: ebook lookup failed', { code: ebookError.code });
    return { status: 'error' };
  }

  if (!ebook) {
    return { status: 'not-found' };
  }

  if (ebook.status !== 'published') {
    return { status: 'unpublished' };
  }

  // Prices always come from the server-side row, never the browser. The
  // order snapshots the amount in the currency it will be charged in.
  // During the pre-order window the preorder price applies; the snapshot
  // keeps that amount even after the regular price takes over.
  const isUsd = input.currency === 'USD';
  const now = new Date();
  const releaseAt = ebook.release_at ? new Date(ebook.release_at) : null;
  const isPreorder =
    releaseAt !== null &&
    Number.isFinite(releaseAt.getTime()) &&
    releaseAt.getTime() > now.getTime();
  const effectivePkr =
    isPreorder && ebook.preorder_price_pkr != null
      ? ebook.preorder_price_pkr
      : ebook.price_pkr;
  const effectiveUsdCents =
    isPreorder && ebook.preorder_price_usd_cents != null
      ? ebook.preorder_price_usd_cents
      : ebook.price_usd_cents;

  if (isUsd && effectiveUsdCents === null) {
    return { status: 'currency-unavailable' };
  }

  // Optional discount code: validated again here (never trusted from
  // the browser preview) and applied to the effective price, so it
  // stacks on preorder pricing. The order amount columns snapshot
  // the final charged amount; Polar reconciliation and JazzCash
  // proof amounts therefore use the discounted total.
  let discountSnapshot: {
    discount_code_id: string;
    discount_code: string;
    discount_percent: number;
    amount_before_discount_pkr: number | null;
    amount_before_discount_usd_cents: number | null;
    discount_amount_pkr: number | null;
    discount_amount_usd_cents: number | null;
    finalPkr: number;
    finalUsdCents: number | null;
  } | null = null;

  const submittedCode = input.discountCode?.trim();

  if (submittedCode) {
    const validation = await validateDiscountCode(supabase, {
      code: submittedCode,
      ebookId: ebook.id,
      now,
    });

    if (validation.status !== 'ok') {
      return { status: 'discount-invalid', reason: validation.status };
    }

    const pkr = computeDiscountedAmount(
      effectivePkr,
      validation.discount.percent_off,
    );
    const usd =
      effectiveUsdCents !== null
        ? computeDiscountedAmount(
            effectiveUsdCents,
            validation.discount.percent_off,
          )
        : null;

    discountSnapshot = {
      discount_code_id: validation.discount.id,
      discount_code: validation.discount.code,
      discount_percent: validation.discount.percent_off,
      amount_before_discount_pkr: isUsd ? null : effectivePkr,
      amount_before_discount_usd_cents: isUsd ? effectiveUsdCents : null,
      discount_amount_pkr: isUsd ? null : pkr.discount,
      discount_amount_usd_cents: isUsd ? (usd?.discount ?? null) : null,
      finalPkr: pkr.total,
      finalUsdCents: usd?.total ?? null,
    };
  }

  let buyer: Buyer | null = null;

  const { data: existingBuyer, error: existingBuyerError } = await supabase
    .from('buyers')
    .select('id,name,email,mobile,created_at,updated_at')
    .eq('email', input.email.toLowerCase())
    .maybeSingle();

  if (existingBuyerError) {
    logError('Order create: buyer lookup failed', { code: existingBuyerError.code });
    return { status: 'error' };
  }

  if (existingBuyer) {
    // Never rewrite an existing buyer's identity from an unverified
    // checkout: anyone can submit an order with someone else's email.
    // The order snapshots the submitted name/mobile instead, and the
    // watermark is generated from that snapshot.
    buyer = existingBuyer as Buyer;
  } else {
    const { data: createdBuyer, error: createBuyerError } = await supabase
      .from('buyers')
      .insert({ name: input.name, email: input.email.toLowerCase(), mobile: input.mobile })
      .select('id,name,email,mobile,created_at,updated_at')
      .single();

    if (createBuyerError) {
      logError('Order create: buyer create failed', { code: createBuyerError.code });
      return { status: 'error' };
    }

    buyer = createdBuyer as Buyer;
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const orderNumber = generateOrderNumber();

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({
        order_number: orderNumber,
        ebook_id: ebook.id,
        buyer_id: buyer.id,
        amount_pkr: isUsd
          ? null
          : (discountSnapshot?.finalPkr ?? effectivePkr),
        amount_usd_cents: isUsd
          ? (discountSnapshot?.finalUsdCents ?? effectiveUsdCents)
          : null,
        currency: input.currency,
        is_preorder: isPreorder,
        release_at_snapshot: isPreorder ? ebook.release_at : null,
        discount_code_id: discountSnapshot?.discount_code_id ?? null,
        discount_code: discountSnapshot?.discount_code ?? null,
        discount_percent: discountSnapshot?.discount_percent ?? null,
        amount_before_discount_pkr:
          discountSnapshot?.amount_before_discount_pkr ?? null,
        amount_before_discount_usd_cents:
          discountSnapshot?.amount_before_discount_usd_cents ?? null,
        discount_amount_pkr: discountSnapshot?.discount_amount_pkr ?? null,
        discount_amount_usd_cents:
          discountSnapshot?.discount_amount_usd_cents ?? null,
        status: 'pending_payment',
        buyer_name_snapshot: input.name,
        buyer_mobile_snapshot: input.mobile,
      })
      .select('id,order_number,ebook_id,buyer_id,amount_pkr,amount_usd_cents,currency,status,created_at,updated_at')
      .single();

    if (!orderError && order) {
      return { status: 'ok', order: order as Order, buyer, ebook: ebook as Ebook };
    }

    if (orderError && orderError.code !== '23505') {
      logError('Order create: order insert failed', { code: orderError.code });
      return { status: 'error' };
    }
  }

  logError('Order create: exhausted order number retries');
  return { status: 'error' };
}
