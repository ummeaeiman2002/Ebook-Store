import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

import { logError } from '@/backend/lib/logger';
import { PENDING_ORDER_TTL_MS } from '@/backend/orders/expiry';
import type { DiscountCode } from '@/types/domain';

export const discountCodeInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, 'Code must be at least 3 characters.')
    .max(32, 'Code must be at most 32 characters.')
    .regex(/^[A-Za-z0-9_-]+$/, 'Use only letters, numbers, dashes or underscores.'),
  percentOff: z.coerce
    .number()
    .int('Percent must be a whole number.')
    .min(1, 'Percent must be at least 1.')
    .max(90, 'Percent cannot be more than 90.'),
  ebookId: z.string().uuid().optional().nullable(),
  expiresAt: z.string().trim().optional().nullable(),
  maxUses: z.coerce.number().int().positive().optional().nullable(),
  active: z.boolean().optional(),
});

export type DiscountCodeInput = z.infer<typeof discountCodeInputSchema>;

export function normalizeDiscountCode(raw: string): string {
  return raw.trim().toUpperCase();
}

/**
 * Applies a percent discount. PKR amounts are whole rupees and USD
 * amounts are cents; both round to the nearest unit so the buyer
 * never pays a fraction. A 100% result is impossible (percent is
 * capped at 90) but the total is still floored defensively.
 *
 * The floor is the smallest chargeable total: 1 PKR for manual
 * payments, 50 cents for USD card payments (Polar's minimum). The
 * floor never raises a price: a legacy amount below the floor keeps
 * its amount with no discount applied.
 */
export function computeDiscountedAmount(
  amount: number,
  percentOff: number,
  floor = 1,
): { discount: number; total: number } {
  const safeAmount = Math.max(0, Math.trunc(amount));
  const safePercent = Math.min(90, Math.max(0, Math.trunc(percentOff)));
  const safeFloor = Math.max(1, Math.trunc(floor));
  const discount = Math.round((safeAmount * safePercent) / 100);
  const total =
    safeAmount > 0
      ? Math.max(Math.min(safeAmount, safeFloor), safeAmount - discount)
      : 0;
  return { discount: safeAmount - total, total };
}

/** Smallest discounted total per currency (PKR rupees / USD cents). */
export function discountFloorForCurrency(currency: 'PKR' | 'USD'): number {
  return currency === 'USD' ? 50 : 1;
}

export type DiscountValidation =
  | { status: 'ok'; discount: DiscountCode }
  | { status: 'not-found' }
  | { status: 'inactive' }
  | { status: 'expired' }
  | { status: 'exhausted' }
  | { status: 'wrong-ebook' }
  | { status: 'error' };

const DISCOUNT_FIELDS =
  'id,code,percent_off,ebook_id,expires_at,max_uses,uses_count,active,created_at,updated_at';

/**
 * Server-side discount validation used at checkout preview and again
 * when the order is created, so a code can never be applied from the
 * browser without passing these checks. Pass ebookId null for bundle
 * orders: only all-ebooks codes (ebook_id null) apply to a bundle,
 * an ebook-specific code is rejected as wrong-ebook.
 */
