import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type {
  Bundle,
  Buyer,
  Ebook,
  Order,
  OrderItem,
  StoreCurrency,
} from '@/types/domain';
import {
  computeDiscountedAmount,
  discountFloorForCurrency,
  reserveDiscountUse,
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

export type CreateBundleOrderResult =
  | {
      status: 'ok';
      order: Order;
      buyer: Buyer;
      bundle: Bundle;
      items: OrderItem[];
    }
  | { status: 'not-found' }
  | { status: 'unpublished' }
  | { status: 'currency-unavailable' }
  | { status: 'discount-invalid'; reason: Exclude<DiscountValidation['status'], 'ok'> }
  | { status: 'error' };

type DiscountSnapshot = {
  discount_code_id: string;
  discount_code: string;
  discount_percent: number;
  amount_before_discount_pkr: number | null;
  amount_before_discount_usd_cents: number | null;
  discount_amount_pkr: number | null;
  discount_amount_usd_cents: number | null;
  finalPkr: number;
  finalUsdCents: number | null;
};

type BuyerInput = { name: string; email: string; mobile: string };

/**
 * Finds or creates the buyer for a checkout. An existing buyer's
 * identity is never rewritten from an unverified checkout: anyone can
 * submit an order with someone else's email. The order snapshots the
 * submitted name/mobile instead, and the watermark is generated from
 * that snapshot.
 */
async function resolveBuyer(
  supabase: SupabaseClient,
  input: BuyerInput,
): Promise<Buyer | null> {
  const { data: existingBuyer, error: existingBuyerError } = await supabase
    .from('buyers')
    .select('id,name,email,mobile,created_at,updated_at')
    .eq('email', input.email.toLowerCase())
    .maybeSingle();

  if (existingBuyerError) {
    logError('Order create: buyer lookup failed', { code: existingBuyerError.code });
    return null;
  }

  if (existingBuyer) {
    return existingBuyer as Buyer;
  }

  const { data: createdBuyer, error: createBuyerError } = await supabase
    .from('buyers')
    .insert({ name: input.name, email: input.email.toLowerCase(), mobile: input.mobile })
    .select('id,name,email,mobile,created_at,updated_at')
    .single();

  if (createBuyerError) {
    logError('Order create: buyer create failed', { code: createBuyerError.code });
    return null;
  }

  return createdBuyer as Buyer;
}

/**
 * Validates an optional discount code against the effective price and
 * builds the order snapshot. ebookId null means a bundle order, where
 * only all-ebooks codes apply. The order amount columns snapshot the
 * final charged amount; Polar reconciliation and JazzCash proof
 * amounts therefore use the discounted total.
 */
async function buildDiscountSnapshot(
  supabase: SupabaseClient,
  args: {
    discountCode?: string | null;
    ebookId: string | null;
    effectivePkr: number;
    effectiveUsdCents: number | null;
    isUsd: boolean;
    now: Date;
  },
): Promise<
  | { status: 'ok'; snapshot: DiscountSnapshot | null }
  | { status: 'discount-invalid'; reason: Exclude<DiscountValidation['status'], 'ok'> }
> {
  const submittedCode = args.discountCode?.trim();

  if (!submittedCode) {
    return { status: 'ok', snapshot: null };
  }

  const validation = await validateDiscountCode(supabase, {
    code: submittedCode,
    ebookId: args.ebookId,
    now: args.now,
  });

  if (validation.status !== 'ok') {
    return { status: 'discount-invalid', reason: validation.status };
  }

  const pkr = computeDiscountedAmount(
    args.effectivePkr,
    validation.discount.percent_off,
    discountFloorForCurrency('PKR'),
  );
  const usd =
    args.effectiveUsdCents !== null
      ? computeDiscountedAmount(
          args.effectiveUsdCents,
          validation.discount.percent_off,
          discountFloorForCurrency('USD'),
        )
      : null;

  return {
    status: 'ok',
    snapshot: {
      discount_code_id: validation.discount.id,
      discount_code: validation.discount.code,
      discount_percent: validation.discount.percent_off,
      amount_before_discount_pkr: args.isUsd ? null : args.effectivePkr,
      amount_before_discount_usd_cents: args.isUsd
        ? args.effectiveUsdCents
        : null,
      discount_amount_pkr: args.isUsd ? null : pkr.discount,
      discount_amount_usd_cents: args.isUsd ? (usd?.discount ?? null) : null,
      finalPkr: pkr.total,
      finalUsdCents: usd?.total ?? null,
    },
  };
}

const ORDER_SELECT_FIELDS =
  'id,order_number,ebook_id,bundle_id,buyer_id,amount_pkr,amount_usd_cents,currency,status,created_at,updated_at';

/**
 * Inserts an order, retrying on order-number collisions. Returns the
 * inserted order or null after logging the failure.
 */
async function insertOrder(
  supabase: SupabaseClient,
  fields: Record<string, unknown>,
): Promise<Order | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const orderNumber = generateOrderNumber();

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .insert({ ...fields, order_number: orderNumber })
      .select(ORDER_SELECT_FIELDS)
      .single();

    if (!orderError && order) {
      return order as Order;
    }

    if (orderError && orderError.code !== '23505') {
      logError('Order create: order insert failed', { code: orderError.code });
      return null;
    }
  }

  logError('Order create: exhausted order number retries');
  return null;
}

