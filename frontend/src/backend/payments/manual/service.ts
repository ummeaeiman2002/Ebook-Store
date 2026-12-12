import 'server-only';

import { createHash } from 'crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  getManualPaymentConfig,
} from '@/backend/config/env';
import { canUseManualPayments } from '@/backend/currency/resolver';
import { logError } from '@/backend/lib/logger';
import { isPendingOrderExpired } from '@/backend/orders/expiry';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { checkOrderProductAvailability } from '@/backend/orders/product-availability';
import type { ManualPaymentMethodId } from '@/types/domain';
import { normalizePaymentReference, PAYMENT_PROOF_BUCKET } from './validation';

export type SubmitManualPaymentResult =
  | { status: 'ok'; submissionId: string }
  | { status: 'not-found' }
  | { status: 'not-payable' }
  | { status: 'already-pending' }
  | { status: 'duplicate-proof' }
  | { status: 'email-mismatch' }
  | { status: 'invalid-method' }
  | { status: 'not-configured' }
  | { status: 'geo-restricted' }
  | { status: 'card-route' }
  | { status: 'screenshot-required' }
  | { status: 'amount-required' }
  | { status: 'expired' }
  | { status: 'unavailable' }
  | { status: 'error' };

export type PaymentScreenshot = {
  bytes: Uint8Array;
  contentType: string;
  extension: string;
};

type OrderRow = {
  id: string;
  status: string;
  currency: string;
  created_at: string;
  ebook_id: string | null;
  bundle_id: string | null;
  buyer: { email: string } | null;
};

