import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { Buyer, Ebook, Order, StoreCurrency } from '@/types/domain';
import { logError } from '@/backend/lib/logger';
import { generateOrderNumber } from './format';

export type CreateOrderResult =
  | { status: 'ok'; order: Order; buyer: Buyer; ebook: Ebook }
  | { status: 'not-found' }
  | { status: 'unpublished' }
  | { status: 'currency-unavailable' }
  | { status: 'error' };

export async function createOrder(
  supabase: SupabaseClient,
  input: {
    ebookId: string;
    name: string;
    email: string;
    mobile: string;
    currency: StoreCurrency;
  },
): Promise<CreateOrderResult> {
  const { data: ebook, error: ebookError } = await supabase
    .from('ebooks')
    .select('id,title,slug,description,price_pkr,price_usd_cents,cover_path,pdf_path,status,created_at,updated_at')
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
  const isUsd = input.currency === 'USD';

  if (isUsd && ebook.price_usd_cents === null) {
    return { status: 'currency-unavailable' };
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
    const { data: updatedBuyer, error: updateBuyerError } = await supabase
      .from('buyers')
      .update({ name: input.name, mobile: input.mobile })
      .eq('id', existingBuyer.id)
      .select('id,name,email,mobile,created_at,updated_at')
      .single();

    if (updateBuyerError) {
      logError('Order create: buyer update failed', { code: updateBuyerError.code });
      return { status: 'error' };
    }

    buyer = updatedBuyer as Buyer;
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
        amount_pkr: isUsd ? null : ebook.price_pkr,
        amount_usd_cents: isUsd ? ebook.price_usd_cents : null,
        currency: input.currency,
        status: 'pending_payment',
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