function discountOrderFields(snapshot: DiscountSnapshot | null) {
  return {
    discount_code_id: snapshot?.discount_code_id ?? null,
    discount_code: snapshot?.discount_code ?? null,
    discount_percent: snapshot?.discount_percent ?? null,
    amount_before_discount_pkr: snapshot?.amount_before_discount_pkr ?? null,
    amount_before_discount_usd_cents:
      snapshot?.amount_before_discount_usd_cents ?? null,
    discount_amount_pkr: snapshot?.discount_amount_pkr ?? null,
    discount_amount_usd_cents: snapshot?.discount_amount_usd_cents ?? null,
  };
}

/**
 * After inserting a discounted pending order, atomically reserve its
 * discount capacity. Validation alone races: many checkouts can pass
 * it before any order exists. On refusal/error the order is deleted
 * so no payable discounted order stands without a reservation.
 */
async function reserveDiscountOrDeleteOrder(
  supabase: SupabaseClient,
  orderId: string,
  snapshot: DiscountSnapshot | null,
): Promise<'ok' | 'exhausted' | 'error'> {
  if (!snapshot) {
    return 'ok';
  }

  const reserved = await reserveDiscountUse(supabase, {
    codeId: snapshot.discount_code_id,
    orderId,
  });

  if (reserved === 'reserved') {
    return 'ok';
  }

  const { error: deleteError } = await supabase
    .from('orders')
    .delete()
    .eq('id', orderId);

  if (deleteError) {
    logError('Order create: unreserved discount order delete failed', {
      code: deleteError.code,
      orderId,
    });
  }

  return reserved === 'refused' ? 'exhausted' : 'error';
}