export async function submitManualPayment(
  supabase: SupabaseClient,
  input: {
    orderNumber: string;
    buyerEmail: string;
    paymentMethod: ManualPaymentMethodId;
    reference: string;
    statedAmountPkr?: number;
    statedAmountUsdCents?: number;
    note?: string;
    screenshot?: PaymentScreenshot;
    country?: string | null;
  },
): Promise<SubmitManualPaymentResult> {
  const normalized = input.orderNumber.trim().toUpperCase();

  if (!normalized) {
    return { status: 'not-found' };
  }

  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select('id,status,currency,created_at,ebook_id,bundle_id,buyer:buyers(email)')
    .eq('order_number', normalized)
    .maybeSingle();

  if (orderError) {
    logError('Manual payment: order lookup failed', {
      code: orderError.code,
    });
    return { status: 'error' };
  }

  if (!order) {
    return { status: 'not-found' };
  }

  const typedOrder = order as unknown as OrderRow;

  // Second factor: the order number alone must not let a stranger submit
  // a proof that blocks the real buyer. The submitted email must match
  // the email the order was placed with.
  if (
    !typedOrder.buyer ||
    typedOrder.buyer.email.toLowerCase() !==
      input.buyerEmail.trim().toLowerCase()
  ) {
    return { status: 'email-mismatch' };
  }

  if (typedOrder.status !== 'pending_payment') {
    return { status: 'not-payable' };
  }

  // Pending orders expire after 7 days; a proof for a stale order
  // cannot be approved, so refuse it here with a clear message.
  if (isPendingOrderExpired(typedOrder.created_at)) {
    return { status: 'expired' };
  }

  const availability = await checkOrderProductAvailability(
    supabase,
    typedOrder,
  );

  if (availability.status === 'error') {
    return { status: 'error' };
  }

  if (availability.status === 'unavailable') {
    return { status: 'unavailable' };
  }

  // Owner rules: PKR pricing and the JazzCash/Easypaisa route are
  // Pakistan-only; a known non-PK visitor can never submit a PKR
  // manual proof. USD orders use the international bank-remittance
  // manual route only while card payments are off (manual-only
  // launch, 2026-12-12): once the card switch is on, USD orders pay
  // by card and the manual USD route closes server-side too, not
  // just in the UI.
  const isUsdOrder = typedOrder.currency === 'USD';

  if (isUsdOrder && (await isCardPaymentsEffectivelyEnabled(supabase))) {
    return { status: 'card-route' };
  }

  if (!isUsdOrder && !canUseManualPayments(input.country ?? null)) {
    return { status: 'geo-restricted' };
  }

  // At least one stated amount is required. Both amounts are stored
  // exactly as entered (see the insert below): a buyer who sent PKR
  // for a USD order is recorded as such so the admin fraud check can
  // flag it, instead of the cross-currency amount being dropped.
  if (!input.statedAmountPkr && !input.statedAmountUsdCents) {
    return { status: 'amount-required' };
  }

  const config = getManualPaymentConfig(isUsdOrder ? 'USD' : 'PKR');

  if (!config) {
    return { status: 'not-configured' };
  }

  if (!config.methods.some((method) => method.id === input.paymentMethod)) {
    return { status: 'invalid-method' };
  }

  if (!input.screenshot) {
    return { status: 'screenshot-required' };
  }

  // Deduplication: one real payment must not back many orders. The same
  // transaction reference or the same screenshot bytes may not appear on
  // a proof for a DIFFERENT order, including a rejected proof (a
  // rejected payment must not be recycled onto a fresh order).
  // Resubmitting on the SAME order after a rejection (for example a
  // clearer screenshot of the same payment) stays allowed. Database
  // unique indexes (migrations 0012/0026) back the live-proof part
  // of this check against races.
  const normalizedReference = normalizePaymentReference(input.reference);
  const screenshotSha256 = createHash('sha256')
    .update(input.screenshot.bytes)
    .digest('hex');

  // Two separate equality queries (no interpolated .or() filter):
  // the normalized reference, then the screenshot hash.
  const [referenceDupes, screenshotDupes] = await Promise.all([
    supabase
      .from('manual_payment_submissions')
      .select('id,order_id')
      .in('status', ['pending_review', 'approved', 'rejected'])
      .eq('reference', normalizedReference)
      .limit(5),
    supabase
      .from('manual_payment_submissions')
      .select('id,order_id')
      .in('status', ['pending_review', 'approved', 'rejected'])
      .eq('screenshot_sha256', screenshotSha256)
      .limit(5),
  ]);

  if (referenceDupes.error || screenshotDupes.error) {
    logError('Manual payment: duplicate check failed', {
      code: referenceDupes.error?.code ?? screenshotDupes.error?.code,
    });
    return { status: 'error' };
  }

  const foreignDuplicate = [
    ...(referenceDupes.data ?? []),
    ...(screenshotDupes.data ?? []),
  ].some(
    (row) => (row as { order_id: string }).order_id !== typedOrder.id,
  );

  if (foreignDuplicate) {
    return { status: 'duplicate-proof' };
  }

  // The screenshot goes to private storage under the order id. The service
  // role writes it; only the admin can read it back through a signed URL.
  const screenshotPath = `${typedOrder.id}/${crypto.randomUUID()}.${input.screenshot.extension}`;
  const { error: uploadError } = await supabase.storage
    .from(PAYMENT_PROOF_BUCKET)
    .upload(screenshotPath, input.screenshot.bytes, {
      contentType: input.screenshot.contentType,
      upsert: false,
    });

  if (uploadError) {
    logError('Manual payment: screenshot upload failed');
    return { status: 'error' };
  }

  // Re-check the order is still payable right before inserting, so
  // a proof cannot land as pending_review on an order that was
  // cancelled or paid while the screenshot was uploading.
  const { data: freshOrder, error: freshError } = await supabase
    .from('orders')
    .select('status')
    .eq('id', typedOrder.id)
    .maybeSingle();

  if (freshError || !freshOrder || freshOrder.status !== 'pending_payment') {
    await supabase.storage.from(PAYMENT_PROOF_BUCKET).remove([screenshotPath]);
    return freshError ? { status: 'error' } : { status: 'not-payable' };
  }

  const { data: submission, error } = await supabase
    .from('manual_payment_submissions')
    .insert({
      order_id: typedOrder.id,
      payment_method: input.paymentMethod,
      reference: normalizedReference,
      // Both stated amounts exactly as entered, never nulled by
      // order currency: the mismatch check needs the cross-currency
      // amount to flag a wrong-currency payment.
      stated_amount_pkr: input.statedAmountPkr ?? null,
      stated_amount_usd_cents: input.statedAmountUsdCents ?? null,
      note: input.note ?? null,
      screenshot_path: screenshotPath,
      screenshot_sha256: screenshotSha256,
      status: 'pending_review',
    })
    .select('id')
    .single();

  if (error) {
    // Do not leave an orphaned proof file behind a failed submission.
    await supabase.storage.from(PAYMENT_PROOF_BUCKET).remove([screenshotPath]);

    if (error.code === '23505') {
      // Either this order already has a pending proof, or the reference /
      // screenshot collided with another order's live proof (unique
      // indexes from migration 0012). The pre-check above distinguishes
      // the common case; treat a race collision conservatively.
      return { status: 'already-pending' };
    }

    logError('Manual payment: submission insert failed', {
      code: error.code,
    });
    return { status: 'error' };
  }

  return {
    status: 'ok',
    submissionId: (submission as { id: string }).id,
  };
}