export async function validateDiscountCode(
  supabase: SupabaseClient,
  input: { code: string; ebookId: string | null; now?: Date },
): Promise<DiscountValidation> {
  const normalized = normalizeDiscountCode(input.code);
  // Real codes are at most 32 chars; anything longer is probing.
  if (!normalized || normalized.length > 64) {
    return { status: 'not-found' };
  }

  const { data, error } = await supabase
    .from('discount_codes')
    .select(DISCOUNT_FIELDS)
    .eq('code', normalized)
    .maybeSingle();

  if (error) {
    logError('Discount validate: lookup failed', { code: error.code });
    return { status: 'error' };
  }

  if (!data) {
    return { status: 'not-found' };
  }

  const discount = data as DiscountCode;
  const now = input.now ?? new Date();

  if (!discount.active) {
    return { status: 'inactive' };
  }

  if (discount.expires_at) {
    const expiry = new Date(discount.expires_at).getTime();
    if (Number.isFinite(expiry) && expiry <= now.getTime()) {
      return { status: 'expired' };
    }
  }

  if (discount.max_uses !== null && discount.uses_count >= discount.max_uses) {
    return { status: 'exhausted' };
  }

  if (discount.max_uses !== null) {
    // Pending orders already hold this code at the discounted price.
    // Count them toward the cap so a "first 50 buyers" code cannot be
    // oversold by many unpaid checkouts racing to pay at once; the
    // atomic increment on payment remains the final backstop. Pending
    // orders expire after 7 days, so stale holds free up on their own.
    const { count, error: pendingError } = await supabase
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('discount_code_id', discount.id)
      .eq('status', 'pending_payment')
      // Only unexpired pending orders hold a use; stale holds from
      // orders past the 7-day payment deadline free up.
      .gt(
        'created_at',
        new Date(now.getTime() - PENDING_ORDER_TTL_MS).toISOString(),
      );

    if (pendingError) {
      logError('Discount validate: pending count failed', {
        code: pendingError.code,
      });
      return { status: 'error' };
    }

    if (discount.uses_count + (count ?? 0) >= discount.max_uses) {
      return { status: 'exhausted' };
    }
  }

  if (discount.ebook_id !== null && discount.ebook_id !== input.ebookId) {
    return { status: 'wrong-ebook' };
  }

  return { status: 'ok', discount };
}

export function isDiscountExpired(
  discount: Pick<DiscountCode, 'expires_at'>,
  now: Date = new Date(),
): boolean {
  if (!discount.expires_at) {
    return false;
  }
  const expiry = new Date(discount.expires_at).getTime();
  return Number.isFinite(expiry) && expiry <= now.getTime();
}

export function discountErrorMessage(status: DiscountValidation['status']): string {
  switch (status) {
    case 'expired':
      return 'This discount code has expired.';
    case 'exhausted':
      return 'This discount code has reached its usage limit.';
    case 'not-found':
    case 'inactive':
    case 'wrong-ebook':
      // One generic message: distinct answers would let anyone probe
      // which codes exist, are switched off, or belong to other ebooks.
      return 'This discount code is not valid for this purchase.';
    default:
      return 'We could not check this discount code. Please try again.';
  }
}

/**
 * Records one paid use of the order's discount code. Called only
 * after an order transitions to paid, so unpaid checkouts never
 * consume uses.
 *
 * Idempotent and safe to re-drive (duplicate webhook, double
 * approval, retry after a crash between the paid flip and counting):
 * the use is claimed by stamping discount_counted_at only while it
 * is still null, and only the claimer increments. The increment RPC
 * is atomic and refuses to count past max_uses; a refusal is logged
 * and audit-recorded for the owner instead of silently dropped. A
 * transient RPC error rolls the claim back so a later re-drive can
 * still count the use.
 */
export type RecordDiscountUseResult =
  | 'counted'
  | 'already-counted'
  | 'no-code'
  | 'refused'
  | 'error';

export async function recordDiscountUse(
  supabase: SupabaseClient,
  orderId: string,
): Promise<RecordDiscountUseResult> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('discount_code_id')
    .eq('id', orderId)
    .maybeSingle();

  if (error) {
    logError('Discount use: order lookup failed', { code: error.code });
    return 'error';
  }

  const codeId = (order as { discount_code_id?: string | null } | null)
    ?.discount_code_id;

  if (!codeId) {
    return 'no-code';
  }

  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimError } = await supabase
    .from('orders')
    .update({ discount_counted_at: claimedAt })
    .eq('id', orderId)
    .is('discount_counted_at', null)
    .select('id')
    .maybeSingle();

  if (claimError) {
    logError('Discount use: claim failed', { code: claimError.code });
    return 'error';
  }

  if (!claimed) {
    return 'already-counted';
  }

  const { data: counted, error: rpcError } = await supabase.rpc(
    'increment_discount_use',
    { p_code_id: codeId },
  );

  if (rpcError) {
    logError('Discount use: increment failed', { code: rpcError.code });
    // Roll the claim back so a re-drive can retry the increment.
    await supabase
      .from('orders')
      .update({ discount_counted_at: null })
      .eq('id', orderId)
      .eq('discount_counted_at', claimedAt);
    return 'error';
  }

  if (counted !== true) {
    // The code hit max_uses before this paid order was counted (for
    // example a hold that expired, then paid late). Keep the claim
    // so re-drives do not spam, and leave an admin-visible record.
    logError('Discount use: increment refused at max_uses', {
      orderId,
      codeId,
    });
    const { error: auditError } = await supabase
      .from('admin_audit_logs')
      .insert({
        admin_user_id: null,
        action: 'discount_use_not_counted',
        entity_type: 'order',
        entity_id: orderId,
        metadata: { discount_code_id: codeId },
      });

    if (auditError) {
      logError('Discount use: refusal audit failed', {
        code: auditError.code,
      });
    }

    return 'refused';
  }

  return 'counted';
}

