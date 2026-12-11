import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { getManualPaymentConfig } from '@/backend/config/env';
import { canUseManualPayments } from '@/backend/currency/resolver';
import { logError } from '@/backend/lib/logger';
import type { ManualPaymentMethodId } from '@/types/domain';
import { PAYMENT_PROOF_BUCKET } from './validation';

export type SubmitManualPaymentResult =
  | { status: 'ok'; submissionId: string }
  | { status: 'not-found' }
  | { status: 'not-payable' }
  | { status: 'already-pending' }
  | { status: 'invalid-method' }
  | { status: 'not-configured' }
  | { status: 'geo-restricted' }
  | { status: 'screenshot-required' }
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
};

export async function submitManualPayment(
  supabase: SupabaseClient,
  input: {
    orderNumber: string;
    paymentMethod: ManualPaymentMethodId;
    reference: string;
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
    .select('id,status,currency')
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

  const typedOrder = order as OrderRow;

  if (typedOrder.status !== 'pending_payment') {
    return { status: 'not-payable' };
  }

  // Owner rule: the manual bank/JazzCash/Easypaisa route is Pakistan-only.
  // International orders pay by card through Polar, and a known non-PK
  // visitor can never submit a manual proof.
  if (
    typedOrder.currency !== 'PKR' ||
    !canUseManualPayments(input.country ?? null)
  ) {
    return { status: 'geo-restricted' };
  }

  const config = getManualPaymentConfig('PKR');

  if (!config) {
    return { status: 'not-configured' };
  }

  if (!config.methods.some((method) => method.id === input.paymentMethod)) {
    return { status: 'invalid-method' };
  }

  if (!input.screenshot) {
    return { status: 'screenshot-required' };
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

  const { data: submission, error } = await supabase
    .from('manual_payment_submissions')
    .insert({
      order_id: typedOrder.id,
      payment_method: input.paymentMethod,
      reference: input.reference,
      note: input.note ?? null,
      screenshot_path: screenshotPath,
      status: 'pending_review',
    })
    .select('id')
    .single();

  if (error) {
    // Do not leave an orphaned proof file behind a failed submission.
    await supabase.storage.from(PAYMENT_PROOF_BUCKET).remove([screenshotPath]);

    if (error.code === '23505') {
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