export async function createOrder(
  supabase: SupabaseClient,
  input: {
    ebookId: string;
    name: string;
    email: string;
    mobile: string;
    currency: StoreCurrency;
    checkoutCountry?: string | null;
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

  const discount = await buildDiscountSnapshot(supabase, {
    discountCode: input.discountCode,
    ebookId: ebook.id,
    effectivePkr,
    effectiveUsdCents,
    isUsd,
    now,
  });

  if (discount.status !== 'ok') {
    return { status: 'discount-invalid', reason: discount.reason };
  }

  const buyer = await resolveBuyer(supabase, input);

  if (!buyer) {
    return { status: 'error' };
  }

  const order = await insertOrder(supabase, {
    ebook_id: ebook.id,
    bundle_id: null,
    buyer_id: buyer.id,
    amount_pkr: isUsd
      ? null
      : (discount.snapshot?.finalPkr ?? effectivePkr),
    amount_usd_cents: isUsd
      ? (discount.snapshot?.finalUsdCents ?? effectiveUsdCents)
      : null,
    currency: input.currency,
    checkout_country: input.checkoutCountry ?? null,
    is_preorder: isPreorder,
    release_at_snapshot: isPreorder ? ebook.release_at : null,
    ...discountOrderFields(discount.snapshot),
    status: 'pending_payment',
    buyer_name_snapshot: input.name,
    buyer_mobile_snapshot: input.mobile,
  });

  if (!order) {
    return { status: 'error' };
  }

  const reservation = await reserveDiscountOrDeleteOrder(
    supabase,
    order.id,
    discount.snapshot,
  );

  if (reservation === 'exhausted') {
    return { status: 'discount-invalid', reason: 'exhausted' };
  }

  if (reservation === 'error') {
    return { status: 'error' };
  }

  return { status: 'ok', order, buyer, ebook: ebook as Ebook };
}

type BundleOrderEbookRow = {
  id: string;
  title: string;
  status: string;
  release_at: string | null;
};

/**
 * Creates a bundle order: the bundle price is snapshotted server-side,
 * one order_items row per included ebook records that ebook's
 * pre-order state, and each item later unlocks on its own release
 * date. Only all-ebooks discount codes apply to bundles.
 */
export async function createBundleOrder(
  supabase: SupabaseClient,
  input: {
    bundleId: string;
    name: string;
    email: string;
    mobile: string;
    currency: StoreCurrency;
    checkoutCountry?: string | null;
    discountCode?: string | null;
  },
): Promise<CreateBundleOrderResult> {
  const { data: bundle, error: bundleError } = await supabase
    .from('bundles')
    .select(
      'id,name,slug,description,price_pkr,price_usd_cents,cover_path,status,created_at,updated_at',
    )
    .eq('id', input.bundleId)
    .maybeSingle();

  if (bundleError) {
    logError('Bundle order create: bundle lookup failed', {
      code: bundleError.code,
    });
    return { status: 'error' };
  }

  if (!bundle) {
    return { status: 'not-found' };
  }

  if (bundle.status !== 'published') {
    return { status: 'unpublished' };
  }

  const { data: bundleEbookRows, error: bundleEbooksError } = await supabase
    .from('bundle_ebooks')
    .select('ebook_id,sort_order')
    .eq('bundle_id', bundle.id)
    .order('sort_order', { ascending: true });

  if (bundleEbooksError) {
    logError('Bundle order create: items lookup failed', {
      code: bundleEbooksError.code,
    });
    return { status: 'error' };
  }

  const ebookIds = ((bundleEbookRows ?? []) as { ebook_id: string }[]).map(
    (row) => row.ebook_id,
  );

  if (ebookIds.length < 2) {
    return { status: 'unpublished' };
  }

  const { data: ebookRows, error: ebooksError } = await supabase
    .from('ebooks')
    .select('id,title,status,release_at')
    .in('id', ebookIds);

  if (ebooksError) {
    logError('Bundle order create: ebooks lookup failed', {
      code: ebooksError.code,
    });
    return { status: 'error' };
  }

  const ebooksById = new Map(
    ((ebookRows ?? []) as BundleOrderEbookRow[]).map((row) => [row.id, row]),
  );
  const items = ebookIds
    .map((id) => ebooksById.get(id))
    .filter((row): row is BundleOrderEbookRow => Boolean(row));

  // Every included ebook must still be published at order time; a
  // bundle with an archived part is not sellable until fixed.
  if (
    items.length !== ebookIds.length ||
    items.some((item) => item.status !== 'published')
  ) {
    return { status: 'unpublished' };
  }

  const isUsd = input.currency === 'USD';
  const now = new Date();

  if (isUsd && bundle.price_usd_cents === null) {
    return { status: 'currency-unavailable' };
  }

  const discount = await buildDiscountSnapshot(supabase, {
    discountCode: input.discountCode,
    ebookId: null,
    effectivePkr: bundle.price_pkr,
    effectiveUsdCents: bundle.price_usd_cents,
    isUsd,
    now,
  });

  if (discount.status !== 'ok') {
    return { status: 'discount-invalid', reason: discount.reason };
  }

  const buyer = await resolveBuyer(supabase, input);

  if (!buyer) {
    return { status: 'error' };
  }

  const order = await insertOrder(supabase, {
    ebook_id: null,
    bundle_id: bundle.id,
    buyer_id: buyer.id,
    amount_pkr: isUsd
      ? null
      : (discount.snapshot?.finalPkr ?? bundle.price_pkr),
    amount_usd_cents: isUsd
      ? (discount.snapshot?.finalUsdCents ?? bundle.price_usd_cents)
      : null,
    currency: input.currency,
    checkout_country: input.checkoutCountry ?? null,
    // Per-item pre-order state lives on order_items; the order-level
    // flags stay false/null for bundle orders.
    is_preorder: false,
    release_at_snapshot: null,
    ...discountOrderFields(discount.snapshot),
    status: 'pending_payment',
    buyer_name_snapshot: input.name,
    buyer_mobile_snapshot: input.mobile,
  });

  if (!order) {
    return { status: 'error' };
  }

  const reservation = await reserveDiscountOrDeleteOrder(
    supabase,
    order.id,
    discount.snapshot,
  );

  if (reservation === 'exhausted') {
    return { status: 'discount-invalid', reason: 'exhausted' };
  }

  if (reservation === 'error') {
    return { status: 'error' };
  }

  const itemRows = items.map((item) => {
    const releaseAt = item.release_at ? new Date(item.release_at) : null;
    const isPreorder =
      releaseAt !== null &&
      Number.isFinite(releaseAt.getTime()) &&
      releaseAt.getTime() > now.getTime();

    return {
      order_id: order.id,
      ebook_id: item.id,
      is_preorder: isPreorder,
      release_at_snapshot: isPreorder ? item.release_at : null,
    };
  });

  const { data: insertedItems, error: itemsError } = await supabase
    .from('order_items')
    .insert(itemRows)
    .select('id,order_id,ebook_id,is_preorder,release_at_snapshot');

  if (itemsError) {
    logError('Bundle order create: items insert failed', {
      code: itemsError.code,
    });
    // Compensate: never leave a payable bundle order without items.
    await supabase.from('orders').delete().eq('id', order.id);
    return { status: 'error' };
  }

  return {
    status: 'ok',
    order,
    buyer,
    bundle: bundle as Bundle,
    items: (insertedItems ?? []) as OrderItem[],
  };
}