/**
 * Atomically reserves discount capacity for a just-created pending
 * order (migration 0021): under an advisory lock, paid uses plus
 * unexpired pending holds up to this order must fit max_uses. The
 * caller deletes the order and reports the code exhausted when this
 * returns 'refused'. 'error' means capacity could not be verified,
 * so the discounted order must not stand either.
 */
export async function reserveDiscountUse(
  supabase: SupabaseClient,
  args: { codeId: string; orderId: string },
): Promise<'reserved' | 'refused' | 'error'> {
  const { data, error } = await supabase.rpc('reserve_discount_use', {
    p_code_id: args.codeId,
    p_order_id: args.orderId,
  });

  if (error) {
    logError('Discount reserve: RPC failed', { code: error.code });
    return 'error';
  }

  return data === true ? 'reserved' : 'refused';
}

export type DiscountListResult =
  | { status: 'ok'; codes: DiscountCode[] }
  | { status: 'error' };

export async function listDiscountCodes(
  supabase: SupabaseClient,
): Promise<DiscountListResult> {
  const { data, error } = await supabase
    .from('discount_codes')
    .select(DISCOUNT_FIELDS)
    .order('created_at', { ascending: false });

  if (error) {
    logError('Discount list failed', { code: error.code });
    return { status: 'error' };
  }

  return { status: 'ok', codes: (data ?? []) as DiscountCode[] };
}

export type DiscountSaveResult =
  | { status: 'ok'; discount: DiscountCode }
  | { status: 'duplicate' }
  | { status: 'error' };

export async function createDiscountCode(
  supabase: SupabaseClient,
  input: DiscountCodeInput,
): Promise<DiscountSaveResult> {
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;

  const { data, error } = await supabase
    .from('discount_codes')
    .insert({
      code: normalizeDiscountCode(input.code),
      percent_off: input.percentOff,
      ebook_id: input.ebookId ?? null,
      expires_at:
        expiresAt && Number.isFinite(expiresAt.getTime())
          ? expiresAt.toISOString()
          : null,
      max_uses: input.maxUses ?? null,
      active: input.active ?? true,
    })
    .select(DISCOUNT_FIELDS)
    .single();

  if (error) {
    if (error.code === '23505') {
      return { status: 'duplicate' };
    }
    logError('Discount create failed', { code: error.code });
    return { status: 'error' };
  }

  return { status: 'ok', discount: data as DiscountCode };
}

export async function setDiscountCodeActive(
  supabase: SupabaseClient,
  id: string,
  active: boolean,
): Promise<boolean> {
  const { error } = await supabase
    .from('discount_codes')
    .update({ active, updated_at: new Date().toISOString() })
    .eq('id', id);

  if (error) {
    logError('Discount toggle failed', { code: error.code });
    return false;
  }

  return true;
}

export async function deleteDiscountCode(
  supabase: SupabaseClient,
  id: string,
): Promise<boolean> {
  const { error } = await supabase
    .from('discount_codes')
    .delete()
    .eq('id', id);

  if (error) {
    logError('Discount delete failed', { code: error.code });
    return false;
  }

  return true;
}
