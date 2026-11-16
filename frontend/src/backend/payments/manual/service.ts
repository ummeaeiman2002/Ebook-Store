import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { getManualPaymentConfig } from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';
import type { ManualPaymentMethodId } from '@/types/domain';

export type SubmitManualPaymentResult =
  | { status: 'ok'; submissionId: string }
  | { status: 'not-found' }
  | { status: 'not-payable' }
  | { status: 'already-pending' }
  | { status: 'invalid-method' }
  | { status: 'not-configured' }
  | { status: 'error' };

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

  const config = getManualPaymentConfig(
    typedOrder.currency === 'USD' ? 'USD' : 'PKR',
  );

  if (!config) {
    return { status: 'not-configured' };
  }

  if (!config.methods.some((method) => method.id === input.paymentMethod)) {
    return { status: 'invalid-method' };
  }

  const { data: submission, error } = await supabase
    .from('manual_payment_submissions')
    .insert({
      order_id: typedOrder.id,
      payment_method: input.paymentMethod,
      reference: input.reference,
      note: input.note ?? null,
      status: 'pending_review',
    })
    .select('id')
    .single();

  if (error) {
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
